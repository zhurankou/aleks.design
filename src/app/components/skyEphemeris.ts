// Low-precision sun / moon positions and moon phase (after SunCalc, BSD-2,
// by Vladimir Agafonkin), mapped to the sky view: the viewer faces the
// equator, so east is on the left in the northern hemisphere.

const rad = Math.PI / 180;
const e = rad * 23.4397; // obliquity of the Earth

const toDays = (date: Date) => date.valueOf() / 864e5 - 0.5 + 2440588 - 2451545;
const rightAscension = (l: number, b: number) => Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l));
const declination = (l: number, b: number) => Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l));

function sunCoords(d: number) {
  const M = rad * (357.5291 + 0.98560028 * d);
  const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + rad * 102.9372 + Math.PI;
  return { ra: rightAscension(L, 0), dec: declination(L, 0) };
}

function moonCoords(d: number) {
  const L = rad * (218.316 + 13.176396 * d);
  const M = rad * (134.963 + 13.064993 * d);
  const F = rad * (93.272 + 13.22935 * d);
  const l = L + rad * 6.289 * Math.sin(M);
  const b = rad * 5.128 * Math.sin(F);
  return { ra: rightAscension(l, b), dec: declination(l, b), dist: 385001 - 20905 * Math.cos(M) };
}

// Azimuth is measured from south, positive toward west.
function horizontal(c: { ra: number; dec: number }, d: number, lat: number, lon: number) {
  const phi = rad * lat;
  const H = rad * (280.16 + 360.9856235 * d) + rad * lon - c.ra;
  return {
    az: Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(c.dec) * Math.cos(phi)),
    alt: Math.asin(Math.sin(phi) * Math.sin(c.dec) + Math.cos(phi) * Math.cos(c.dec) * Math.cos(H)),
  };
}

// Screen position as a fraction of the view (x left→right, y bottom→top).
function toScreen({ az, alt }: { az: number; alt: number }, lat: number): [number, number] {
  let a = az; // 0 = toward the equator, + = west
  if (lat < 0) a = ((az + 2 * Math.PI) % (2 * Math.PI)) - Math.PI; // face north: from north, + = east, so east on the right
  const x = Math.min(0.92, Math.max(0.08, 0.5 + (a / Math.PI) * 0.84));
  // Kept in the band above the avatar and text: horizon at 82% up, 60°+ at 93%.
  const y = 0.82 + 0.11 * Math.min(1, Math.max(0, alt) / (60 * rad));
  return [x, y];
}

export type SkyBodies = {
  sun: [number, number];
  sunAlt: number; // radians
  moon: [number, number];
  moonAlt: number;
  moonLight: [number, number]; // light direction on the moon's face: x (screen), z (toward viewer)
};

export function skyBodies(lat: number, lon: number, date = new Date()): SkyBodies {
  const d = toDays(date);
  const s = sunCoords(d);
  const m = moonCoords(d);
  const sh = horizontal(s, d, lat, lon);
  const mh = horizontal(m, d, lat, lon);

  // Phase: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter.
  const sdist = 149598000;
  const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
  const inc = Math.atan2(sdist * Math.sin(phi), m.dist - sdist * Math.cos(phi));
  const angle = Math.atan2(Math.cos(s.dec) * Math.sin(s.ra - m.ra), Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra));
  const phase = 0.5 + (0.5 * inc * (angle < 0 ? -1 : 1)) / Math.PI;
  // Waxing moon is lit on the right in the northern hemisphere, on the left in the southern.
  const side = lat < 0 ? -1 : 1;
  const moonLight: [number, number] = [side * Math.sin(2 * Math.PI * phase), -Math.cos(2 * Math.PI * phase)];

  return { sun: toScreen(sh, lat), sunAlt: sh.alt, moon: toScreen(mh, lat), moonAlt: mh.alt, moonLight };
}
