// Weather from Open-Meteo, a free public forecast. It is only ever sent a rounded position (about a kilometre), never a name or a picture.
export interface Hour { t: number; temp: number; feels: number; wet: number; fall: number; snow: number; wind: number; light: boolean; code: number }
export interface Sky { at: number; hours: Hour[]; sunset: number[]; lat: number; lon: number }
export interface Spot { name: string; area: string; lat: number; lon: number }
const get = async (u: string) => { const c = new AbortController(), t = setTimeout(() => c.abort(), 9000); try { const r = await fetch(u, { signal: c.signal, referrerPolicy: 'no-referrer' }); if (!r.ok) throw new Error('weather ' + r.status); return await r.json(); } finally { clearTimeout(t); } };
const kept = new Map<string, Sky>();
export async function sky(lat: number, lon: number): Promise<Sky> {
  const a = lat.toFixed(2), b = lon.toFixed(2), key = a + ',' + b, old = kept.get(key) ?? read(key); if (old && Date.now() - old.at < 20 * 60e3) return old;
  try {
    const j = await get(`https://api.open-meteo.com/v1/forecast?latitude=${a}&longitude=${b}&hourly=temperature_2m,apparent_temperature,precipitation_probability,precipitation,snowfall,wind_speed_10m,is_day,weather_code&daily=sunset&past_hours=12&forecast_days=7&timeformat=unixtime&timezone=auto`), h = j.hourly;
    const s: Sky = { at: Date.now(), lat: +a, lon: +b, sunset: j.daily.sunset.map((x: number) => x * 1000), hours: h.time.map((t: number, i: number) => ({ t: t * 1000, temp: h.temperature_2m[i], feels: h.apparent_temperature[i], wet: h.precipitation_probability[i] ?? 0, fall: h.precipitation[i] ?? 0, snow: h.snowfall[i] ?? 0, wind: h.wind_speed_10m[i], light: !!h.is_day[i], code: h.weather_code[i] })) };
    kept.set(key, s); try { localStorage.setItem('outside-sky', JSON.stringify({ key, s })); } catch { /* full */ } return s;
  } catch (e) { if (old) return old; throw e; }
}
function read(key: string): Sky | null { try { const q = JSON.parse(localStorage.getItem('outside-sky') ?? 'null'); return q?.key === key && Date.now() - q.s.at < 12 * 3.6e6 ? q.s : null; } catch { return null; } }
export async function findSpot(q: string): Promise<Spot[]> { const j = await get(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=5&language=en&format=json`); return (j.results ?? []).map((r: Record<string, string & number>) => ({ name: r.name, area: [r.admin1, r.country].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude })); }
export const at = (s: Sky, t: number) => s.hours.reduce<Hour | null>((b, h) => h.t <= t && (!b || h.t > b.t) ? h : b, null) ?? s.hours[0] ?? null;
export function skyWord(h: Hour) { const c = h.code; if (c === 0) return h.light ? 'Clear' : 'Clear night'; if (c <= 2) return 'Some cloud'; if (c === 3) return 'Cloudy'; if (c <= 48) return 'Fog'; if (c <= 57) return 'Drizzle'; if (c <= 67) return 'Rain'; if (c <= 77) return 'Snow'; if (c <= 82) return 'Showers'; if (c <= 86) return 'Snow showers'; return 'Storm'; }
