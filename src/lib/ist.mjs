// Deterministic IST (Asia/Kolkata) display helpers. Storage stays UTC.

export const IST_TIME_ZONE = 'Asia/Kolkata';

const IST_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  hourCycle: 'h23',
});

const INVALID_DISPLAY = '—';

export function toDate(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const date = new Date(trimmed);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

function getIstParts(date) {
  const parts = IST_FORMATTER.formatToParts(date);
  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  let hour = map.hour;
  if (hour === '24') hour = '00';
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour,
    minute: map.minute,
  };
}

export function formatIst(value) {
  const date = toDate(value);
  if (!date) return INVALID_DISPLAY;
  const parts = getIstParts(date);
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute} IST`;
}

export function formatIstDate(value) {
  const date = toDate(value);
  if (!date) return INVALID_DISPLAY;
  const parts = getIstParts(date);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function formatIstTime(value) {
  const date = toDate(value);
  if (!date) return INVALID_DISPLAY;
  const parts = getIstParts(date);
  return `${parts.hour}:${parts.minute}`;
}

export function toIstDateString(value) {
  const date = toDate(value);
  if (!date) return null;
  const parts = getIstParts(date);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function isIstDateString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(2000, month - 1, day));
  probe.setUTCFullYear(year);
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function istDayRangeUtc(isoDate) {
  if (!isIstDateString(isoDate)) return null;
  const start = new Date(`${isoDate}T00:00:00+05:30`);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return {
    fromUtc: start.toISOString(),
    toUtc: end.toISOString(),
  };
}
