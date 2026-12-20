import { forecastSite } from './lighting.js?v=1';

import { precipPhase } from './snow-scene.mjs?v=1';

const weekdayFormat = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', weekday: 'short' });
const clockFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function japanClock(date) {
  const parts = Object.fromEntries(clockFormat.formatToParts(date).map(({type,value}) => [type,value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    display: `${parts.year}年${Number(parts.month)}月${Number(parts.day)}日（${weekdayFormat.format(date)}）${Number(parts.hour)}:${parts.minute}`,
    label: `${parts.hour}:${parts.minute}`,
    minute: Number(parts.hour)*60 + Number(parts.minute),
  };
}

export const forecastLead = 4*3600000;

const cacheKey = 'nekokisho.weather.open-meteo.v1';
const maxCacheAge = 2 * 60 * 60 * 1000;
const source = 'Open-Meteo';

export const weatherRefreshInterval = 5 * 60 * 1000;

const endpoint = 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
  latitude: String(forecastSite.latitude),
  longitude: String(forecastSite.longitude),
  daily: 'sunrise,sunset',
  hourly: 'snowfall,snow_depth,rain,showers,weather_code,precipitation_probability,temperature_2m,relative_humidity_2m,cloud_cover,wind_speed_10m,wind_direction_10m',
  past_days: '1',
  timezone: 'Asia/Tokyo',
  forecast_days: '2',
});

export function weatherLabel(code) {
  if (code === 0) return '晴れ';
  if (code <= 2) return '晴れ時々曇り';
  if (code === 3) return '曇り';
  if (code === 45 || code === 48) return '霧';
  if ([71,73,75,77,85,86].includes(code)) return '雪';
  if (code >= 95) return '雷雨';
  return '雨';
}

const localTime = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/;
const hourOf = value => Number(value.slice(11,13)) + Number(value.slice(14,16))/60;

export function decodeConditions(payload, { targetAt, fetchedAt }) {
  const forecastAt = targetAt;
  const forecast = japanClock(new Date(forecastAt));
  const { daily, hourly } = payload ?? {};
  if (!Array.isArray(daily?.time) || !Array.isArray(hourly?.time) || hourly.time.length > 96 ||
      hourly.time.some(value => typeof value !== 'string' || !localTime.test(value))) {
    throw new Error('invalid_payload');
  }
  const dayIndex = daily?.time?.indexOf(forecast.date);
  const sunrise = daily?.sunrise?.[dayIndex];
  const sunset = daily?.sunset?.[dayIndex];
  const hours = (hourly?.time ?? []).map(time => localTime.test(time) ? Date.parse(time + ':00+09:00') : NaN);
  const later = hours.findIndex(time => time >= forecastAt);
  const earlier = later > 0 && hours[later] !== forecastAt ? later-1 : later;
  if (later < 0 || ![sunrise,sunset].every(time => localTime.test(time) && time.startsWith(forecast.date)) ||
      hourOf(sunrise) >= hourOf(sunset) || !Number.isFinite(hours[earlier]) ||
      forecastAt < hours[earlier] || (earlier !== later && hours[later]-hours[earlier] !== 3600000)) {
    throw new Error('no_target_hour');
  }
  const weight = earlier === later ? 0 : (forecastAt-hours[earlier])/(hours[later]-hours[earlier]);
  const nearest = weight < .5 ? earlier : later;
  const interpolate = field => {
    const a = hourly[field]?.[earlier], b = hourly[field]?.[later];
    return Number.isFinite(a) && Number.isFinite(b) ? a+(b-a)*weight : undefined;
  };
  const code = hourly.weather_code?.[nearest];
  const temperature = interpolate('temperature_2m');
  const humidity = interpolate('relative_humidity_2m');
  const precipitationProbability = hourly.precipitation_probability?.[later];
  const rain = hourly.rain?.[later];
  const showers = hourly.showers?.[later];
  if (![code,temperature,rain,showers].every(Number.isFinite)) {
    throw new Error('incomplete_target');
  }
  // Optional fields: accept only documented units. Old cached responses
  // retain categorical snow but not a fabricated accumulation.
  const units = payload.hourly_units ?? {};
  const nonNegative = (field,index,unit) => {
    const v = hourly[field]?.[index];
    return units[field] === unit && Number.isFinite(v) && v >= 0 ? v : null;
  };
  const snowAt = i => nonNegative('snowfall',i,'cm');
  const depthAt = i => nonNegative('snow_depth',i,'m');
  const liquidAt = i => nonNegative('rain',i,'mm');
  const a = depthAt(earlier), b = depthAt(later);
  const snowDepthCm = a === null || b === null ? null : (a+(b-a)*weight)*100;
  const snowLiquidRainMm = liquidAt(nearest);
  const snowfallCm = snowAt(nearest);
  const snowDepthHistory = hours.flatMap((at,i) =>
    Number.isFinite(at) && at <= forecastAt && forecastAt-at <= 6*3600000 ?
      [{at,depthCm:depthAt(i) === null ? null : depthAt(i)*100,temperature:hourly.temperature_2m?.[i]}] : []);
  // Hourly totals refer to the interval ending at each timestamp.
  const roadHours = hours.flatMap((end,index) => {
    const rain = hourly.rain?.[index], showers = hourly.showers?.[index];
    if (!Number.isFinite(end) || end-3600000 >= forecastAt || forecastAt-end > 18*3600000) return [];
    const weatherAt = field => Number.isFinite(hourly[field]?.[index]) ? hourly[field][index] : undefined;
    if (!Number.isFinite(rain) || !Number.isFinite(showers)) return [];
    const kind=precipPhase(hourly.weather_code?.[index],snowAt(index),liquidAt(index)).phase;
    const liquid=kind==='snow' || kind==='sleet' ? rain : rain+showers;
    return [{ end, amount:liquid,
      temperature:weatherAt('temperature_2m'), humidity:weatherAt('relative_humidity_2m'),
      windSpeed:weatherAt('wind_speed_10m'), cloudCover:weatherAt('cloud_cover') }];
  });
  return { snowfallCm,snowDepthCm,snowLiquidRainMm,snowDepthHistory, date:forecast.date, time:forecast.label, forecastAt, fetchedAt, source, roadHours,
    sunrise:hourOf(sunrise), sunset:hourOf(sunset), code, temperature, humidity,
    precipitationProbability, rain, showers, cloudCover:interpolate('cloud_cover'),
    windSpeed:interpolate('wind_speed_10m'), windDirection:hourly.wind_direction_10m?.[nearest] };
}

