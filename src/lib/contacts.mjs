// Pure contacts helpers: merged contact timeline, enquiry-score why/history
// formatting, list/form validators mirroring the Phase 5 contacts handlers,
// and the latest score-lock audit reason parser.
// No framework, Node or browser imports; inputs are never mutated.

const SIGNAL_LABELS = Object.freeze({
  house_construction: 'House construction intent',
  purchase_visit: 'Purchase/visit intent',
  price_or_product_with_series: 'Price/product enquiry (series named)',
  price_or_product_without_series: 'Price/product enquiry (no series)',
  branch_info: 'Branch info only',
  estimate_required: 'Estimate wanted',
  visit_time_given: 'Visit time given',
  quantity_given: 'Quantity given (larger purchase)',
  talk_time_ge_60s: 'Talk time 60 s or more',
  repeat_caller_7d: 'Repeat caller in last 7 days',
});

const KIND_ORDER = Object.freeze({ call: 0, ticket: 1, note: 2, followup: 3 });
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function nonEmptyString(value) {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function toDate(value) {
  let date = null;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    date = new Date(value);
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) return null;
    date = new Date(trimmed);
  } else {
    return null;
  }
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function toIsoString(value) {
  const date = toDate(value);
  return date ? date.toISOString() : null;
}

function fail(error) {
  return { ok: false, error };
}

export function ticketNumberLabel(number) {
  let n = null;
  if (typeof number === 'number') {
    if (Number.isFinite(number)) n = number;
  } else if (typeof number === 'string') {
    const trimmed = number.trim();
    if (trimmed.length > 0) {
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed)) n = parsed;
    }
  }
  if (n === null) return 'T-—';
  return 'T-' + String(Math.trunc(n)).padStart(4, '0');
}

export function buildContactTimeline(input = {}) {
  const source = isPlainObject(input) ? input : {};
  const calls = Array.isArray(source.calls) ? source.calls : [];
  const tickets = Array.isArray(source.tickets) ? source.tickets : [];
  const notes = Array.isArray(source.notes) ? source.notes : [];
  const followups = Array.isArray(source.followups) ? source.followups : [];
  const events = [];

  for (const call of calls) {
    if (!isPlainObject(call)) continue;
    const at = toIsoString(call.started_at);
    if (!at) continue;
    const id = String(call.id ?? '');
    const outcome = nonEmptyString(call.outcome);
    const intent = nonEmptyString(call.intent);
    const summary = nonEmptyString(call.summary);
    const duration = finiteNumber(call.duration_sec);
    const charge = finiteNumber(call.charge);
    const metaParts = [];
    if (summary) metaParts.push(summary);
    if (duration !== null) metaParts.push(duration + ' s');
    if (charge !== null) metaParts.push('Charge ₹' + charge);
    events.push({
      kind: 'call',
      id,
      at,
      title: 'Call — ' + (outcome || intent || 'call'),
      meta: metaParts.join(' · '),
      href: '/call?id=' + encodeURIComponent(id),
    });
  }

  for (const ticket of tickets) {
    if (!isPlainObject(ticket)) continue;
    const at = toIsoString(ticket.created_at);
    if (!at) continue;
    const id = String(ticket.id ?? '');
    const type = nonEmptyString(ticket.type) || 'ticket';
    const status = nonEmptyString(ticket.status);
    const priority = nonEmptyString(ticket.priority);
    events.push({
      kind: 'ticket',
      id,
      at,
      title: ticketNumberLabel(ticket.number) + ' — ' + type,
      meta: [status, priority].filter(Boolean).join(' · '),
      href: '/tickets',
    });
  }

  for (const note of notes) {
    if (!isPlainObject(note)) continue;
    const at = toIsoString(note.created_at);
    if (!at) continue;
    events.push({
      kind: 'note',
      id: String(note.id ?? ''),
      at,
      title: 'Note',
      meta: typeof note.body === 'string' ? note.body : '',
      href: null,
    });
  }

  for (const followup of followups) {
    if (!isPlainObject(followup)) continue;
    const due = toIsoString(followup.due_at);
    const created = toIsoString(followup.created_at);
    const at = due || created;
    if (!at) continue;
    const id = String(followup.id ?? '');
    const kind = nonEmptyString(followup.kind) || 'followup';
    const status = nonEmptyString(followup.status);
    const requested = nonEmptyString(followup.requested_text);
    const mode = nonEmptyString(followup.mode);
    events.push({
      kind: 'followup',
      id,
      at,
      title: kind + ' follow-up',
      meta: [status, requested, mode].filter(Boolean).join(' · '),
      href: null,
    });
  }

  events.sort((a, b) => {
    const byTime = Date.parse(b.at) - Date.parse(a.at);
    if (byTime !== 0) return byTime;
    const byKind = (KIND_ORDER[a.kind] ?? 99) - (KIND_ORDER[b.kind] ?? 99);
    if (byKind !== 0) return byKind;
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  });

  return events;
}

