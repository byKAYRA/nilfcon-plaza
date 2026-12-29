import { TURKEY_UTC_OFFSET_MS, getTurkeyHoursDecimal, type Vec3 } from '@nilfcon/shared';

export interface SolarState {
  altitudeDeg: number;
  azimuthDeg: number;
  direction: Vec3;
  moonDirection: Vec3;
  moonPhase: number;
  nightFactor: number;
  sunsetFactor: number;
  skyTopColor: string;
  skyHorizonColor: string;
  sunColor: string;
  ambientColor: string;
  fogColor: string;
  isDaylight: boolean;
  phaseLabel: string;
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const TURKEY_MERIDIAN_DEG = 45; // UTC+3 standard meridian
const SYNODIC_MONTH_DAYS = 29.530588853;
const NEW_MOON_EPOCH_JD = 2451550.1; // 2000-01-06 18:14 UTC

function wrap360(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

function wrap180(deg: number): number {
  let d = wrap360(deg);
  if (d > 180) d -= 360;
  return d;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

interface RGB {
  r: number;
  g: number;
  b: number;
}

function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return {
    r: (n >> 16) & 255,
    g: (n >> 8) & 255,
    b: n & 255,
  };
}

function rgbToHex(c: RGB): string {
  const toHex = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(c.r)}${toHex(c.g)}${toHex(c.b)}`;
}

function lerpHex(a: string, b: string, t: number): string {
  const k = clamp01(t);
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return rgbToHex({
    r: ca.r + (cb.r - ca.r) * k,
    g: ca.g + (cb.g - ca.g) * k,
    b: ca.b + (cb.b - ca.b) * k,
  });
}

function normalizeVec(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function altAzToDir(altitudeRad: number, azimuthRad: number): Vec3 {
  // Three.js world frame: -Z = North, +X = East, +Y = Up, +Z = South
  const cosAlt = Math.cos(altitudeRad);
  return normalizeVec({
    x: cosAlt * Math.sin(azimuthRad),
    y: Math.sin(altitudeRad),
    z: -cosAlt * Math.cos(azimuthRad),
  });
}

function computeAltAz(
  latRad: number,
  decRad: number,
  hourAngleRad: number
): { altitudeRad: number; azimuthRad: number } {
  const sinAlt = Math.max(
    -1,
    Math.min(1, Math.sin(latRad) * Math.sin(decRad) + Math.cos(latRad) * Math.cos(decRad) * Math.cos(hourAngleRad))
  );
  const altitudeRad = Math.asin(sinAlt);
  const cosAlt = Math.cos(altitudeRad);
  const denom = Math.cos(latRad) * Math.max(0.0001, cosAlt);
  const cosAz = Math.max(-1, Math.min(1, (Math.sin(decRad) - Math.sin(latRad) * sinAlt) / denom));
  let azimuthRad = Math.acos(cosAz);
  if (Math.sin(hourAngleRad) > 0) {
    azimuthRad = Math.PI * 2 - azimuthRad;
  }
  return { altitudeRad, azimuthRad };
}

/**
 * Computes real 1:1 solar & lunar ephemeris locked to Turkey Time (UTC+3),
 * defaulting to Istanbul coordinates (41.0082°N, 28.9784°E).
 */
export function computeSolarState(
  serverNowMs: number,
  hourOverride?: number | null,
  latDeg = 41.0082,
  lonDeg = 28.9784
): SolarState {
  const actualTurkeyHour = getTurkeyHoursDecimal(serverNowMs);
  const hasOverride = hourOverride !== null && hourOverride !== undefined && Number.isFinite(hourOverride);
  const turkeyHour = hasOverride
    ? ((hourOverride % 24) + 24) % 24
    : actualTurkeyHour;

  // Adjust effective UTC timestamp so Julian Day reflects the exact overridden hour on the same Turkey calendar date
  const shiftedMs = serverNowMs + TURKEY_UTC_OFFSET_MS;
  const effectiveUtcMs = hasOverride
    ? shiftedMs - (actualTurkeyHour - turkeyHour) * 3_600_000 - TURKEY_UTC_OFFSET_MS
    : serverNowMs;

  // Astronomical Julian Day (UTC)
  const jd = effectiveUtcMs / 86_400_000 + 2440587.5;
  const d = jd - 2451545.0; // Days since J2000.0

  // Solar coordinates (low-precision astronomical almanac accurate to ~0.01 deg)
  const meanLongitudeDeg = wrap360(280.460 + 0.9856474 * d);
  const meanAnomalyDeg = wrap360(357.528 + 0.9856003 * d);
  const gRad = meanAnomalyDeg * DEG2RAD;

  const eclipticLonDeg = wrap360(
    meanLongitudeDeg + 1.915 * Math.sin(gRad) + 0.020 * Math.sin(2 * gRad)
  );
  const obliquityDeg = 23.439 - 0.0000004 * d;

  const lambdaRad = eclipticLonDeg * DEG2RAD;
  const epsRad = obliquityDeg * DEG2RAD;

  const sinDec = Math.sin(epsRad) * Math.sin(lambdaRad);
  const decRad = Math.asin(Math.max(-1, Math.min(1, sinDec)));

  const raRad = Math.atan2(Math.cos(epsRad) * Math.sin(lambdaRad), Math.cos(lambdaRad));
  const raDeg = wrap360(raRad * RAD2DEG);

  // Equation of time in minutes
  const eotMin = wrap180(meanLongitudeDeg - raDeg) * 4;

  // True solar time (minutes) relative to Turkey UTC+3 meridian (45°E)
  const trueSolarTimeMin =
    ((turkeyHour * 60 + eotMin + 4 * (lonDeg - TURKEY_MERIDIAN_DEG)) % 1440 + 1440) % 1440;
  const hourAngleDeg = trueSolarTimeMin / 4 - 180;
  const hourAngleRad = hourAngleDeg * DEG2RAD;

  const latRad = latDeg * DEG2RAD;
  const { altitudeRad, azimuthRad } = computeAltAz(latRad, decRad, hourAngleRad);
  const altitudeDeg = altitudeRad * RAD2DEG;
  const azimuthDeg = wrap360(azimuthRad * RAD2DEG);
  const direction = altAzToDir(altitudeRad, azimuthRad);

  // Lunar phase (0 = new, 0.5 = full, 1 = new)
  const phaseCycles = (jd - NEW_MOON_EPOCH_JD) / SYNODIC_MONTH_DAYS;
  const moonPhase = ((phaseCycles % 1) + 1) % 1;

  // Approximate lunar declination & hour angle from elongation relative to sun
  const elongationRad = moonPhase * Math.PI * 2;
  const moonEclipticLonRad = lambdaRad + elongationRad;
  const moonNodeLatRad = 5.145 * DEG2RAD * Math.sin(moonEclipticLonRad - d * 0.0009242);
  const moonDecRad = Math.asin(
    Math.max(
      -1,
      Math.min(
        1,
        Math.sin(moonNodeLatRad) * Math.cos(epsRad) +
          Math.cos(moonNodeLatRad) * Math.sin(epsRad) * Math.sin(moonEclipticLonRad)
      )
    )
  );
  // Hour angle lags behind the sun proportionally to phase elongation
  const moonHourAngleRad = hourAngleRad - elongationRad;
  const moonAltAz = computeAltAz(latRad, moonDecRad, moonHourAngleRad);
  const moonDirection = altAzToDir(moonAltAz.altitudeRad, moonAltAz.azimuthRad);

  // Derived atmospheric blending factors
  const nightFactor = smoothstep(5, -14, altitudeDeg);
  const horizonBand = 1 - smoothstep(0, 19, Math.abs(altitudeDeg - 1.5));
  const sunsetFactor = clamp01(horizonBand * (1 - smoothstep(-10, -18, altitudeDeg)));
  const isDaylight = altitudeDeg > -2;
  const isMorning = hourAngleDeg < 0;

  // Palette blending across crisp winter Istanbul sky states
  const dayTop = '#2D5E96';
  const dayHorizon = '#A8C7DF';
  const goldenTop = '#3B4F78';
  const goldenHorizon = '#E8925A';
  const twilightTop = '#1B2542';
  const twilightHorizon = '#5B4969';
  const nightTop = '#070E1E';
  const nightHorizon = '#18253C';

  // Smooth progression from night -> twilight -> golden -> day
  const dayBlend = smoothstep(-4, 18, altitudeDeg);
  const twilightBlend = smoothstep(-16, -2, altitudeDeg);

  let skyTopColor = lerpHex(nightTop, twilightTop, twilightBlend);
  skyTopColor = lerpHex(skyTopColor, goldenTop, smoothstep(-5, 6, altitudeDeg));
  skyTopColor = lerpHex(skyTopColor, dayTop, dayBlend);

  let skyHorizonColor = lerpHex(nightHorizon, twilightHorizon, twilightBlend);
  skyHorizonColor = lerpHex(skyHorizonColor, goldenHorizon, sunsetFactor * 0.92);
  skyHorizonColor = lerpHex(skyHorizonColor, dayHorizon, dayBlend * (1 - sunsetFactor * 0.55));

  let sunColor = lerpHex('#FFB36B', '#FFF5E0', smoothstep(0, 22, altitudeDeg));
  sunColor = lerpHex(sunColor, '#FF6B42', smoothstep(6, -4, altitudeDeg) * 0.72);
  if (nightFactor > 0.85) {
    sunColor = lerpHex(sunColor, '#A7C3E8', (nightFactor - 0.85) / 0.15);
  }

  let ambientColor = lerpHex('#334766', '#8DAAC8', smoothstep(-10, 14, altitudeDeg));
  ambientColor = lerpHex(ambientColor, '#9E7466', sunsetFactor * 0.45);

  let fogColor = lerpHex('#121E32', '#9DBAD4', smoothstep(-10, 16, altitudeDeg));
  fogColor = lerpHex(fogColor, '#966865', sunsetFactor * 0.5);

  let phaseLabel: string;
  if (altitudeDeg < -12) {
    phaseLabel = 'Gece';
  } else if (altitudeDeg < -1) {
    phaseLabel = isMorning ? 'Şafak' : 'Alacakaranlık';
  } else if (altitudeDeg < 11) {
    phaseLabel = isMorning ? 'Gün Doğumu' : 'Altın Saat';
  } else {
    phaseLabel = 'Gündüz';
  }

  return {
    altitudeDeg,
    azimuthDeg,
    direction,
    moonDirection,
    moonPhase,
    nightFactor,
    sunsetFactor,
    skyTopColor,
    skyHorizonColor,
    sunColor,
    ambientColor,
    fogColor,
    isDaylight,
    phaseLabel,
  };
}
