// Pure browser-side IST business-status and rota helpers mirroring the Phase 4
// caller-context evaluator. No imports, no environment reads, no network, no
// storage and no logging. Inputs are never mutated; the live start hook remains
// authoritative for actual call routing.

export const DAY_LABELS = Object.freeze([
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
]);

const IST_OFFSET_MS = 330 * 60 * 1000;

const WITHHELD_MARKERS = Object.freeze([
  'withheld',
  'private',
  'anonymous',
  'unknown',
  'restricted',
  'blocked',
  'unavailable',
  'invalid',
  'hidden',
  'null',
  'none',
]);

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function objectRows(value) {
  if (!Array.isArray(value)) return [];
  const rows = [];
  for (const item of value) {
    if (isPlainObject(item)) rows.push(item);
  }
  return rows;
}

function trimmedString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function parseInteger(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return Math.trunc(parsed);
  }
  return null;
}

function parseRank(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return 1;
}

function parseTimeToMinutes(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = match[3] === undefined ? 0 : Number(match[3]);
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59 ||
    seconds < 0 ||
    seconds > 59
  ) {
    return null;
  }
  return hours * 60 + minutes;
}

function isWithheldNumber(raw) {
  if (typeof raw !== 'string') return true;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return true;
  return WITHHELD_MARKERS.includes(trimmed.toLowerCase());
}

function normalisePhoneE164(raw) {
  if (isWithheldNumber(raw)) return null;
  const trimmed = raw.trim();
  const stripped = trimmed.replace(/[\s\-.()]/g, '');
  if (stripped.length === 0) return null;
  if (/^\+91[6-9]\d{9}$/.test(stripped)) return stripped;
  if (/^91[6-9]\d{9}$/.test(stripped)) return `+${stripped}`;
  if (/^0[6-9]\d{9}$/.test(stripped)) return `+91${stripped.slice(1)}`;
  if (/^[6-9]\d{9}$/.test(stripped)) return `+91${stripped}`;
  if (stripped.startsWith('+91')) return null;
  if (/^\+\d{10,15}$/.test(stripped)) return stripped;
  return null;
}

function formatPhoneDisplay(phoneE164) {
  const digits = String(phoneE164 ?? '').replace(/\D/g, '');
  if (digits.length === 0) return '';
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ').trim();
}

export function istPartsFromEpochMs(nowMs) {
  const ms = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : 0;
  const ist = new Date(ms + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth() + 1;
  const day = ist.getUTCDate();
  const date =
    String(year).padStart(4, '0') +
    '-' +
    String(month).padStart(2, '0') +
    '-' +
    String(day).padStart(2, '0');
  return {
    date,
    dayOfWeek: ist.getUTCDay(),
    minutes: ist.getUTCHours() * 60 + ist.getUTCMinutes(),
  };
}

function isHolidayDate(holidays, istDate) {
  for (const row of objectRows(holidays)) {
    const rawDay = trimmedString(row.day);
    if (rawDay.length === 0) continue;
    const dayText = rawDay.length >= 10 ? rawDay.slice(0, 10) : rawDay;
    if (dayText === istDate) return true;
  }
  return false;
}

function isOpenOnStartDay(minutes, fromMinutes, toMinutes) {
  if (fromMinutes === toMinutes) return false;
  if (fromMinutes < toMinutes) {
    return minutes >= fromMinutes && minutes < toMinutes;
  }
  return minutes >= fromMinutes;
}

function isOvernightContinuation(minutes, fromMinutes, toMinutes) {
  return fromMinutes > toMinutes && minutes < toMinutes;
}

export function computeBusinessStatus(hours, holidays, nowMs) {
  const hourRows = objectRows(hours);
  if (hourRows.length === 0) return 'unknown';
  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) return 'unknown';

  const parts = istPartsFromEpochMs(nowMs);
  if (isHolidayDate(holidays, parts.date)) return 'holiday';

  let today = null;
  let previous = null;
  const previousDayOfWeek = (parts.dayOfWeek + 6) % 7;
  for (const row of hourRows) {
    const day = parseInteger(row.day_of_week);
    if (day === parts.dayOfWeek && today === null) today = row;
    if (day === previousDayOfWeek && previous === null) previous = row;
  }

  if (previous !== null && previous.closed !== true) {
    const prevOpen = parseTimeToMinutes(previous.open_time);
    const prevClose = parseTimeToMinutes(previous.close_time);
    if (
      prevOpen !== null &&
      prevClose !== null &&
      isOvernightContinuation(parts.minutes, prevOpen, prevClose)
    ) {
      return 'open';
    }
  }

  if (today === null) return 'unknown';
  if (today.closed === true) return 'closed';

  const openMinutes = parseTimeToMinutes(today.open_time);
  const closeMinutes = parseTimeToMinutes(today.close_time);
  if (openMinutes === null || closeMinutes === null) return 'unknown';
  if (openMinutes === closeMinutes) return 'closed';
  return isOpenOnStartDay(parts.minutes, openMinutes, closeMinutes) ? 'open' : 'closed';
}