export function formatScoreWhy(contact) {
  const source = isPlainObject(contact) ? contact : {};
  const breakdown = isPlainObject(source.score_breakdown) ? source.score_breakdown : {};
  const rawSignals = Array.isArray(breakdown.signals) ? breakdown.signals : [];

  const signals = [];
  for (const raw of rawSignals) {
    if (!isPlainObject(raw)) continue;
    const name = nonEmptyString(raw.name);
    if (!name) continue;
    const points = finiteNumber(raw.points);
    signals.push({
      name,
      label: SIGNAL_LABELS[name] || name.replace(/_/g, ' '),
      points: points === null ? 0 : points,
    });
  }

  const sumPoints = signals.reduce((sum, signal) => sum + signal.points, 0);
  const breakdownTotal = finiteNumber(breakdown.total);
  const total = breakdownTotal === null ? sumPoints : breakdownTotal;

  const contactScore = finiteNumber(source.score);
  const breakdownScore = finiteNumber(breakdown.score);
  const score = contactScore !== null ? contactScore : breakdownScore !== null ? breakdownScore : null;
  const band = nonEmptyString(source.band) || nonEmptyString(breakdown.band) || null;
  const forcedClosedReason = nonEmptyString(breakdown.forced_closed_reason) || null;

  const rawHistory = Array.isArray(source.score_history) ? source.score_history : [];
  const history = [];
  for (const raw of rawHistory) {
    if (!isPlainObject(raw)) continue;
    const at = toIsoString(raw.at);
    if (!at) continue;
    const stale = raw.stale === true;
    const lockedOrSkipped = raw.locked === true || raw.skipped === true;
    let kind = 'recalculated';
    let label = 'Recalculated';
    if (stale) {
      kind = 'stale';
      label = 'Stale event (not applied)';
    } else if (lockedOrSkipped) {
      kind = 'skipped_locked';
      label = 'Locked score — skipped';
    }
    let entryScore = finiteNumber(raw.score);
    if (entryScore === null) entryScore = finiteNumber(raw.would_be_score);
    const entryBand = nonEmptyString(raw.band) || nonEmptyString(raw.would_be_band) || null;
    let note = '';
    if (stale) {
      note = 'Out of order event';
    } else if (lockedOrSkipped) {
      const wouldBe = raw.would_be_score ?? '—';
      const wouldBeBand = nonEmptyString(raw.would_be_band);
      note =
        'Score locked; would have been ' +
        String(wouldBe) +
        (wouldBeBand ? ' (' + wouldBeBand + ')' : '');
    }
    history.push({
      at,
      kind,
      label,
      score: entryScore,
      band: entryBand,
      note,
    });
  }
  history.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const hasScore = score !== null || band !== null || signals.length > 0;
  return {
    hasScore,
    signals,
    total,
    score,
    band,
    forcedClosedReason,
    history,
  };
}

export function parseListInput(text) {
  let parts;
  if (Array.isArray(text)) {
    parts = text.filter((item) => typeof item === 'string');
  } else if (typeof text === 'string') {
    parts = text.split(/[\n,]+/);
  } else {
    return [];
  }
  const out = [];
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.length === 0) continue;
    if (!out.includes(trimmed)) out.push(trimmed);
  }
  return out;
}

