import { useEffect, useRef } from 'react';
import type { SkyBodies } from './skyEphemeris';

// Full-screen WebGL sky for the home view: gradient sky, sun / moon + stars,
// two parallax layers of lit fbm clouds, layered slanted rain, snow, fog and
// lightning. Switching weather eases every parameter, so scenes morph smoothly.

type Vec3 = [number, number, number];

export type SkyParams = {
  skyTop: Vec3;
  skyBot: Vec3;
  cloudLit: Vec3;
  cloudShade: Vec3;
  cloud: number; // coverage 0..1
  rain: number;
  snow: number;
  fog: number;
  stars: number;
  sun: number;
  moon: number;
  storm: number; // lightning on/off
  sunPos: Vec3; // x, y as fractions of the view (z unused)
  moonPos: Vec3;
  moonLight: Vec3; // light direction on the moon: x (screen), z (toward viewer); y unused
};

// WMO weather code → coverage / greyness / storminess / precipitation.
type Mix = { cloud: number; grey: number; storm: number; rain?: number; snow?: number; fog?: number; lightning?: boolean };
const CODE_MIX: Record<number, Mix> = {
  0: { cloud: 0, grey: 0, storm: 0 },
  1: { cloud: 0.2, grey: 0, storm: 0 },
  2: { cloud: 0.45, grey: 0.15, storm: 0 },
  3: { cloud: 0.85, grey: 0.8, storm: 0 },
  45: { cloud: 0.5, grey: 0.7, storm: 0, fog: 1 },
  48: { cloud: 0.5, grey: 0.7, storm: 0, fog: 1 },
  51: { cloud: 0.85, grey: 0.85, storm: 0.1, rain: 0.2 },
  53: { cloud: 0.85, grey: 0.85, storm: 0.1, rain: 0.3 },
  55: { cloud: 0.85, grey: 0.85, storm: 0.15, rain: 0.4 },
  56: { cloud: 0.85, grey: 0.85, storm: 0.1, rain: 0.25 },
  57: { cloud: 0.85, grey: 0.85, storm: 0.15, rain: 0.4 },
  61: { cloud: 0.9, grey: 0.9, storm: 0.2, rain: 0.45 },
  63: { cloud: 0.9, grey: 0.9, storm: 0.35, rain: 0.7 },
  65: { cloud: 0.95, grey: 0.9, storm: 0.5, rain: 1 },
  66: { cloud: 0.9, grey: 0.9, storm: 0.2, rain: 0.5 },
  67: { cloud: 0.95, grey: 0.9, storm: 0.4, rain: 0.9 },
  71: { cloud: 0.85, grey: 0.8, storm: 0, snow: 0.4 },
  73: { cloud: 0.85, grey: 0.8, storm: 0, snow: 0.7 },
  75: { cloud: 0.9, grey: 0.85, storm: 0.1, snow: 1 },
  77: { cloud: 0.7, grey: 0.6, storm: 0, snow: 0.3 },
  80: { cloud: 0.7, grey: 0.6, storm: 0.2, rain: 0.5 },
  81: { cloud: 0.75, grey: 0.65, storm: 0.3, rain: 0.7 },
  82: { cloud: 0.8, grey: 0.7, storm: 0.45, rain: 0.9 },
  85: { cloud: 0.8, grey: 0.7, storm: 0, snow: 0.5 },
  86: { cloud: 0.9, grey: 0.8, storm: 0.1, snow: 0.9 },
  95: { cloud: 1, grey: 1, storm: 1, rain: 0.8, lightning: true },
  96: { cloud: 1, grey: 1, storm: 1, rain: 0.9, lightning: true },
  99: { cloud: 1, grey: 1, storm: 1, rain: 1, lightning: true },
};

const mix3 = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// Sun / moon fallback when the location is unknown: upper right, full moon.
const DEFAULT_BODIES: SkyBodies = { sun: [0.8, 0.9], sunAlt: 1, moon: [0.8, 0.9], moonAlt: 1, moonLight: [0, 1] };

