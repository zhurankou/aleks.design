import { useEffect, useMemo, useState } from 'react';
import { WeatherSky, skyParams } from './WeatherSky';
import { skyBodies } from './skyEphemeris';

// Live weather for the home view at the visitor's approximate location
// (IP lookup, no permission prompt). Weather from Open-Meteo (no API key).

export type Place = {
  label: string;
  lat: number;
  lon: number;
  fahrenheit: boolean;
};

export type Weather = {
  temp: number;
  code: number; // WMO weather code
  isDay: boolean;
  timeZone: string;
};

// Text colour over the live sky — matches the avatar's light grey backdrop.
export const SKY_TEXT = '#DCDDD9';

const WEATHER_REFRESH_MS = 10 * 60 * 1000;

// Last sky seen, so the next visit can show it before the network answers.
const SKY_CACHE_KEY = 'home-sky';
const SKY_CACHE_MAX_AGE_MS = 3 * 60 * 60 * 1000;

// Sky to show until live weather arrives: the cached place and conditions if
// recent, else a clear sky. Day / night follows the visitor's own clock.
export function fallbackSky(): { place: Place | null; weather: Weather } {
  const hour = new Date().getHours();
  const weather: Weather = { temp: 0, code: 0, isDay: hour >= 7 && hour < 19, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
  try {
    const c = JSON.parse(localStorage.getItem(SKY_CACHE_KEY) || 'null');
    if (c && Date.now() - c.at < SKY_CACHE_MAX_AGE_MS) return { place: c.place, weather: { ...weather, code: c.code } };
  } catch { /* no cache */ }
  return { place: null, weather };
}

export function useWeather(place: Place | null): Weather | null {
  const [weather, setWeather] = useState<Weather | null>(null);
  useEffect(() => {
    if (!place) return;
    let cancelled = false;
    const load = () => {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}`
        + `&current=temperature_2m,weather_code,is_day&timezone=auto`
        + (place.fahrenheit ? '&temperature_unit=fahrenheit' : '');
      fetch(url)
        .then((r) => r.json())
        .then((d) => {
          if (cancelled || !d?.current) return;
          setWeather({
            temp: Math.round(d.current.temperature_2m),
            code: d.current.weather_code,
            isDay: d.current.is_day === 1,
            timeZone: d.timezone,
          });
          try { localStorage.setItem(SKY_CACHE_KEY, JSON.stringify({ place, code: d.current.weather_code, at: Date.now() })); } catch { /* storage unavailable */ }
        })
        .catch(() => {});
    };
    load();
    const id = setInterval(load, WEATHER_REFRESH_MS);
    return () => { cancelled = true; clearInterval(id); };
  }, [place]);
  return weather;
}

// Places that use Fahrenheit (the US and its territories, plus a few others);
// everywhere else gets Celsius, Open-Meteo's default.
const FAHRENHEIT_COUNTRIES = ['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'BS', 'KY', 'PW', 'FM', 'MH', 'LR'];

function placeFrom(city: string, region: string, regionCode: string, country: string, countryCode: string, lat: number, lon: number): Place | null {
  if (!city || typeof lat !== 'number' || typeof lon !== 'number') return null;
  const suffix = countryCode === 'US' ? (regionCode || region) : country;
  return { label: suffix ? `${city}, ${suffix}` : city, lat, lon, fahrenheit: FAHRENHEIT_COUNTRIES.includes(String(countryCode).toUpperCase()) };
}

// Visitor's approximate location from their IP. Tries ipwho.is, falls back to ipapi.co.
export function useVisitorPlace(): Place | null {
  const [place, setPlace] = useState<Place | null>(null);
  useEffect(() => {
    let cancelled = false;
    const fromIpwho = () => fetch('https://ipwho.is/').then((r) => r.json()).then((d) => {
      if (!d?.success) throw new Error('ipwho failed');
      return placeFrom(d.city, d.region, d.region_code, d.country, d.country_code, d.latitude, d.longitude);
    });
    const fromIpapi = () => fetch('https://ipapi.co/json/').then((r) => r.json()).then((d) => {
      if (d?.error) throw new Error('ipapi failed');
      return placeFrom(d.city, d.region, d.region_code, d.country_name, d.country_code, d.latitude, d.longitude);
    });
    fromIpwho()
      .catch(fromIpapi)
      .then((p) => { if (!cancelled && p) setPlace(p); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  return place;
}

// Current time in a time zone, ticking each second so minutes flip on time.
function useClock(timeZone: string | undefined): string {
  const fmt = () => timeZone
    ? new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone }).format(new Date())
    : '';
  const [time, setTime] = useState(fmt);
  useEffect(() => {
    setTime(fmt());
    const id = setInterval(() => setTime(fmt()), 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeZone]);
  return time;
}

// ── Corner labels ───────────────────────────────────────────────────────────
// Location name in the top-left corner, local time + temperature in the top-right.

export function WeatherCorners({ place, weather, dark }: { place: Place; weather: Weather | null; dark: boolean }) {
  const time = useClock(weather?.timeZone);
  const color = dark ? SKY_TEXT : 'rgba(0, 0, 0, 0.55)'; // by day: softened black that picks up the sky tint
  const text = { color, whiteSpace: 'nowrap' as const, margin: 0, transition: 'color 0.8s ease' };
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: weather ? 1 : 0, transition: 'opacity 0.4s ease' }}>
      <p style={{ ...text, fontFamily: "'Manrope', sans-serif", fontWeight: 700, fontSize: 16, lineHeight: '24px', textTransform: 'uppercase' }}>
        {place.label}
      </p>
      <p style={{ ...text, fontFamily: "'Manrope', sans-serif", fontWeight: 500, fontSize: 16, lineHeight: '24px' }}>
        {time}{weather ? ` · ${weather.temp}°${place.fahrenheit ? 'F' : 'C'}` : ''}
      </p>
    </div>
  );
}

// ── Background scene ────────────────────────────────────────────────────────

// Animated sky for the location; sun and moon sit where they really are
// (rechecked each minute), and parameters ease when anything changes.
export function WeatherBackground({ place, weather }: { place: Place | null; weather: Weather | null }) {
  const [minute, setMinute] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setMinute((m) => m + 1), 60 * 1000);
    return () => clearInterval(id);
  }, []);
  const params = useMemo(
    () => (weather ? skyParams(weather.code, weather.isDay, place ? skyBodies(place.lat, place.lon) : undefined) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [weather, place, minute],
  );
  if (!params) return null;
  return <WeatherSky params={params} />;
}