export function normaliseContactEditForm(form) {
  if (!isPlainObject(form)) return fail('Check the form and try again.');

  const rawName = typeof form.name === 'string' ? form.name.trim() : '';
  const name = rawName.length === 0 ? null : rawName;
  if (name !== null && name.length > 200) {
    return fail('Name must be 200 characters or fewer.');
  }

  const rawEmail = typeof form.email === 'string' ? form.email.trim() : '';
  let email = null;
  if (rawEmail.length > 0) {
    if (rawEmail.length > 320 || !EMAIL_RE.test(rawEmail)) {
      return fail('Enter a valid email address.');
    }
    email = rawEmail;
  }

  const rawLanguage = typeof form.language === 'string' ? form.language.trim() : '';
  const language = rawLanguage.length === 0 ? null : rawLanguage;
  if (language !== null && language.length > 40) {
    return fail('Language must be 40 characters or fewer.');
  }

  const aliases = parseListInput(form.aliases);
  if (aliases.length > 50 || aliases.some((item) => item.length > 80)) {
    return fail('Up to 50 aliases of 80 characters each.');
  }

  const tags = parseListInput(form.tags);
  if (tags.length > 50 || tags.some((item) => item.length > 80)) {
    return fail('Up to 50 tags of 80 characters each.');
  }

  const is_vip = form.is_vip === true;

  return {
    ok: true,
    patch: { name, email, language, aliases, tags, is_vip },
  };
}

export function validateBlockForm(input = {}) {
  const source = isPlainObject(input) ? input : {};
  const blocked = source.blocked;
  if (typeof blocked !== 'boolean') {
    return fail('Blocked must be true or false.');
  }
  if (!blocked) {
    return { ok: true, blocked: false, reason: null };
  }
  const trimmed = typeof source.reason === 'string' ? source.reason.trim() : '';
  if (trimmed.length === 0 || trimmed.length > 500) {
    return fail('A block reason is required.');
  }
  return { ok: true, blocked: true, reason: trimmed };
}

export function validateScoreLockForm(input = {}) {
  const source = isPlainObject(input) ? input : {};
  const action = source.action;
  if (action !== 'lock' && action !== 'unlock') {
    return fail('Choose lock or unlock.');
  }
  const trimmed = typeof source.reason === 'string' ? source.reason.trim() : '';
  if (trimmed.length === 0 || trimmed.length > 500) {
    return fail('A reason is required to change the score lock.');
  }
  return { ok: true, action, reason: trimmed };
}

export function validateNoteForm(body) {
  if (typeof body !== 'string') return fail('A note is required.');
  const trimmed = body.trim();
  if (trimmed.length === 0) return fail('A note is required.');
  if (trimmed.length > 2000) return fail('Note must be 2000 characters or fewer.');
  return { ok: true, body: trimmed };
}

export function validateEraseForm(input = {}) {
  const source = isPlainObject(input) ? input : {};
  if (source.confirm !== true) {
    return fail('Confirm the erasure request.');
  }
  const trimmed = typeof source.reason === 'string' ? source.reason.trim() : '';
  if (trimmed.length === 0 || trimmed.length > 500) {
    return fail('An erasure reason is required.');
  }
  return { ok: true, reason: trimmed };
}

export function latestScoreLockReason(auditRows) {
  const rows = Array.isArray(auditRows) ? auditRows : [];
  const dated = [];
  for (const row of rows) {
    if (!isPlainObject(row)) continue;
    const date = toDate(row.created_at);
    if (!date) continue;
    dated.push({ row, time: date.getTime() });
  }
  dated.sort((a, b) => b.time - a.time);
  for (const entry of dated) {
    const row = entry.row;
    if (row.action !== 'score_override') continue;
    const after = isPlainObject(row.after) ? row.after : {};
    if (String(after.action || '').toLowerCase() !== 'lock') return null;
    return {
      action: 'lock',
      reason: typeof after.reason === 'string' ? after.reason : '',
      at: row.created_at,
    };
  }
  return null;
}