export function skyParams(code: number, isDay: boolean, bodies: SkyBodies = DEFAULT_BODIES): SkyParams {
  const m = CODE_MIX[code] ?? CODE_MIX[3];
  const pal = isDay
    ? { clearTop: [0.13, 0.4, 0.78] as Vec3, clearBot: [0.47, 0.71, 0.93] as Vec3, greyTop: [0.38, 0.44, 0.52] as Vec3, greyBot: [0.6, 0.66, 0.72] as Vec3, stormTop: [0.2, 0.23, 0.28] as Vec3, stormBot: [0.36, 0.4, 0.46] as Vec3 }
    : { clearTop: [0.02, 0.04, 0.12] as Vec3, clearBot: [0.09, 0.14, 0.29] as Vec3, greyTop: [0.08, 0.09, 0.12] as Vec3, greyBot: [0.16, 0.18, 0.22] as Vec3, stormTop: [0.05, 0.06, 0.08] as Vec3, stormBot: [0.1, 0.11, 0.14] as Vec3 };
  const skyTopRaw = mix3(mix3(pal.clearTop, pal.greyTop, m.grey), pal.stormTop, m.storm);
  const skyBotRaw = mix3(mix3(pal.clearBot, pal.greyBot, m.grey), pal.stormBot, m.storm);
  // Day skies are lifted a little toward white.
  const DAY_LIFT = 0.45;
  const skyTop = isDay ? mix3(skyTopRaw, [1, 1, 1], DAY_LIFT) : skyTopRaw;
  const skyBot = isDay ? mix3(skyBotRaw, [1, 1, 1], DAY_LIFT) : skyBotRaw;
  const cloudLit = isDay ? mix3([1, 1, 1], [0.5, 0.54, 0.6], Math.max(m.grey * 0.45, m.storm)) : mix3([0.32, 0.36, 0.45], [0.16, 0.17, 0.2], m.storm);
  const cloudShade = isDay ? mix3([0.6, 0.67, 0.78], [0.26, 0.29, 0.34], Math.max(m.grey * 0.6, m.storm)) : mix3([0.1, 0.12, 0.18], [0.05, 0.05, 0.07], m.storm);
  const open = (1 - m.grey) * (1 - m.cloud * 0.6);
  return {
    skyTop, skyBot, cloudLit, cloudShade,
    cloud: m.cloud,
    rain: m.rain ?? 0,
    snow: m.snow ?? 0,
    fog: m.fog ?? 0,
    stars: isDay ? 0 : open,
    sun: isDay ? open : 0,
    // The moon only shows while it is above the horizon.
    moon: isDay ? 0 : open * Math.min(1, Math.max(0, bodies.moonAlt / 0.03 + 0.5)),
    storm: m.lightning ? 1 : 0,
    sunPos: [bodies.sun[0], bodies.sun[1], 0],
    moonPos: [bodies.moon[0], bodies.moon[1], 0],
    moonLight: [bodies.moonLight[0], 0, bodies.moonLight[1]],
  };
}

const VERT = `attribute vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }`;

