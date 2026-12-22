// Pure Phase 8 Safety net helpers (UI-12, PIPE-14, PIPE-15, OPS-03, PRIV-03/06,
// TICKET-04, JOB-02..JOB-10). Dependency-free: no React, Next, Node, environment
// reads, console, storage or network imports. Every export tolerates malformed
// input and never mutates its arguments. Raw job ids and unsafe detail values
// are never exposed for manager, agent or viewer roles.

const IST_OFFSET_MS = 330 * 60 * 1000;
const DEFAULT_AUDIO_CAP_MB = 600;
const VALID_ROLES = ['admin', 'manager', 'agent', 'viewer'];
const AUDIO_MODES = ['on_demand', 'flagged_only', 'all'];
const STORAGE_COPY_VALUES = ['created', 'failed'];
const EMAIL_COPY_VALUES = ['accepted', 'not_configured', 'failed'];
const DELIVERY_STATUS_VALUES = ['provider_accepted', 'not_configured', 'failed'];
const TRIGGER_VALUES = ['weekly', 'manual'];

const PROVIDER_NOTE = 'Provider configuration is incomplete; no calls were checked.';

export const JOB_DEFINITIONS = Object.freeze([
  Object.freeze({
    id: 'keep-warm',
    label: 'Keep-warm check',
    schedule: 'Every 5 minutes',
    mode: 'always',
    gate: null,
    gateLabel: 'Always on',
    stalenessMinutes: 15,
    detailKeys: Object.freeze([]),
    detailStatic: 'Keeps the live call path warm so tools answer fast.',
  }),
  Object.freeze({
    id: 'dispatch-due',
    label: 'Due callback calling',
    schedule: 'Every minute when a callback is due',
    mode: 'conditional',
    gate: null,
    gateLabel: 'Runs only when an automatic callback is due and the callback gate is complete.',
    stalenessMinutes: null,
    detailKeys: Object.freeze([]),
    detailStatic: 'Places due automatic callbacks only when a callback is due.',
  }),
  Object.freeze({
    id: 'retry-events',
    label: 'Retry failed call results',
    schedule: 'Every 5 minutes when a failed call result exists',
    mode: 'conditional',
    gate: null,
    gateLabel: 'Runs only when a failed incoming call result exists.',
    stalenessMinutes: null,
    detailKeys: Object.freeze(['retried', 'exhausted']),
    detailStatic: 'Failed incoming call results retry up to 5 times, then alert.',
  }),
  Object.freeze({
    id: 'reconcile',
    label: 'Call sync',
    schedule: 'Every 15 minutes',
    mode: 'always',
    gate: null,
    gateLabel: 'Always on',
    stalenessMinutes: 45,
    detailKeys: Object.freeze(['backfilled', 'deliveries_retried', 'provider_configured']),
    detailStatic:
      'Backfills missing Sarvam calls and failed call-result deliveries from the last 24 hours.',
  }),
  Object.freeze({
    id: 'lost-call-check',
    label: 'Missed-call check',
    schedule: 'Hourly when a provider records source exists',
    mode: 'conditional',
    gate: null,
    gateLabel: 'Runs hourly when a Vobiz call records source exists; fallback upload below.',
    stalenessMinutes: null,
    detailKeys: Object.freeze(['missed_created', 'provider_configured']),
    detailStatic: 'Matches Vobiz call records to calls by number and time window.',
  }),
  Object.freeze({
    id: 'ticket-sla',
    label: 'Due-time check',
    schedule: 'Every 5 minutes when a request is near or past due',
    mode: 'conditional',
    gate: 'sla',
    gateLabel: '',
    stalenessMinutes: null,
    detailKeys: Object.freeze([]),
    detailStatic:
      'Near/past-due alerts fire only when due times are set. New estimate requests and complaints always alert.',
  }),
  Object.freeze({
    id: 'wallet-guard',
    label: 'Credit guard',
    schedule: 'Every 5 minutes',
    mode: 'always',
    gate: null,
    gateLabel: 'Always on',
    stalenessMinutes: 15,
    detailKeys: Object.freeze([]),
    detailStatic:
      'Raises low-credit, one-day-credit and zero/grace alerts; calls are never stopped automatically.',
  }),
  Object.freeze({
    id: 'capacity-watch',
    label: 'Call limit watch',
    schedule: 'Every 15 minutes',
    mode: 'always',
    gate: null,
    gateLabel: 'Always on',
    stalenessMinutes: 45,
    detailKeys: Object.freeze([]),
    detailStatic: 'Compares measured peak calls with 70% of the plan limit.',
  }),
  Object.freeze({
    id: 'daily-digest',
    label: 'Daily summary email',
    schedule: "Daily at the client's chosen time",
    mode: 'always',
    gate: 'digest',
    gateLabel: '',
    stalenessMinutes: 26 * 60,
    detailKeys: Object.freeze(['delivery_status', 'sent']),
    detailStatic:
      "Sends yesterday's calls, requests, hot-interest callers and planned visits by email only when enabled at the client's chosen time; WhatsApp is not available yet.",
  }),
  Object.freeze({
    id: 'audio-archive',
    label: 'Audio archive',
    schedule: 'Every 5 minutes when audio is pending',
    mode: 'conditional',
    gate: 'audio',
    gateLabel: '',
    stalenessMinutes: null,
    detailKeys: Object.freeze([
      'archived_count',
      'archive_bytes',
      'cap_mb',
      'evicted_count',
      'pending_count',
    ]),
    detailStatic: null,
  }),
  Object.freeze({
    id: 'daily-maintenance',
    label: 'Daily cleanup',
    schedule: 'Daily at 03:00 IST (cron 21:30 UTC previous day)',
    mode: 'always',
    gate: null,
    gateLabel: 'Always on',
    stalenessMinutes: 26 * 60,
    detailKeys: Object.freeze([
      'raw_payloads_purged',
      'job_logs_purged',
      'db_percent',
      'storage_percent',
      'transcript_trimmed',
      'transcript_retention_days',
    ]),
    detailStatic: null,
  }),
  Object.freeze({
    id: 'weekly-export',
    label: 'Weekly backup',
    schedule: 'Weekly Sunday 02:00 IST',
    mode: 'always',
    gate: null,
    gateLabel: 'Always on',
    stalenessMinutes: 8 * 24 * 60,
    detailKeys: Object.freeze(['copies_kept', 'storage_copy', 'email_copy', 'trigger']),
    detailStatic: 'Callers, calls (without transcripts), requests, callbacks and credit.',
  }),
  Object.freeze({
    id: 'heartbeat',
    label: 'Heartbeat',
    schedule: 'Hourly',
    mode: 'always',
    gate: null,
    gateLabel: 'Always on',
    stalenessMinutes: 2 * 60,
    detailKeys: Object.freeze([]),
    detailStatic:
      'Touches the API and records a job run. An external uptime monitor checks the health endpoint because a paused project cannot alert on itself.',
  }),
]);