function pickRotaTransfer(bundle, nowMs, businessStatus) {
  const none = { available: 'no', number: '', row: null };
  const safeBundle = isPlainObject(bundle) ? bundle : {};

  const settings = isPlainObject(safeBundle.settings) ? safeBundle.settings : {};
  if (settings.transfer_enabled !== true) return none;
  if (businessStatus === 'closed' || businessStatus === 'holiday') return none;

  const contact = isPlainObject(safeBundle.contact) ? safeBundle.contact : null;
  if (contact !== null && contact.blocked === true) return none;

  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) return none;
  const parts = istPartsFromEpochMs(nowMs);

  let best = null;
  const previousDayOfWeek = (parts.dayOfWeek + 6) % 7;
  for (const row of objectRows(safeBundle.staff_directory)) {
    if (row.active === false) continue;
    if (!Array.isArray(row.days)) continue;
    const parsedDays = [];
    for (const day of row.days) {
      const value = parseInteger(day);
      if (value !== null) parsedDays.push(value);
    }

    const fromMinutes = parseTimeToMinutes(row.from_time);
    const toMinutes = parseTimeToMinutes(row.to_time);
    if (fromMinutes === null || toMinutes === null || fromMinutes === toMinutes) continue;

    let covers = false;
    if (fromMinutes < toMinutes) {
      covers =
        parsedDays.includes(parts.dayOfWeek) &&
        isOpenOnStartDay(parts.minutes, fromMinutes, toMinutes);
    } else {
      covers =
        (parsedDays.includes(parts.dayOfWeek) &&
          isOpenOnStartDay(parts.minutes, fromMinutes, toMinutes)) ||
        (parsedDays.includes(previousDayOfWeek) &&
          isOvernightContinuation(parts.minutes, fromMinutes, toMinutes));
    }
    if (!covers) continue;

    const phone = normalisePhoneE164(row.phone_e164);
    if (phone === null) continue;

    const candidate = {
      rank: parseRank(row.rank),
      name: trimmedString(row.name),
      phone,
      row,
    };
    if (
      best === null ||
      candidate.rank < best.rank ||
      (candidate.rank === best.rank &&
        (candidate.name < best.name ||
          (candidate.name === best.name && candidate.phone < best.phone)))
    ) {
      best = candidate;
    }
  }

  if (best === null) return none;
  return { available: 'yes', number: best.phone, row: best.row };
}

export function selectRotaTransfer(bundle, nowMs, businessStatus) {
  const picked = pickRotaTransfer(bundle, nowMs, businessStatus);
  return { available: picked.available, number: picked.number };
}

export function whoIsOnRotaNow(input, nowMs) {
  const safe = isPlainObject(input) ? input : {};
  const businessHours =
    safe.businessHours !== undefined ? safe.businessHours : safe.business_hours;
  const staffDirectory =
    safe.staffDirectory !== undefined ? safe.staffDirectory : safe.staff_directory;
  const settings = isPlainObject(safe.settings) ? safe.settings : {};
  const transfersEnabled = settings.transfer_enabled === true;
  const businessStatus = computeBusinessStatus(businessHours, safe.holidays, nowMs);
  const picked = pickRotaTransfer(
    { settings, staff_directory: staffDirectory },
    nowMs,
    businessStatus,
  );

  let reason;
  if (picked.available === 'yes') reason = 'available';
  else if (!transfersEnabled) reason = 'transfers_disabled';
  else if (businessStatus === 'holiday') reason = 'holiday';
  else if (businessStatus === 'closed') reason = 'closed';
  else if (businessStatus === 'unknown') reason = 'unknown_hours';
  else reason = 'no_rota_coverage';

  let target = null;
  if (picked.available === 'yes' && isPlainObject(picked.row)) {
    target = {
      name: trimmedString(picked.row.name),
      department: trimmedString(picked.row.department),
      phone: formatPhoneDisplay(picked.number),
    };
  }

  return {
    businessStatus,
    transfersEnabled,
    available: picked.available,
    target,
    reason,
  };
}

export function formatBusinessStatus(status) {
  if (status === 'open') return 'Open';
  if (status === 'closed') return 'Closed';
  if (status === 'holiday') return 'Holiday';
  return 'Unknown';
}

export function formatTimeRange(from, to) {
  const fromMinutes = parseTimeToMinutes(from);
  const toMinutes = parseTimeToMinutes(to);
  if (fromMinutes === null || toMinutes === null) return '';
  const format = (minutes) => {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  };
  return `${format(fromMinutes)} to ${format(toMinutes)}`;
}