const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uSkyTop, uSkyBot, uCloudLit, uCloudShade;
uniform float uCloud, uRain, uSnow, uFog, uStars, uSun, uMoon, uFlash;
uniform vec2 uSunPos, uMoonPos, uMoonLight;
uniform float uWind;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 6; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
  return v;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;          // y up
  float aspect = uRes.x / uRes.y;
  vec2 p = vec2(uv.x * aspect, uv.y);

  // Sky gradient
  vec3 col = mix(uSkyBot, uSkyTop, smoothstep(0.0, 1.0, uv.y));

  // Stars — hashed grid, twinkling, fading toward the horizon
  if (uStars > 0.001) {
    vec2 g = p * 70.0;
    vec2 id = floor(g);
    float h = hash(id);
    vec2 off = vec2(hash(id + 1.3), hash(id + 7.1)) - 0.5;
    float d = length(fract(g) - 0.5 - off * 0.6);
    float s = smoothstep(0.1, 0.0, d) * step(0.92, h);
    float tw = 0.55 + 0.45 * sin(uTime * (0.8 + h * 2.5) + h * 40.0);
    col += vec3(s * tw * uStars * smoothstep(0.1, 0.7, uv.y));
  }

  // Sun — at its real position: a small white-hot disc, a tight bloom and a
  // wide, warm atmospheric glow
  float sd = length(p - vec2(uSunPos.x * aspect, uSunPos.y));
  col += uSun * (vec3(1.0, 0.9, 0.75) * 0.14 * exp(-sd * 1.6)
               + vec3(1.0, 0.95, 0.85) * 0.16 * exp(-sd * 6.0)
               + vec3(1.0, 0.98, 0.94) * 0.3 * exp(-sd * 28.0));
  col = mix(col, vec3(1.0, 0.99, 0.96), uSun * smoothstep(0.03, 0.026, sd));

  // Moon — real position and phase: a lit sphere with darker maria, slight limb
  // darkening, a soft terminator and a faint earthshine side
  const float MOON_R = 0.04;
  vec2 mo = (p - vec2(uMoonPos.x * aspect, uMoonPos.y)) / MOON_R;
  float md = length(mo);
  vec3 mn = vec3(mo, sqrt(max(0.0, 1.0 - md * md)));
  float lit = smoothstep(-0.08, 0.12, dot(mn, normalize(vec3(uMoonLight.x, 0.0, uMoonLight.y))));
  float mare = smoothstep(0.42, 0.62, fbm(mo * 1.8 + vec2(3.7, 1.3)));
  vec3 surface = vec3(0.93, 0.91, 0.86) * mix(1.0, 0.72, mare) * (0.82 + 0.18 * mn.z);
  float illum = 0.5 + 0.5 * uMoonLight.y; // lit fraction of the disc
  col += uMoon * vec3(0.55, 0.62, 0.8) * 0.16 * illum * exp(-md * MOON_R * 9.0);
  col = mix(col, mix(col + surface * 0.05, surface, lit), uMoon * smoothstep(1.03, 0.97, md));

  // Clouds — two parallax layers of domain-warped fbm, lit from above
  float cloudMask = 0.0;
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    vec2 q = p * vec2(0.9, 1.9) * (mix(1.3, 0.8, uCloud) + fi * 0.7) + vec2(uTime * (0.012 + fi * 0.01), fi * 7.3);
    vec2 w = vec2(fbm(q + uTime * 0.006), fbm(q + vec2(3.1, 1.7)));
    vec2 qw = q + w * 0.7;
    float n = fbm(qw);
    float cov = 1.0 - uCloud;
    // Light cover gathers near the top of the frame; full cover spans it.
    float bias = mix(smoothstep(0.25, 1.0, uv.y), 1.0, uCloud * uCloud);
    float dens = smoothstep(cov - 0.05, cov + 0.35, n) * bias * step(0.01, uCloud);
    float nl = fbm(qw + vec2(0.0, 0.12));
    float light = clamp((n - nl) * mix(3.0, 1.6, uCloud) + 0.6, 0.0, 1.0);
    vec3 cc = mix(uCloudShade, uCloudLit, light);
    float a = dens * (0.7 + 0.15 * fi);
    col = mix(col, cc, a);
    cloudMask = max(cloudMask, a);
  }

  // Fog — drifting low bands
  if (uFog > 0.001) {
    float fn = fbm(p * vec2(1.2, 3.5) + vec2(uTime * 0.02, 0.0));
    float fa = uFog * clamp((1.1 - uv.y) * (0.3 + 0.45 * fn), 0.0, 0.55);
    col = mix(col, mix(uCloudLit, uSkyBot, 0.3), fa);
  }

  // Lightning flash — brightens the clouds most
  col += uFlash * vec3(0.75, 0.8, 0.95) * (0.1 + 0.25 * cloudMask);

  // Rain — three depth layers of slanted streaks
  if (uRain > 0.001) {
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float cols = 120.0 - fi * 35.0;               // far layers: finer + denser
      float speed = 9.0 + fi * 5.0;
      vec2 rp = p;
      rp.x += rp.y * 0.18;                          // slant
      vec2 gp = vec2(rp.x * cols, rp.y * cols * 0.22 + uTime * speed);
      vec2 id = floor(gp);
      vec2 f = fract(gp);
      float h = hash(id + fi * 17.0);
      if (h < uRain * (0.06 + 0.03 * fi)) {
        float ox = 0.2 + 0.6 * hash(id + 3.0);
        float oy = hash(id + 5.0) * 0.4;
        float len = 0.45 + 0.15 * fi;
        float line = smoothstep(0.06 + 0.02 * fi, 0.0, abs(f.x - ox));
        float along = smoothstep(oy, oy + len * 0.4, f.y) * smoothstep(oy + len, oy + len * 0.6, f.y);
        col += vec3(0.82, 0.88, 0.97) * line * along * (0.035 + 0.03 * fi);
      }
    }
  }

  // Snow — six depth layers (far: tiny, dim, slow; near: large, soft, fast).
  // Each column falls at its own speed, each flake sways and twinkles on its
  // own, and a slowly gusting wind (uWind, integrated in JS) drifts the field.
  if (uSnow > 0.001) {
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      float depth = fi / 5.0;
      float cols = mix(42.0, 8.0, depth);
      vec2 sp = p;
      sp.x -= uWind * mix(0.35, 1.0, depth);                      // parallax drift
      float cx = floor(sp.x * cols);
      float speed = mix(0.04, 0.2, depth) * (0.7 + 0.6 * hash(vec2(cx, fi * 13.0 + 1.0)));
      vec2 gp = vec2(sp.x * cols, (sp.y + uTime * speed) * cols + hash(vec2(cx, fi * 7.0 + 3.0)) * 10.0);
      vec2 id = floor(gp);
      vec2 f = fract(gp);
      float h = hash(id + fi * 31.0);
      if (h < uSnow * mix(0.3, 0.1, depth)) {
        float sway = 0.22 * sin(uTime * (0.5 + 0.9 * hash(id + 4.0)) + hash(id + 9.0) * 6.283);
        vec2 c = vec2(0.5 + sway, 0.3 + 0.4 * hash(id + 2.0));
        float r = mix(0.07, 0.2, depth) * (0.6 + 0.5 * hash(id + 1.0));
        float d = length(f - c);
        float a = smoothstep(r, r * mix(0.45, 0.0, depth), d);      // near flakes: soft, out of focus
        float tw = 0.75 + 0.25 * sin(uTime * (1.2 + 2.0 * hash(id + 6.0)) + h * 40.0);
        col += vec3(0.94, 0.96, 1.0) * a * tw * mix(0.16, 0.38, depth);
      }
    }
    col = mix(col, uCloudLit, uSnow * 0.06);                        // faint haze in heavy snow
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