export const JOB_IDS = Object.freeze(JOB_DEFINITIONS.map((job) => job.id));

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function toFiniteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toDateMs(value) {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) return null;
    let ms = Date.parse(trimmed);
    if (!Number.isFinite(ms) && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(trimmed)) {
      ms = Date.parse(trimmed.replace(' ', 'T'));
    }
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function lookup(source, key) {
  if (!key) return null;
  if (source instanceof Map) return source.has(key) ? source.get(key) : null;
  if (isPlainObject(source) && hasOwn(source, key)) return source[key];
  if (source !== null && typeof source === 'object' && hasOwn(source, key)) return source[key];
  return null;
}

function definitionFor(jobOrId) {
  if (typeof jobOrId === 'string') {
    return JOB_DEFINITIONS.find((job) => job.id === jobOrId) || null;
  }
  if (isPlainObject(jobOrId) && typeof jobOrId.id === 'string') {
    return JOB_DEFINITIONS.find((job) => job.id === jobOrId.id) || null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Role visibility helpers
// ---------------------------------------------------------------------------

export function canViewSafetyNet(role) {
  return role === 'admin' || role === 'manager';
}

export function canManageSafetyActions(role) {
  return role === 'admin' || role === 'manager';
}

export function canViewRawJobId(role) {
  return role === 'admin';
}

export function isSystemTermVisible(role, term) {
  if (role !== 'admin') return false;
  if (typeof term !== 'string') return false;
  return term.trim().length > 0;
}

export function jobLabel(jobId) {
  const def = definitionFor(jobId);
  return def ? def.label : '';
}

// ---------------------------------------------------------------------------
// Settings gates
// ---------------------------------------------------------------------------

function hasPositiveSla(slaHours) {
  if (typeof slaHours === 'number') return Number.isFinite(slaHours) && slaHours > 0;
  if (isPlainObject(slaHours)) {
    return Object.keys(slaHours).some((key) => {
      const n = toFiniteNumber(slaHours[key]);
      return n !== null && n > 0;
    });
  }
  return false;
}

function parseDigestTime(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  const label = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  return { hours, minutes, label };
}

function audioModeFrom(settings) {
  const raw = typeof settings.audio_mode === 'string' ? settings.audio_mode.trim().toLowerCase() : '';
  return AUDIO_MODES.includes(raw) ? raw : 'on_demand';
}

function audioModeLabel(mode) {
  if (mode === 'flagged_only') return 'Flagged calls only';
  if (mode === 'all') return 'All calls';
  return 'On demand (default)';
}

function audioCapFrom(settings) {
  const cap = toFiniteNumber(settings.audio_archive_cap_mb);
  if (cap !== null && cap > 0) return Math.trunc(cap);
  return DEFAULT_AUDIO_CAP_MB;
}

export function jobGateState(job, settings) {
  const def = definitionFor(job);
  if (!def) {
    return {
      open: false,
      label: '',
      gate: null,
      mode: null,
      digestTime: null,
      audioMode: null,
      audioModeLabel: null,
      capMb: null,
    };
  }
  const settingsIn = isPlainObject(settings) ? settings : {};
  if (def.gate === 'sla') {
    const open = hasPositiveSla(settingsIn.sla_hours);
    return {
      open,
      label: open ? 'On — due times set' : 'Off — no due times set',
      gate: 'sla',
      mode: def.mode,
      digestTime: null,
      audioMode: null,
      audioModeLabel: null,
      capMb: null,
    };
  }
  if (def.gate === 'digest') {
    const enabled = settingsIn.digest_enabled === true;
    const parsed = parseDigestTime(settingsIn.digest_time);
    const email =
      typeof settingsIn.alert_email === 'string' ? settingsIn.alert_email.trim() : '';
    if (!enabled) {
      return {
        open: false,
        label: 'Off — daily summary disabled',
        gate: 'digest',
        mode: def.mode,
        digestTime: parsed ? parsed.label : null,
        audioMode: null,
        audioModeLabel: null,
        capMb: null,
      };
    }
    if (!parsed) {
      return {
        open: false,
        label: 'Off — time not set',
        gate: 'digest',
        mode: def.mode,
        digestTime: null,
        audioMode: null,
        audioModeLabel: null,
        capMb: null,
      };
    }
    if (email.length === 0) {
      return {
        open: true,
        label: 'On — no alert email set',
        gate: 'digest',
        mode: def.mode,
        digestTime: parsed.label,
        audioMode: null,
        audioModeLabel: null,
        capMb: null,
      };
    }
    return {
      open: true,
      label: `On — daily at ${parsed.label} IST`,
      gate: 'digest',
      mode: def.mode,
      digestTime: parsed.label,
      audioMode: null,
      audioModeLabel: null,
      capMb: null,
    };
  }
  if (def.gate === 'audio') {
    const mode = audioModeFrom(settingsIn);
    const capMb = audioCapFrom(settingsIn);
    if (mode === 'on_demand') {
      return {
        open: false,
        label: 'Idle — on demand (nothing archived)',
        gate: 'audio',
        mode: def.mode,
        digestTime: null,
        audioMode: mode,
        audioModeLabel: audioModeLabel(mode),
        capMb,
      };
    }
    if (mode === 'flagged_only') {
      return {
        open: true,
        label: `On — flagged calls only (cap ${capMb} MB)`,
        gate: 'audio',
        mode: def.mode,
        digestTime: null,
        audioMode: mode,
        audioModeLabel: audioModeLabel(mode),
        capMb,
      };
    }
    return {
      open: true,
      label: 'On — all calls (not suitable for free plan)',
      gate: 'audio',
      mode: def.mode,
      digestTime: null,
      audioMode: mode,
      audioModeLabel: audioModeLabel(mode),
      capMb,
    };
  }
  return {
    open: true,
    label: def.gateLabel || 'Always on',
    gate: null,
    mode: def.mode,
    digestTime: null,
    audioMode: null,
    audioModeLabel: null,
    capMb: null,
  };
}

// ---------------------------------------------------------------------------
// Safe allowlisted detail readers and summaries
// ---------------------------------------------------------------------------

function safeNonNegativeNumber(detail, key) {
  if (!isPlainObject(detail) || !hasOwn(detail, key)) return null;
  const value = detail[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.trunc(value);
}

function safePositiveNumber(detail, key) {
  if (!isPlainObject(detail) || !hasOwn(detail, key)) return null;
  const value = detail[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return value;
}

function safePercent(detail, key) {
  if (!isPlainObject(detail) || !hasOwn(detail, key)) return null;
  const value = detail[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    return null;
  }
  return value;
}

function safeEnum(detail, key, allowed) {
  if (!isPlainObject(detail) || !hasOwn(detail, key)) return null;
  const value = detail[key];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return allowed.includes(trimmed) ? trimmed : null;
}

function safeBoolean(detail, key) {
  if (!isPlainObject(detail) || !hasOwn(detail, key)) return null;
  return typeof detail[key] === 'boolean' ? detail[key] : null;
}

function safeCopiesKept(detail) {
  if (!isPlainObject(detail) || !hasOwn(detail, 'copies_kept')) return null;
  const value = detail.copies_kept;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 4) return null;
  return Math.trunc(value);
}

export function safeJobDetailSummary(job, detail) {
  const def = definitionFor(job);
  if (!def) return null;
  const d = isPlainObject(detail) ? detail : null;
  const parts = [];

  if (d) {
    if (def.id === 'retry-events') {
      const retried = safeNonNegativeNumber(d, 'retried');
      const exhausted = safeNonNegativeNumber(d, 'exhausted');
      if (retried !== null || exhausted !== null) {
        parts.push(
          `${retried !== null ? retried : 0} retried, ${exhausted !== null ? exhausted : 0} exhausted after 5 tries.`,
        );
      }
    } else if (def.id === 'reconcile') {
      const backfilled = safeNonNegativeNumber(d, 'backfilled');
      const deliveries = safeNonNegativeNumber(d, 'deliveries_retried');
      if (backfilled !== null || deliveries !== null) {
        parts.push(
          `${backfilled !== null ? backfilled : 0} backfilled, ${deliveries !== null ? deliveries : 0} deliveries retried.`,
        );
      }
      if (safeBoolean(d, 'provider_configured') === false) parts.push(PROVIDER_NOTE);
    } else if (def.id === 'lost-call-check') {
      const missed = safeNonNegativeNumber(d, 'missed_created');
      if (missed !== null) parts.push(`${missed} missed calls created.`);
      if (safeBoolean(d, 'provider_configured') === false) parts.push(PROVIDER_NOTE);
    } else if (def.id === 'audio-archive') {
      const archived = safeNonNegativeNumber(d, 'archived_count');
      const evicted = safeNonNegativeNumber(d, 'evicted_count');
      const pending = safeNonNegativeNumber(d, 'pending_count');
      if (archived !== null || evicted !== null || pending !== null) {
        parts.push(
          `${archived !== null ? archived : 0} archived, ${evicted !== null ? evicted : 0} evicted (oldest unstarred first), ${pending !== null ? pending : 0} pending.`,
        );
      }
    } else if (def.id === 'daily-maintenance') {
      const rawPurged = safeNonNegativeNumber(d, 'raw_payloads_purged');
      const logsPurged = safeNonNegativeNumber(d, 'job_logs_purged');
      const dbPercent = safePercent(d, 'db_percent');
      const storagePercent = safePercent(d, 'storage_percent');
      if (
        rawPurged !== null &&
        logsPurged !== null &&
        dbPercent !== null &&
        storagePercent !== null
      ) {
        parts.push(
          `${rawPurged} raw payloads purged, ${logsPurged} job records purged; database ${dbPercent}%, file storage ${storagePercent}%.`,
        );
      }
    } else if (def.id === 'weekly-export') {
      const copies = safeCopiesKept(d);
      const storageCopy = safeEnum(d, 'storage_copy', STORAGE_COPY_VALUES);
      const emailCopy = safeEnum(d, 'email_copy', EMAIL_COPY_VALUES);
      if (copies !== null || storageCopy !== null || emailCopy !== null) {
        parts.push(
          `${copies !== null ? String(copies) : 'not reported'} of 4 copies kept; storage copy ${storageCopy !== null ? storageCopy : 'not reported'}; email copy ${emailCopy !== null ? emailCopy : 'not reported'}.`,
        );
      }
    } else if (def.id === 'daily-digest') {
      const deliveryStatus = safeEnum(d, 'delivery_status', DELIVERY_STATUS_VALUES);
      const sent = safeBoolean(d, 'sent');
      if (deliveryStatus === 'not_configured') {
        parts.push('Email delivery not configured; no email was sent.');
      } else if (deliveryStatus === 'provider_accepted') {
        parts.push('Email accepted by provider (inbox delivery is not confirmed).');
      } else if (deliveryStatus === 'failed') {
        parts.push('Email delivery failed.');
      }
      if (sent === false && deliveryStatus === null) {
        parts.push('No email was sent.');
      }
    }
  }

  if (def.detailStatic) parts.push(def.detailStatic);
  if (parts.length === 0) return null;
  return parts.join(' ');
}

export function archiveSummary(detail, settings) {
  const d = isPlainObject(detail) ? detail : null;
  const settingsIn = isPlainObject(settings) ? settings : {};
  const mode = audioModeFrom(settingsIn);
  const archived = safeNonNegativeNumber(d, 'archived_count');
  const archiveBytes = safeNonNegativeNumber(d, 'archive_bytes');
  const detailCap = safePositiveNumber(d, 'cap_mb');
  const settingsCap = toFiniteNumber(settingsIn.audio_archive_cap_mb);
  const capMb =
    detailCap !== null
      ? Math.trunc(detailCap)
      : settingsCap !== null && settingsCap > 0
        ? Math.trunc(settingsCap)
        : DEFAULT_AUDIO_CAP_MB;
  const evicted = safeNonNegativeNumber(d, 'evicted_count');
  const pending = safeNonNegativeNumber(d, 'pending_count');
  const capUsagePercent =
    archiveBytes !== null && capMb > 0
      ? Math.round((archiveBytes / (capMb * 1024 * 1024)) * 100 * 10) / 10
      : null;
  const hasDetail =
    archived !== null ||
    archiveBytes !== null ||
    detailCap !== null ||
    evicted !== null ||
    pending !== null;
  return {
    hasDetail,
    audioMode: mode,
    audioModeLabel: audioModeLabel(mode),
    archived_count: archived,
    archive_bytes: archiveBytes,
    cap_mb: capMb,
    cap_usage_percent: capUsagePercent,
    evicted_count: evicted,
    pending_count: pending,
  };
}

export function maintenanceSummary(detail) {
  const d = isPlainObject(detail) ? detail : null;
  const rawPurged = safeNonNegativeNumber(d, 'raw_payloads_purged');
  const logsPurged = safeNonNegativeNumber(d, 'job_logs_purged');
  const dbPercent = safePercent(d, 'db_percent');
  const storagePercent = safePercent(d, 'storage_percent');
  const transcriptTrimmed = safeNonNegativeNumber(d, 'transcript_trimmed');
  const retentionDays = safeNonNegativeNumber(d, 'transcript_retention_days');
  const hasDetail =
    rawPurged !== null ||
    logsPurged !== null ||
    dbPercent !== null ||
    storagePercent !== null ||
    transcriptTrimmed !== null ||
    retentionDays !== null;
  return {
    hasDetail,
    raw_payloads_purged: rawPurged,
    job_logs_purged: logsPurged,
    db_percent: dbPercent,
    storage_percent: storagePercent,
    transcript_trimmed: transcriptTrimmed,
    transcript_retention_days: retentionDays,
    warning80:
      (dbPercent !== null && dbPercent >= 80) ||
      (storagePercent !== null && storagePercent >= 80),
  };
}

export function exportSummary(detail) {
  const d = isPlainObject(detail) ? detail : null;
  const copiesKept = safeCopiesKept(d);
  const storageCopy = safeEnum(d, 'storage_copy', STORAGE_COPY_VALUES);
  const emailCopy = safeEnum(d, 'email_copy', EMAIL_COPY_VALUES);
  const trigger = safeEnum(d, 'trigger', TRIGGER_VALUES);
  const hasDetail =
    copiesKept !== null ||
    storageCopy !== null ||
    emailCopy !== null ||
    trigger !== null;
  const copiesLabel =
    copiesKept !== null ? `${copiesKept} of 4` : 'Copy count is reported by the weekly backup job.';
  const storageCopyLabel =
    storageCopy === 'created' ? 'Created' : storageCopy === 'failed' ? 'Failed' : 'Not reported';
  const emailCopyLabel =
    emailCopy === 'accepted'
      ? 'Provider accepted'
      : emailCopy === 'not_configured'
        ? 'Not configured — no email sent'
        : emailCopy === 'failed'
          ? 'Failed'
          : 'Not reported';
  const emailWarning = emailCopy === 'not_configured' || emailCopy === 'failed';
  const warningCopy = emailWarning
    ? `Off-project copy was not sent: the email copy status is ${emailCopyLabel}. Only the in-project copy may exist — fix the email sender or developer recipient configuration and try again.`
    : '';
  return {
    hasDetail,
    copies_kept: copiesKept,
    storage_copy: storageCopy,
    email_copy: emailCopy,
    trigger,
    copiesLabel,
    storageCopyLabel,
    emailCopyLabel,
    emailWarning,
    warningCopy,
  };
}

// ---------------------------------------------------------------------------
// Job health summary
// ---------------------------------------------------------------------------

function digestStaleMs(nowMs, latestMs, digestTime) {
  const twentySixHours = 26 * 60 * 60 * 1000;
  if (nowMs - latestMs > twentySixHours) return true;
  if (typeof digestTime !== 'string') return false;
  const match = /^(\d{2}):(\d{2})$/.exec(digestTime);
  if (!match) return false;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return false;
  const istNow = new Date(nowMs + IST_OFFSET_MS);
  const scheduledMs =
    Date.UTC(
      istNow.getUTCFullYear(),
      istNow.getUTCMonth(),
      istNow.getUTCDate(),
      hours,
      minutes,
    ) - IST_OFFSET_MS;
  const strictCutoff = scheduledMs + 2 * 60 * 60 * 1000;
  return nowMs > strictCutoff && latestMs < strictCutoff;
}

export function summariseJobHealth(input) {
  const source = isPlainObject(input) ? input : {};
  const settings = isPlainObject(source.settings) ? source.settings : {};
  const rawNow =
    source.now === undefined || source.now === null ? Date.now() : source.now;
  const nowMs = toDateMs(rawNow);
  const effectiveNow = nowMs === null ? Date.now() : nowMs;
  const jobRunsByJob = source.jobRunsByJob;

  const rows = JOB_DEFINITIONS.map((def) => {
    const gate = jobGateState(def.id, settings);
    const rawRows = lookup(jobRunsByJob, def.id);
    const parsedRows = [];
    if (Array.isArray(rawRows)) {
      rawRows.forEach((row, index) => {
        if (!isPlainObject(row)) return;
        if (typeof row.job === 'string' && row.job !== def.id) return;
        const startedMs = toDateMs(row.started_at);
        if (startedMs === null) return;
        parsedRows.push({ row, startedMs, index });
      });
    }
    parsedRows.sort((a, b) => {
      if (a.startedMs !== b.startedMs) return b.startedMs - a.startedMs;
      return a.index - b.index;
    });
    const latest = parsedRows.length > 0 ? parsedRows[0] : null;

    let status = 'No run recorded';
    let statusTone = 'neutral';
    let stale = false;
    let notConfigured = false;
    let lastRunOk = null;
    let lastRunAt = null;

    if (!gate || !gate.open) {
      status = 'Off';
      statusTone = 'closed';
    } else if (!latest) {
      if (def.mode === 'conditional') {
        status = 'Waiting for work';
        statusTone = 'neutral';
      } else {
        status = 'No run recorded';
        statusTone = 'neutral';
      }
    } else {
      lastRunAt = new Date(latest.startedMs).toISOString();
      lastRunOk = latest.row.ok === true;
      if (latest.row.ok !== true) {
        status = 'Failed';
        statusTone = 'danger';
      } else if (
        (def.id === 'reconcile' || def.id === 'lost-call-check') &&
        isPlainObject(latest.row.detail) &&
        latest.row.detail.provider_configured === false
      ) {
        status = 'Not configured';
        statusTone = 'warning';
        notConfigured = true;
      } else if (
        def.id === 'daily-digest' &&
        safeEnum(latest.row.detail, 'delivery_status', DELIVERY_STATUS_VALUES) ===
          'not_configured'
      ) {
        status = 'Not configured';
        statusTone = 'warning';
        notConfigured = true;
      } else if (def.id === 'daily-digest') {
        if (digestStaleMs(effectiveNow, latest.startedMs, gate.digestTime)) {
          status = 'Stale';
          statusTone = 'warning';
          stale = true;
        } else {
          status = 'OK';
          statusTone = 'success';
        }
      } else if (def.stalenessMinutes !== null) {
        const ageMs = effectiveNow - latest.startedMs;
        if (ageMs > def.stalenessMinutes * 60 * 1000) {
          status = 'Stale';
          statusTone = 'warning';
          stale = true;
        } else {
          status = 'OK';
          statusTone = 'success';
        }
      } else {
        status = 'OK';
        statusTone = 'success';
      }
    }

    const rawDetail = latest ? latest.row.detail : null;
    return {
      job: def.id,
      label: def.label,
      schedule: def.schedule,
      mode: def.mode,
      isAlwaysOn: def.mode === 'always',
      gate: gate ? gate.gate : null,
      gateOpen: Boolean(gate && gate.open),
      gateLabel: gate ? gate.label : '',
      digestTime: gate ? gate.digestTime : null,
      status,
      statusTone,
      stale,
      notConfigured,
      lastRunAt,
      lastRunOk,
      detail: safeJobDetailSummary(def.id, rawDetail),
    };
  });

  const alwaysOnMissingLabels = [];
  const alwaysOnProblemLabels = [];
  const alwaysOnNotConfiguredLabels = [];
  let alwaysOnMissing = false;
  let alwaysOnProblem = false;
  let alwaysOnNotConfigured = false;
  let activeAlwaysCount = 0;
  let activeAlwaysOk = 0;

  for (const row of rows) {
    if (!row.isAlwaysOn) continue;
    if (row.status === 'Off') continue;
    activeAlwaysCount += 1;
    if (row.status === 'OK') activeAlwaysOk += 1;
    else if (row.status === 'No run recorded') {
      alwaysOnMissing = true;
      alwaysOnMissingLabels.push(row.label);
    } else if (row.status === 'Failed' || row.status === 'Stale') {
      alwaysOnProblem = true;
      alwaysOnProblemLabels.push(row.label);
    } else if (row.status === 'Not configured') {
      alwaysOnNotConfigured = true;
      alwaysOnNotConfiguredLabels.push(row.label);
    }
  }

  const allAlwaysOnOk =
    activeAlwaysCount > 0 && activeAlwaysOk === activeAlwaysCount;
  const notices = [];
  if (alwaysOnMissing) {
    notices.push({
      tone: 'warning',
      text: 'Some always-on jobs have no recorded runs. Check that the schedules are applied and the project is not paused.',
    });
  }
  if (alwaysOnProblem) {
    notices.push({
      tone: 'warning',
      text: `Some scheduled jobs failed or have not run recently: ${alwaysOnProblemLabels.join(', ')}. Check job detail and the runbook.`,
    });
  }
  if (alwaysOnNotConfigured) {
    const providerOnly = alwaysOnNotConfiguredLabels.every(
      (label) => label === 'Call sync' || label === 'Missed-call check',
    );
    notices.push({
      tone: 'warning',
      text: providerOnly
        ? PROVIDER_NOTE
        : 'Some scheduled jobs are not configured; no email or provider call was sent. Check their detail and settings.',
    });
  }
  if (notices.length === 0 && allAlwaysOnOk) {
    notices.push({
      tone: 'success',
      text: 'All always-on jobs have a recent successful run.',
    });
  }

  return {
    rows,
    notices,
    alwaysOnMissing,
    alwaysOnMissingLabels,
    alwaysOnProblem,
    alwaysOnProblemLabels,
    alwaysOnNotConfigured,
    alwaysOnNotConfiguredLabels,
    allAlwaysOnOk,
    now: effectiveNow,
  };
}
