/**
 * Authoritative Turkey Time (UTC+3) countdown target for NilfCon 2027.
 * Never rely on uncalibrated client device clocks — always pass serverNowMs.
 */
export const TURKEY_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;
export const NEW_YEAR_TARGET_ISO = '2027-01-01T00:00:00+03:00';
export const NEW_YEAR_TARGET_MS = Date.parse(NEW_YEAR_TARGET_ISO); // 1798750800000

export interface CountdownSnapshot {
  remainingMs: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  isNewYear: boolean;
  isFinalMinute: boolean;
  isFinalTenSeconds: boolean;
  formatted: string;
  turkeyClockText: string;
  turkeyDate: Date;
}

export function getCountdownSnapshot(
  serverNowMs: number,
  targetMs: number = NEW_YEAR_TARGET_MS
): CountdownSnapshot {
  const remainingMs = Math.max(0, targetMs - serverNowMs);
  const isNewYear = serverNowMs >= targetMs;
  const totalSec = Math.ceil(remainingMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  const formatted = isNewYear
    ? '2027!'
    : days > 0
      ? `${pad(days)}:${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
      : `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;

  // Compute wall-clock Turkey time (UTC+3) deterministically regardless of device timezone
  const shifted = new Date(serverNowMs + TURKEY_UTC_OFFSET_MS);
  const tH = pad(shifted.getUTCHours());
  const tM = pad(shifted.getUTCMinutes());
  const tS = pad(shifted.getUTCSeconds());

  return {
    remainingMs,
    days,
    hours,
    minutes,
    seconds,
    isNewYear,
    isFinalMinute: !isNewYear && totalSec <= 60,
    isFinalTenSeconds: !isNewYear && totalSec <= 10,
    formatted,
    turkeyClockText: `${tH}:${tM}:${tS}`,
    turkeyDate: shifted,
  };
}

export function getTurkeyHoursDecimal(serverNowMs: number): number {
  const shifted = new Date(serverNowMs + TURKEY_UTC_OFFSET_MS);
  return (
    shifted.getUTCHours() +
    shifted.getUTCMinutes() / 60 +
    shifted.getUTCSeconds() / 3600 +
    shifted.getUTCMilliseconds() / 3_600_000
  );
}