const RENDER_SCALE = 0.75; // soft visuals — render below CSS resolution to keep it light
const EASE_PER_SEC = 2.2; // parameter easing rate when the weather changes

export function WeatherSky({ params }: { params: SkyParams }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const targetRef = useRef(params);
  targetRef.current = params;

  useEffect(() => {
    const canvas = canvasRef.current;
    // The canvas's CSS gradient now covers the page, so the pre-JS sky in index.html can go.
    document.getElementById('sky-preload')?.remove();
    const gl = canvas?.getContext('webgl', { antialias: false, premultipliedAlpha: false });
    if (!canvas || !gl) return;

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const u = (n: string) => gl.getUniformLocation(prog, n);
    const U = {
      res: u('uRes'), time: u('uTime'), skyTop: u('uSkyTop'), skyBot: u('uSkyBot'), cloudLit: u('uCloudLit'), cloudShade: u('uCloudShade'),
      cloud: u('uCloud'), rain: u('uRain'), snow: u('uSnow'), fog: u('uFog'), stars: u('uStars'), sun: u('uSun'), moon: u('uMoon'), flash: u('uFlash'),
      wind: u('uWind'), sunPos: u('uSunPos'), moonPos: u('uMoonPos'), moonLight: u('uMoonLight'),
    };

    // Current (eased) parameters start at the target — no fade-in from zero.
    const cur: SkyParams = JSON.parse(JSON.stringify(targetRef.current));
    let flash = 0;
    let wind = 0; // accumulated snow drift: speed gusts smoothly, never reverses
    let nextFlash = 2 + Math.random() * 4;

    const resize = () => {
      const w = Math.max(1, Math.round(canvas.clientWidth * RENDER_SCALE));
      const h = Math.max(1, Math.round(canvas.clientHeight * RENDER_SCALE));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    const start = performance.now();
    let last = start;
    let raf = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden) { last = now; return; }
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const t = (now - start) / 1000;
      const k = 1 - Math.exp(-dt * EASE_PER_SEC);
      const tgt = targetRef.current;
      (['skyTop', 'skyBot', 'cloudLit', 'cloudShade', 'sunPos', 'moonPos', 'moonLight'] as const).forEach((key) => { cur[key] = mix3(cur[key], tgt[key], k); });
      (['cloud', 'rain', 'snow', 'fog', 'stars', 'sun', 'moon', 'storm'] as const).forEach((key) => { cur[key] += (tgt[key] - cur[key]) * k; });

      wind += (0.012 + 0.03 * Math.pow(0.5 + 0.5 * Math.sin(t * 0.15), 3)) * dt;

      // Lightning: occasional double flicker while stormy.
      flash *= Math.exp(-dt * 6);
      if (cur.storm > 0.5) {
        nextFlash -= dt;
        if (nextFlash <= 0) {
          flash = 1;
          setTimeout(() => { flash = 0.7; }, 120);
          nextFlash = 3 + Math.random() * 6;
        }
      }

      gl.uniform2f(U.res, canvas.width, canvas.height);
      gl.uniform1f(U.time, t);
      gl.uniform3fv(U.skyTop, cur.skyTop);
      gl.uniform3fv(U.skyBot, cur.skyBot);
      gl.uniform3fv(U.cloudLit, cur.cloudLit);
      gl.uniform3fv(U.cloudShade, cur.cloudShade);
      gl.uniform1f(U.cloud, cur.cloud);
      gl.uniform1f(U.rain, cur.rain);
      gl.uniform1f(U.snow, cur.snow);
      gl.uniform1f(U.fog, cur.fog);
      gl.uniform1f(U.stars, cur.stars);
      gl.uniform1f(U.sun, cur.sun);
      gl.uniform1f(U.moon, cur.moon);
      gl.uniform1f(U.flash, flash * cur.storm);
      gl.uniform1f(U.wind, wind);
      gl.uniform2f(U.sunPos, cur.sunPos[0], cur.sunPos[1]);
      gl.uniform2f(U.moonPos, cur.moonPos[0], cur.moonPos[1]);
      gl.uniform2f(U.moonLight, cur.moonLight[0], cur.moonLight[2]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      gl.deleteProgram(prog);
      gl.deleteBuffer(buf);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, []);

  // CSS gradient of the sky colours shows until the first WebGL frame, instead of the page's white.
  const css = (c: Vec3) => `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`;
  return <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', background: `linear-gradient(${css(params.skyTop)}, ${css(params.skyBot)})` }} />;
}