export function formatWeather({ code, temperature, humidity, precipitationProbability }) {
  const percent = value => Number.isFinite(value) && value >= 0 && value <= 100 ? `${Math.round(value)}%` : '—';
  return `${weatherLabel(code)}　${Math.round(temperature)}℃　湿度${percent(humidity)}　降水${percent(precipitationProbability)}`;
}

// Preserve the lower-level network-only entry point for callers that need it.
export async function fetchConditions(now = new Date()) {
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(10000), cache: 'no-store' });
  if (!response.ok) throw new Error('Weather HTTP ' + response.status);
  const payload = await response.json();
  return decodeConditions(payload, { targetAt: now.getTime() + forecastLead, fetchedAt:Date.now() });
}

// Only one bounded forecast cache, written after a validated network response.
// Read-only consumers can preserve provenance via report.source/fetchedAt/forecastAt.
export function createWeatherReader({
  request = (...args) => fetch(...args), now = () => Date.now(),
  storage = () => globalThis.localStorage,
} = {}) {
  let lastGood;
  let notBefore = 0;
  let lastFailure = null;

  function readCached(targetAt, startedAt) {
    let saved = lastGood;
    if (!saved) {
      try { saved = JSON.parse(storage()?.getItem(cacheKey) ?? 'null'); }
      catch { return null; } // Private browsing, storage disabled, or a corrupt entry.
    }
    if (saved?.source !== source || !Number.isFinite(saved.fetchedAt) ||
        startedAt < saved.fetchedAt || startedAt - saved.fetchedAt > maxCacheAge) return null;
    try {
      return decodeConditions(saved.payload, { targetAt, fetchedAt: saved.fetchedAt });
    } catch { return null; }
  }

  return async function readWeather() {
    const startedAt = now();
    const targetAt = startedAt + forecastLead;
    if (startedAt >= notBefore) {
      try {
        const response = await request(endpoint, { signal: AbortSignal.timeout(10000), cache: 'no-store' });
        if (!response.ok) {
          const raw = response.headers?.get('Retry-After');
          const seconds = raw ? Number(raw) : NaN;
          const retryAfter = raw && !Number.isFinite(seconds) ? Date.parse(raw) - startedAt : seconds * 1000;
          if (response.status === 429 || response.status === 503) {
            notBefore = startedAt + Math.max(weatherRefreshInterval, Number.isFinite(retryAfter) ? retryAfter : 0);
          }
          throw new Error('http_' + response.status);
        }
        let payload;
        try { payload = await response.json(); } catch { throw new Error('invalid_json'); }
        const fetchedAt = now();
        const report = decodeConditions(payload, { targetAt, fetchedAt });
        lastGood = { source, payload, fetchedAt };
        try { storage()?.setItem(cacheKey, JSON.stringify(lastGood)); } catch {}
        lastFailure = null;
        return { status:'fresh', report, failure:null };
      } catch (error) {
        const reason = error?.message ?? '';
        lastFailure = error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'timeout' :
          /^(http_[0-9]{3}|invalid_json|invalid_payload|no_target_hour|incomplete_target)$/.test(reason) ? reason : 'network';
      }
    }
    const report = readCached(targetAt, now());
    return { status:report ? 'cached' : 'unavailable', report, failure:lastFailure };
  };
}

export function formatForecastStatus({ status, report }) {
  if (!report) return '葛飾の4時間後の予報を取得できません';
  const text = formatWeather(report);
  return status === 'cached'
    ? `保存済みの予報（${japanClock(new Date(report.fetchedAt)).display}取得・${report.source}）　${text}`
    : text;
}
