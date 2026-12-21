// Zero-dependency tests for the Phase 7 followups-rules module
// (FOLLOW-01, FOLLOW-02, FOLLOW-04..FOLLOW-09, UI-06, T-7-06, T-7-08).
// Run with: node --test tests/phase7-followups-rules.test.mjs
//
// Synthetic values only; no network, database, credentials or env-file reads.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FOLLOWUP_ACTIONS,
  FOLLOWUP_CALL_ACTIONS,
  FOLLOWUP_CALL_OUTCOMES,
  FOLLOWUP_CREATE_KEYS,
  FOLLOWUP_KINDS,
  FOLLOWUP_OPEN_STATUSES,
  FOLLOWUP_RESULT_KEYS,
  FOLLOWUP_STATUSES,
  TRANSFER_SETTINGS_KEYS,
  UUID_RE,
  mapFollowupFailure,
  validateFollowupCreateInput,
  validateFollowupId,
  validateFollowupUpdateInput,
  validateFollowupsCallInput,
  validateIsoTimestamp,
  validateResultRetryDue,
  validateTransferSettingsPatch,
  validateTransferSyncInput,
} from '../supabase/functions/_shared/followups-rules.ts';
import { OUTPUT_VARIABLE_ENUMS } from '../supabase/functions/_shared/agent-variables.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const FOLLOWUP_ID = '00000000-0000-4000-8000-000000000701';
const CONTACT_ID = '00000000-0000-4000-8000-000000000702';
const TICKET_ID = '00000000-0000-4000-8000-000000000703';
const ASSIGNEE_ID = '00000000-0000-4000-8000-000000000704';
const CALL_ID = '00000000-0000-4000-8000-000000000705';
const PHONE = '+919000000012';
const ISO_IN = '2026-12-21T10:00:00+05:30';
const ISO_UTC = '2026-12-21T04:30:00.000Z';

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  if (value instanceof RegExp) return value;
  Object.freeze(value);
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return value;
}

function expectInvalid(result, label = '') {
  assert.equal(result.ok, false, label || JSON.stringify(result));
  assert.equal(result.error, 'invalid_payload', label);
}

function expectActionError(result, label = '') {
  assert.equal(result.ok, false, label || JSON.stringify(result));
  assert.equal(result.error, 'invalid_action', label);
}

function expectValid(result, label = '') {
  assert.equal(result.ok, true, label || JSON.stringify(result));
  return result.value;
}

function validCreate(overrides = {}) {
  return {
    kind: 'callback',
    contact_id: CONTACT_ID,
    ...overrides,
  };
}

test('1. exports exact Phase 7 constants and reuses the Phase 2 call_outcome allowlist', () => {
  assert.deepEqual(FOLLOWUP_KINDS, ['callback', 'message', 'missed_call', 'manual']);
  assert.deepEqual(FOLLOWUP_STATUSES, [
    'scheduled',
    'dialing',
    'done',
    'missed',
    'needs_review',
    'superseded',
    'cancelled',
  ]);
  assert.deepEqual(FOLLOWUP_OPEN_STATUSES, ['scheduled', 'dialing', 'needs_review', 'missed']);
  assert.deepEqual(FOLLOWUP_ACTIONS, ['snooze', 'set_time', 'reassign', 'close']);
  assert.deepEqual(FOLLOWUP_CALL_ACTIONS, ['call_now', 'record_result']);
  assert.deepEqual(TRANSFER_SETTINGS_KEYS, [
    'transfer_enabled',
    'transfer_number',
    'transfer_start',
    'transfer_end',
    'transfer_days',
    'large_order_rule_confirmed',
  ]);
  assert.deepEqual(FOLLOWUP_CREATE_KEYS, [
    'kind',
    'contact_id',
    'ticket_id',
    'phone_e164',
    'requested_text',
    'due_at',
    'assigned_to',
    'note',
  ]);
  assert.deepEqual(FOLLOWUP_RESULT_KEYS, [
    'followup_id',
    'action',
    'connected',
    'call_id',
    'outcome',
    'note',
    'retry_due_at',
  ]);

  // Import parity: the outcome allowlist is the Phase 2 contract, not a copy.
  assert.equal(FOLLOWUP_CALL_OUTCOMES, OUTPUT_VARIABLE_ENUMS.call_outcome);
  assert.deepEqual(FOLLOWUP_CALL_OUTCOMES, [
    'info_given',
    'ticket_created',
    'callback_requested',
    'visit_planned',
    'transferred',
    'message_taken',
    'abandoned',
    'spam',
    'other',
  ]);

  assert.ok(UUID_RE instanceof RegExp);
  assert.equal(UUID_RE.test(FOLLOWUP_ID), true);
  assert.equal(UUID_RE.test('not-a-uuid'), false);
  assert.equal(typeof mapFollowupFailure, 'function');
});

test('2. validateIsoTimestamp accepts ISO date-times with offset, normalises UTC, rejects invalid shapes', () => {
  assert.deepEqual(validateIsoTimestamp(ISO_IN), { ok: true, iso: ISO_UTC });
  assert.deepEqual(validateIsoTimestamp('2026-12-21T10:00+05:30'), { ok: true, iso: ISO_UTC });
  assert.deepEqual(validateIsoTimestamp('2026-12-21T04:30:00Z'), { ok: true, iso: ISO_UTC });
  assert.deepEqual(validateIsoTimestamp(' 2026-12-21T04:30:00Z '), { ok: true, iso: ISO_UTC });
  assert.deepEqual(validateIsoTimestamp('2026-12-21T04:30:00.123456Z'), {
    ok: true,
    iso: '2026-12-21T04:30:00.123Z',
  });
  assert.deepEqual(validateIsoTimestamp('2026-12-31T23:59:59-05:30'), {
    ok: true,
    iso: '2027-01-01T05:29:59.000Z',
  });
  assert.deepEqual(validateIsoTimestamp('2024-02-29T00:00:00Z'), {
    ok: true,
    iso: '2024-02-29T00:00:00.000Z',
  });
  assert.deepEqual(validateIsoTimestamp('2026-01-01T00:00:00+00:00'), {
    ok: true,
    iso: '2026-01-01T00:00:00.000Z',
  });
  assert.equal(validateIsoTimestamp(ISO_IN).iso, ISO_UTC);

  const badValues = [
    null,
    undefined,
    '',
    '   ',
    123,
    0,
    true,
    {},
    [],
    '2026-12-21',
    '2026-12-21 04:30:00Z',
    '2026-12-21T04:30:00',
    '2026-12-21T04:30:00+0530',
    '2026-12-21T04:30:00+05',
    '2026-12-21T04:30:00z',
    '2026-13-01T04:30:00Z',
    '2026-00-01T04:30:00Z',
    '2026-02-29T04:30:00Z',
    '2026-12-32T04:30:00Z',
    '2026-12-21T24:00:00Z',
    '2026-12-21T04:60:00Z',
    '2026-12-21T04:30:60Z',
    '2026-12-21T04:30:00+24:00',
    '2026-12-21T04:30:00+05:60',
    '2026-12-21T04:30:00.1234567Z',
    '2026-12-21T04:30:00.',
    'not-a-date',
    `${'9'.repeat(50)}`,
  ];
  for (const bad of badValues) {
    const result = validateIsoTimestamp(bad);
    assert.equal(result.ok, false, String(bad));
    assert.equal(result.error, 'invalid_payload', String(bad));
  }
});

test('3. validateFollowupId accepts UUID strings only', () => {
  assert.deepEqual(validateFollowupId(FOLLOWUP_ID), { ok: true, value: FOLLOWUP_ID });
  assert.deepEqual(validateFollowupId(FOLLOWUP_ID.toUpperCase()), {
    ok: true,
    value: FOLLOWUP_ID.toUpperCase(),
  });
  for (const bad of [
    '',
    'not-a-uuid',
    '00000000-0000-4000-8000-00000000070',
    '00000000-0000-4000-8000-0000000007011',
    ` ${FOLLOWUP_ID}`,
    `${FOLLOWUP_ID} `,
    42,
    null,
    undefined,
    {},
    [],
  ]) {
    expectInvalid(validateFollowupId(bad), String(bad));
  }
});

test('4. validateFollowupCreateInput enforces exact keys, normalization, bounds and rejects prototype pollution', () => {
  const full = deepFreeze({
    kind: ' Callback ',
    contact_id: CONTACT_ID,
    ticket_id: TICKET_ID,
    phone_e164: ` ${PHONE} `,
    requested_text: '  Please call after 5  ',
    due_at: ISO_IN,
    assigned_to: ASSIGNEE_ID,
    note: '  synthetic note  ',
  });
  const snapshot = JSON.stringify(full);
  assert.deepEqual(expectValid(validateFollowupCreateInput(full)), {
    kind: 'callback',
    contact_id: CONTACT_ID,
    ticket_id: TICKET_ID,
    phone_e164: PHONE,
    requested_text: 'Please call after 5',
    due_at: ISO_UTC,
    assigned_to: ASSIGNEE_ID,
    note: 'synthetic note',
  });
  assert.equal(JSON.stringify(full), snapshot);

  // Minimal payload fills absent optionals with null.
  assert.deepEqual(expectValid(validateFollowupCreateInput(deepFreeze(validCreate({ kind: 'manual' })))), {
    kind: 'manual',
    contact_id: CONTACT_ID,
    ticket_id: null,
    phone_e164: null,
    requested_text: null,
    due_at: null,
    assigned_to: null,
    note: null,
  });

  // Explicit nulls and undefined optionals normalise to null.
  assert.deepEqual(
    expectValid(
      validateFollowupCreateInput({
        kind: 'message',
        contact_id: CONTACT_ID,
        ticket_id: null,
        phone_e164: null,
        requested_text: null,
        due_at: null,
        assigned_to: null,
        note: null,
      }),
    ),
    {
      kind: 'message',
      contact_id: CONTACT_ID,
      ticket_id: null,
      phone_e164: null,
      requested_text: null,
      due_at: null,
      assigned_to: null,
      note: null,
    },
  );

  for (const kind of FOLLOWUP_KINDS) {
    assert.equal(expectValid(validateFollowupCreateInput(validCreate({ kind }))).kind, kind);
  }
  for (const kind of ['', 'call', 'callbacks', 42, null, undefined]) {
    expectInvalid(validateFollowupCreateInput(validCreate({ kind })), `kind ${String(kind)}`);
  }
  expectInvalid(validateFollowupCreateInput({ contact_id: CONTACT_ID }));

  for (const contactId of ['', 'bad', 42, null, undefined, `${CONTACT_ID} `]) {
    expectInvalid(validateFollowupCreateInput({ kind: 'manual', contact_id: contactId }));
  }
  expectInvalid(validateFollowupCreateInput({ kind: 'manual' }));

  for (const bad of ['bad', 42, '', true]) {
    expectInvalid(validateFollowupCreateInput(validCreate({ ticket_id: bad })));
  }
  assert.equal(expectValid(validateFollowupCreateInput(validCreate({ ticket_id: null }))).ticket_id, null);

  // Phone boundaries.
  assert.equal(expectValid(validateFollowupCreateInput(validCreate({ phone_e164: '+9190000000' }))).phone_e164, '+9190000000');
  assert.equal(expectValid(validateFollowupCreateInput(validCreate({ phone_e164: PHONE }))).phone_e164, PHONE);
  assert.equal(
    expectValid(validateFollowupCreateInput(validCreate({ phone_e164: '+919000000012345' }))).phone_e164,
    '+919000000012345',
  );
  for (const badPhone of [
    '',
    '   ',
    '919000000012',
    '+091900000012',
    '+91 9000000012',
    '+91-9000000012',
    '+123456',
    '+9190000000123456',
    919000000012,
    true,
  ]) {
    expectInvalid(validateFollowupCreateInput(validCreate({ phone_e164: badPhone })), String(badPhone));
  }

  // requested_text bounds.
  assert.equal(
    expectValid(validateFollowupCreateInput(validCreate({ requested_text: 'x'.repeat(500) }))).requested_text,
    'x'.repeat(500),
  );
  expectInvalid(validateFollowupCreateInput(validCreate({ requested_text: 'x'.repeat(501) })));
  assert.equal(expectValid(validateFollowupCreateInput(validCreate({ requested_text: '   ' }))).requested_text, null);
  expectInvalid(validateFollowupCreateInput(validCreate({ requested_text: 42 })));

  // due_at.
  assert.equal(expectValid(validateFollowupCreateInput(validCreate({ due_at: ISO_IN }))).due_at, ISO_UTC);
  for (const badDue of ['', '   ', '2026-12-21', 42, true]) {
    expectInvalid(validateFollowupCreateInput(validCreate({ due_at: badDue })), String(badDue));
  }

  for (const bad of ['bad', 42, '', `${ASSIGNEE_ID} `]) {
    expectInvalid(validateFollowupCreateInput(validCreate({ assigned_to: bad })));
  }
  assert.equal(expectValid(validateFollowupCreateInput(validCreate({ assigned_to: null }))).assigned_to, null);

  // note bounds.
  assert.equal(
    expectValid(validateFollowupCreateInput(validCreate({ note: 'n'.repeat(1000) }))).note,
    'n'.repeat(1000),
  );
  expectInvalid(validateFollowupCreateInput(validCreate({ note: 'n'.repeat(1001) })));
  assert.equal(expectValid(validateFollowupCreateInput(validCreate({ note: '  ' }))).note, null);
  expectInvalid(validateFollowupCreateInput(validCreate({ note: 42 })));

  // Unknown keys, prototype-polluting keys, non-plain bodies.
  for (const key of ['mode', 'status', 'source_call_id', 'followup_id', 'created_at', 'extra']) {
    expectInvalid(validateFollowupCreateInput(validCreate({ [key]: 'x' })), key);
  }
  expectInvalid(
    validateFollowupCreateInput(
      JSON.parse(`{"kind":"manual","contact_id":"${CONTACT_ID}","__proto__":{"a":1}}`),
    ),
  );
  expectInvalid(
    validateFollowupCreateInput(
      JSON.parse(`{"kind":"manual","contact_id":"${CONTACT_ID}","constructor":"bad"}`),
    ),
  );
  expectInvalid(
    validateFollowupCreateInput(
      JSON.parse(`{"kind":"manual","contact_id":"${CONTACT_ID}","prototype":"bad"}`),
    ),
  );
  for (const bad of [null, undefined, [], 'x', 42, true, new Date()]) {
    expectInvalid(validateFollowupCreateInput(bad), String(bad));
  }
});

test('5. validateFollowupUpdateInput enforces per-action patch allowlists and normalization', () => {
  // snooze: exact {minutes} integer 1..1440.
  assert.deepEqual(
    expectValid(
      validateFollowupUpdateInput(
        deepFreeze({
          followup_id: FOLLOWUP_ID,
          action: ' Snooze ',
          patch: { minutes: 15 },
        }),
      ),
    ),
    { followup_id: FOLLOWUP_ID, action: 'snooze', patch: { minutes: 15 } },
  );
  for (const minutes of [1, 1440, 30, 60]) {
    assert.equal(
      expectValid(
        validateFollowupUpdateInput({ followup_id: FOLLOWUP_ID, action: 'snooze', patch: { minutes } }),
      ).patch.minutes,
      minutes,
    );
  }
  for (const minutes of [0, 1441, -1, 1.5, '15', null, undefined, true, NaN, Infinity]) {
    expectInvalid(
      validateFollowupUpdateInput({ followup_id: FOLLOWUP_ID, action: 'snooze', patch: { minutes } }),
      String(minutes),
    );
  }
  expectInvalid(validateFollowupUpdateInput({ followup_id: FOLLOWUP_ID, action: 'snooze', patch: {} }));
  expectInvalid(
    validateFollowupUpdateInput({
      followup_id: FOLLOWUP_ID,
      action: 'snooze',
      patch: { minutes: 15, extra: 1 },
    }),
  );

  // set_time: exact {due_at} valid ISO string, null rejected.
  assert.deepEqual(
    expectValid(
      validateFollowupUpdateInput({
        followup_id: FOLLOWUP_ID,
        action: 'set_time',
        patch: { due_at: ISO_IN },
      }),
    ),
    { followup_id: FOLLOWUP_ID, action: 'set_time', patch: { due_at: ISO_UTC } },
  );
  for (const due of [null, undefined, '', '   ', '2026-12-21', 42, true, 'not-a-date']) {
    expectInvalid(
      validateFollowupUpdateInput({
        followup_id: FOLLOWUP_ID,
        action: 'set_time',
        patch: { due_at: due },
      }),
      String(due),
    );
  }
  expectInvalid(validateFollowupUpdateInput({ followup_id: FOLLOWUP_ID, action: 'set_time', patch: {} }));
  expectInvalid(
    validateFollowupUpdateInput({
      followup_id: FOLLOWUP_ID,
      action: 'set_time',
      patch: { due_at: ISO_IN, minutes: 5 },
    }),
  );

  // reassign: exact {assigned_to} uuid or null.
  assert.deepEqual(
    expectValid(
      validateFollowupUpdateInput({
        followup_id: FOLLOWUP_ID,
        action: 'reassign',
        patch: { assigned_to: ASSIGNEE_ID },
      }),
    ),
    { followup_id: FOLLOWUP_ID, action: 'reassign', patch: { assigned_to: ASSIGNEE_ID } },
  );
  assert.deepEqual(
    expectValid(
      validateFollowupUpdateInput({
        followup_id: FOLLOWUP_ID,
        action: 'reassign',
        patch: { assigned_to: null },
      }),
    ),
    { followup_id: FOLLOWUP_ID, action: 'reassign', patch: { assigned_to: null } },
  );
  for (const bad of ['', 'bad', 42, undefined, true]) {
    expectInvalid(
      validateFollowupUpdateInput({
        followup_id: FOLLOWUP_ID,
        action: 'reassign',
        patch: { assigned_to: bad },
      }),
      String(bad),
    );
  }
  expectInvalid(validateFollowupUpdateInput({ followup_id: FOLLOWUP_ID, action: 'reassign', patch: {} }));
  expectInvalid(
    validateFollowupUpdateInput({
      followup_id: FOLLOWUP_ID,
      action: 'reassign',
      patch: { assigned_to: ASSIGNEE_ID, note: 'x' },
    }),
  );

  // close: optional note only; empty patch allowed; always normalises {note}.
  assert.deepEqual(
    expectValid(
      validateFollowupUpdateInput(
        deepFreeze({ followup_id: FOLLOWUP_ID, action: 'close', patch: {} }),
      ),
    ),
    { followup_id: FOLLOWUP_ID, action: 'close', patch: { note: null } },
  );
  assert.deepEqual(
    expectValid(
      validateFollowupUpdateInput({
        followup_id: FOLLOWUP_ID,
        action: 'close',
        patch: { note: '  closed by staff  ' },
      }),
    ),
    { followup_id: FOLLOWUP_ID, action: 'close', patch: { note: 'closed by staff' } },
  );
  assert.deepEqual(
    expectValid(
      validateFollowupUpdateInput({
        followup_id: FOLLOWUP_ID,
        action: 'close',
        patch: { note: null },
      }),
    ),
    { followup_id: FOLLOWUP_ID, action: 'close', patch: { note: null } },
  );
  assert.deepEqual(
    expectValid(
      validateFollowupUpdateInput({
        followup_id: FOLLOWUP_ID,
        action: 'close',
        patch: { note: '   ' },
      }),
    ),
    { followup_id: FOLLOWUP_ID, action: 'close', patch: { note: null } },
  );
  assert.equal(
    expectValid(
      validateFollowupUpdateInput({
        followup_id: FOLLOWUP_ID,
        action: 'close',
        patch: { note: 'n'.repeat(500) },
      }),
    ).patch.note.length,
    500,
  );
  for (const bad of ['n'.repeat(501), 42, true, []]) {
    expectInvalid(
      validateFollowupUpdateInput({
        followup_id: FOLLOWUP_ID,
        action: 'close',
        patch: { note: bad },
      }),
      String(bad),
    );
  }
  expectInvalid(
    validateFollowupUpdateInput({
      followup_id: FOLLOWUP_ID,
      action: 'close',
      patch: { note: 'x', extra: 1 },
    }),
  );

  // Action/top-level validation.
  for (const action of ['delete', 'call_now', 'complete', '', '  ']) {
    expectActionError(
      validateFollowupUpdateInput({ followup_id: FOLLOWUP_ID, action, patch: {} }),
      action,
    );
  }
  expectInvalid(validateFollowupUpdateInput({ followup_id: FOLLOWUP_ID, action: 42, patch: {} }));
  expectInvalid(validateFollowupUpdateInput({ followup_id: FOLLOWUP_ID, patch: {} }));
  expectInvalid(validateFollowupUpdateInput({ action: 'close', patch: {} }));
  for (const badId of ['bad', '', 42, null, undefined, `${FOLLOWUP_ID} `]) {
    expectInvalid(validateFollowupUpdateInput({ followup_id: badId, action: 'close', patch: {} }));
  }

  // Patch shape: plain object required, unknown/prototype keys rejected.
  for (const action of ['snooze', 'set_time', 'reassign', 'close']) {
    for (const badPatch of [null, undefined, [], 'x', 42]) {
      expectInvalid(
        validateFollowupUpdateInput({
          followup_id: FOLLOWUP_ID,
          action,
          patch: badPatch,
        }),
        `${action} patch ${String(badPatch)}`,
      );
    }
  }
  expectInvalid(
    validateFollowupUpdateInput(
      JSON.parse(`{"followup_id":"${FOLLOWUP_ID}","action":"close","patch":{"__proto__":{"a":1}}}`),
    ),
  );
  expectInvalid(
    validateFollowupUpdateInput(
      JSON.parse(`{"followup_id":"${FOLLOWUP_ID}","action":"close","patch":{"constructor":"x"}}`),
    ),
  );
  for (const key of ['extra', 'actor', 'role']) {
    expectInvalid(
      validateFollowupUpdateInput({
        followup_id: FOLLOWUP_ID,
        action: 'close',
        patch: {},
        [key]: 'x',
      }),
      key,
    );
  }
  expectInvalid(validateFollowupUpdateInput(null));
  expectInvalid(validateFollowupUpdateInput([]));
  expectInvalid(validateFollowupUpdateInput('x'));

  // Deep-frozen update payload is untouched.
  const frozen = deepFreeze({
    followup_id: FOLLOWUP_ID,
    action: 'set_time',
    patch: { due_at: ISO_IN },
  });
  const snapshot = JSON.stringify(frozen);
  expectValid(validateFollowupUpdateInput(frozen));
  assert.equal(JSON.stringify(frozen), snapshot);
});

test('6. validateFollowupsCallInput enforces call_now exact keys and record_result contract', () => {
  // call_now allows ONLY followup_id + action.
  assert.deepEqual(
    expectValid(
      validateFollowupsCallInput(
        deepFreeze({ followup_id: FOLLOWUP_ID, action: 'call_now' }),
      ),
    ),
    { followup_id: FOLLOWUP_ID, action: 'call_now' },
  );
  assert.deepEqual(
    expectValid(
      validateFollowupsCallInput({ followup_id: FOLLOWUP_ID, action: ' CALL_NOW ' }),
    ),
    { followup_id: FOLLOWUP_ID, action: 'call_now' },
  );
  for (const extra of [
    'connected',
    'call_id',
    'outcome',
    'note',
    'retry_due_at',
    'patch',
    'phone',
  ]) {
    expectInvalid(
      validateFollowupsCallInput({
        followup_id: FOLLOWUP_ID,
        action: 'call_now',
        [extra]: 'x',
      }),
      extra,
    );
  }

  // record_result connected true minimal.
  assert.deepEqual(
    expectValid(
      validateFollowupsCallInput({
        followup_id: FOLLOWUP_ID,
        action: 'record_result',
        connected: true,
      }),
    ),
    {
      followup_id: FOLLOWUP_ID,
      action: 'record_result',
      connected: true,
      call_id: null,
      outcome: null,
      note: null,
      retry_due_at: null,
    },
  );

  // record_result connected true full, trimmed/normalised and frozen.
  const frozenFull = deepFreeze({
    followup_id: FOLLOWUP_ID,
    action: 'record_result',
    connected: true,
    call_id: CALL_ID,
    outcome: ' Ticket_Created ',
    note: '  call connected  ',
    retry_due_at: ISO_IN,
  });
  const snapshot = JSON.stringify(frozenFull);
  assert.deepEqual(expectValid(validateFollowupsCallInput(frozenFull)), {
    followup_id: FOLLOWUP_ID,
    action: 'record_result',
    connected: true,
    call_id: CALL_ID,
    outcome: 'ticket_created',
    note: 'call connected',
    retry_due_at: ISO_UTC,
  });
  assert.equal(JSON.stringify(frozenFull), snapshot);

  // Every Phase 2 call_outcome value is accepted when connected true.
  for (const outcome of OUTPUT_VARIABLE_ENUMS.call_outcome) {
    assert.equal(
      expectValid(
        validateFollowupsCallInput({
          followup_id: FOLLOWUP_ID,
          action: 'record_result',
          connected: true,
          outcome,
        }),
      ).outcome,
      outcome,
    );
  }

  // Non-null outcome with connected false is always rejected.
  for (const outcome of [...OUTPUT_VARIABLE_ENUMS.call_outcome, 'unknown_outcome']) {
    expectInvalid(
      validateFollowupsCallInput({
        followup_id: FOLLOWUP_ID,
        action: 'record_result',
        connected: false,
        outcome,
      }),
      `connected false outcome ${outcome}`,
    );
  }
  // connected false with null outcome is valid, including other optionals.
  assert.deepEqual(
    expectValid(
      validateFollowupsCallInput(
        deepFreeze({
          followup_id: FOLLOWUP_ID,
          action: 'record_result',
          connected: false,
          outcome: null,
          call_id: CALL_ID,
          note: '  no answer  ',
          retry_due_at: ISO_IN,
        }),
      ),
    ),
    {
      followup_id: FOLLOWUP_ID,
      action: 'record_result',
      connected: false,
      call_id: CALL_ID,
      outcome: null,
      note: 'no answer',
      retry_due_at: ISO_UTC,
    },
  );
  assert.deepEqual(
    expectValid(
      validateFollowupsCallInput({
        followup_id: FOLLOWUP_ID,
        action: 'record_result',
        connected: false,
      }),
    ),
    {
      followup_id: FOLLOWUP_ID,
      action: 'record_result',
      connected: false,
      call_id: null,
      outcome: null,
      note: null,
      retry_due_at: null,
    },
  );

  // connected must be a boolean.
  for (const connected of [undefined, null, 'true', 'false', 1, 0, {}]) {
    expectInvalid(
      validateFollowupsCallInput({
        followup_id: FOLLOWUP_ID,
        action: 'record_result',
        connected,
      }),
      String(connected),
    );
  }
  expectInvalid(
    validateFollowupsCallInput({
      followup_id: FOLLOWUP_ID,
      action: 'record_result',
    }),
  );

  // outcome validation.
  for (const outcome of ['', '   ', 'unknown_outcome', 'info_given extra', 42, true, {}]) {
    expectInvalid(
      validateFollowupsCallInput({
        followup_id: FOLLOWUP_ID,
        action: 'record_result',
        connected: true,
        outcome,
      }),
      String(outcome),
    );
  }

  // call_id / note / retry_due_at optional boundaries.
  for (const callId of ['', 'bad', 42, true, `${CALL_ID} `]) {
    expectInvalid(
      validateFollowupsCallInput({
        followup_id: FOLLOWUP_ID,
        action: 'record_result',
        connected: true,
        call_id: callId,
      }),
      String(callId),
    );
  }
  assert.equal(
    expectValid(
      validateFollowupsCallInput({
        followup_id: FOLLOWUP_ID,
        action: 'record_result',
        connected: true,
        call_id: null,
      }),
    ).call_id,
    null,
  );
  assert.equal(
    expectValid(
      validateFollowupsCallInput({
        followup_id: FOLLOWUP_ID,
        action: 'record_result',
        connected: true,
        note: 'n'.repeat(500),
      }),
    ).note.length,
    500,
  );
  expectInvalid(
    validateFollowupsCallInput({
      followup_id: FOLLOWUP_ID,
      action: 'record_result',
      connected: true,
      note: 'n'.repeat(501),
    }),
  );
  expectInvalid(
    validateFollowupsCallInput({
      followup_id: FOLLOWUP_ID,
      action: 'record_result',
      connected: true,
      note: 42,
    }),
  );
  assert.equal(
    expectValid(
      validateFollowupsCallInput({
        followup_id: FOLLOWUP_ID,
        action: 'record_result',
        connected: true,
        note: '   ',
      }),
    ).note,
    null,
  );
  for (const retry of ['', '   ', '2026-12-21', 42, true, 'not-a-date']) {
    expectInvalid(
      validateFollowupsCallInput({
        followup_id: FOLLOWUP_ID,
        action: 'record_result',
        connected: true,
        retry_due_at: retry,
      }),
      String(retry),
    );
  }
  assert.equal(
    expectValid(
      validateFollowupsCallInput({
        followup_id: FOLLOWUP_ID,
        action: 'record_result',
        connected: false,
        retry_due_at: null,
      }),
    ).retry_due_at,
    null,
  );

  // ids, actions, unknown keys and non-plain bodies.
  for (const badId of ['bad', '', 42, null, undefined, `${FOLLOWUP_ID} `]) {
    expectInvalid(validateFollowupsCallInput({ followup_id: badId, action: 'call_now' }));
  }
  expectInvalid(validateFollowupsCallInput({ action: 'call_now' }));
  for (const action of ['dial', 'complete', 'recordresult', '']) {
    expectActionError(
      validateFollowupsCallInput({ followup_id: FOLLOWUP_ID, action }),
      action,
    );
  }
  expectInvalid(validateFollowupsCallInput({ followup_id: FOLLOWUP_ID, action: 42 }));
  expectInvalid(validateFollowupsCallInput({ followup_id: FOLLOWUP_ID }));
  for (const extra of ['extra', 'patch', 'phone', 'actor']) {
    expectInvalid(
      validateFollowupsCallInput({
        followup_id: FOLLOWUP_ID,
        action: 'record_result',
        connected: true,
        [extra]: 'x',
      }),
      extra,
    );
  }
  expectInvalid(
    validateFollowupsCallInput(
      JSON.parse(
        `{"followup_id":"${FOLLOWUP_ID}","action":"call_now","__proto__":{"a":1}}`,
      ),
    ),
  );
  expectInvalid(
    validateFollowupsCallInput(
      JSON.parse(
        `{"followup_id":"${FOLLOWUP_ID}","action":"call_now","constructor":"x"}`,
      ),
    ),
  );
  for (const bad of [null, undefined, [], 'x', 42, true]) {
    expectInvalid(validateFollowupsCallInput(bad), String(bad));
  }
});

test('7. validateTransferSettingsPatch enforces non-empty allowlist patches, strict types and bounds', () => {
  const full = deepFreeze({
    transfer_enabled: true,
    transfer_number: ` ${PHONE} `,
    transfer_start: ' 09:00 ',
    transfer_end: '18:30:45',
    transfer_days: [0, 6, 3],
    large_order_rule_confirmed: true,
  });
  const snapshot = JSON.stringify(full);
  const normalised = expectValid(validateTransferSettingsPatch(full));
  assert.deepEqual(normalised, {
    transfer_enabled: true,
    transfer_number: PHONE,
    transfer_start: '09:00',
    transfer_end: '18:30:45',
    transfer_days: [0, 6, 3],
    large_order_rule_confirmed: true,
  });
  assert.notEqual(normalised.transfer_days, full.transfer_days);
  assert.equal(JSON.stringify(full), snapshot);

  // Each key individually, booleans strict.
  for (const flag of [true, false]) {
    assert.deepEqual(expectValid(validateTransferSettingsPatch({ transfer_enabled: flag })), {
      transfer_enabled: flag,
    });
    assert.deepEqual(
      expectValid(validateTransferSettingsPatch({ large_order_rule_confirmed: flag })),
      { large_order_rule_confirmed: flag },
    );
  }
  for (const key of ['transfer_enabled', 'large_order_rule_confirmed']) {
    for (const bad of [1, 0, 'true', null, undefined, {}]) {
      expectInvalid(validateTransferSettingsPatch({ [key]: bad }), `${key}=${String(bad)}`);
    }
  }

  // Empty patch, unknown keys, prototype keys, non-plain bodies.
  expectInvalid(validateTransferSettingsPatch({}));
  for (const key of [
    'callback_auto_enabled',
    'transfer_gate',
    'start_hook_mode',
    'extra',
    'daily',
  ]) {
    expectInvalid(validateTransferSettingsPatch({ [key]: true }), key);
  }
  expectInvalid(validateTransferSettingsPatch(JSON.parse('{"__proto__":{"a":1}}')));
  expectInvalid(validateTransferSettingsPatch(JSON.parse('{"constructor":"bad"}')));
  expectInvalid(validateTransferSettingsPatch(JSON.parse('{"prototype":"bad"}')));
  for (const bad of [null, undefined, [], 'x', 42, true]) {
    expectInvalid(validateTransferSettingsPatch(bad), String(bad));
  }

  // transfer_number E.164 or null.
  assert.equal(expectValid(validateTransferSettingsPatch({ transfer_number: PHONE })).transfer_number, PHONE);
  assert.equal(expectValid(validateTransferSettingsPatch({ transfer_number: null })).transfer_number, null);
  assert.equal(
    expectValid(validateTransferSettingsPatch({ transfer_number: '+9190000000' })).transfer_number,
    '+9190000000',
  );
  assert.equal(
    expectValid(validateTransferSettingsPatch({ transfer_number: '+919000000012345' })).transfer_number,
    '+919000000012345',
  );
  for (const bad of [
    '',
    '   ',
    '919000000012',
    '+091900000012',
    '+91 9000000012',
    '+91-9000000012',
    '+123456',
    '+9190000000123456',
    919000000012,
    true,
  ]) {
    expectInvalid(validateTransferSettingsPatch({ transfer_number: bad }), String(bad));
  }

  // transfer_start/transfer_end HH:MM(:SS) or null.
  for (const time of ['00:00', '09:00', '23:59', '00:00:00', '23:59:59', '09:30:45']) {
    assert.equal(expectValid(validateTransferSettingsPatch({ transfer_start: time })).transfer_start, time);
    assert.equal(expectValid(validateTransferSettingsPatch({ transfer_end: time })).transfer_end, time);
  }
  for (const key of ['transfer_start', 'transfer_end']) {
    assert.deepEqual(expectValid(validateTransferSettingsPatch({ [key]: null })), { [key]: null });
    for (const bad of ['', '9:00', '24:00', '23:60', '09:00:60', '09:00:5', '0900', '09:00:00:00', 900, true]) {
      expectInvalid(validateTransferSettingsPatch({ [key]: bad }), `${key}=${String(bad)}`);
    }
  }

  // transfer_days: null / empty -> null; unique ints 0..6; duplicates rejected.
  assert.equal(expectValid(validateTransferSettingsPatch({ transfer_days: null })).transfer_days, null);
  assert.equal(expectValid(validateTransferSettingsPatch({ transfer_days: [] })).transfer_days, null);
  assert.deepEqual(expectValid(validateTransferSettingsPatch({ transfer_days: [6, 1, 3] })).transfer_days, [6, 1, 3]);
  assert.deepEqual(
    expectValid(validateTransferSettingsPatch({ transfer_days: [0, 1, 2, 3, 4, 5, 6] })).transfer_days,
    [0, 1, 2, 3, 4, 5, 6],
  );
  for (const bad of [
    [0, 0],
    [1, 1],
    [7],
    [-1],
    [1.5],
    ['1'],
    [null],
    [true],
    '1,2',
    {},
    123,
  ]) {
    expectInvalid(validateTransferSettingsPatch({ transfer_days: bad }), JSON.stringify(bad));
  }

  // All-null patch is still a non-empty patch and valid.
  assert.deepEqual(
    expectValid(
      validateTransferSettingsPatch({
        transfer_number: null,
        transfer_start: null,
        transfer_end: null,
        transfer_days: null,
      }),
    ),
    { transfer_number: null, transfer_start: null, transfer_end: null, transfer_days: null },
  );

  // Enable-completeness is NOT enforced by this validator (SQL/UI enforce it).
  assert.deepEqual(expectValid(validateTransferSettingsPatch({ transfer_enabled: true })), {
    transfer_enabled: true,
  });
  assert.deepEqual(
    expectValid(validateTransferSettingsPatch({ transfer_enabled: true, transfer_number: null })),
    { transfer_enabled: true, transfer_number: null },
  );
});

test('8. validateTransferSyncInput allows only optional integer days 1..7 (default 1)', () => {
  assert.deepEqual(expectValid(validateTransferSyncInput({})), { days: 1 });
  assert.deepEqual(expectValid(validateTransferSyncInput(deepFreeze({ days: 1 }))), { days: 1 });
  assert.deepEqual(expectValid(validateTransferSyncInput({ days: 7 })), { days: 7 });
  for (let days = 1; days <= 7; days += 1) {
    assert.deepEqual(expectValid(validateTransferSyncInput({ days })), { days });
  }
  for (const bad of [0, 8, -1, 1.5, '3', null, undefined, true, NaN, []]) {
    expectInvalid(validateTransferSyncInput({ days: bad }), String(bad));
  }
  for (const key of ['extra', 'transfer_enabled', 'days2', 'patch']) {
    expectInvalid(validateTransferSyncInput({ [key]: 1 }), key);
  }
  expectInvalid(validateTransferSyncInput(JSON.parse('{"__proto__":{"a":1}}')));
  expectInvalid(validateTransferSyncInput(JSON.parse('{"constructor":"x"}')));
  for (const bad of [null, undefined, [], 'x', 42, true]) {
    expectInvalid(validateTransferSyncInput(bad), String(bad));
  }
});

test('9. validateResultRetryDue reuses validateIsoTimestamp', () => {
  assert.deepEqual(validateResultRetryDue(ISO_IN), { ok: true, iso: ISO_UTC });
  assert.deepEqual(validateResultRetryDue(ISO_IN), validateIsoTimestamp(ISO_IN));
  for (const bad of [null, undefined, '', '   ', '2026-12-21', 42, {}, 'not-a-date']) {
    expectInvalid(validateResultRetryDue(bad), String(bad));
    assert.deepEqual(validateResultRetryDue(bad), validateIsoTimestamp(bad));
  }
});

test('10. mapFollowupFailure maps every known code to a fixed safe response and hides unknown text', async () => {
  const expected = [
    ['forbidden_actor', 403, 'forbidden'],
    ['followup_not_found', 404, 'followup_not_found'],
    ['contact_not_found', 404, 'contact_not_found'],
    ['ticket_not_found', 404, 'ticket_not_found'],
    ['call_not_found', 404, 'call_not_found'],
    ['assignee_not_found', 404, 'assignee_not_found'],
    ['invalid_followup_state', 409, 'invalid_followup_state'],
    ['followup_dialing', 409, 'followup_dialing'],
    ['contact_not_callable', 409, 'contact_not_callable'],
    ['contact_do_not_call', 409, 'contact_do_not_call'],
    ['provider_not_configured', 409, 'provider_not_configured'],
    ['invalid_payload', 400, 'invalid_payload'],
    ['invalid_action', 400, 'invalid_action'],
    ['invalid_request', 400, 'invalid_request'],
    ['phone_required', 400, 'phone_required'],
    ['call_not_transferred', 400, 'call_not_transferred'],
  ];

  for (const [code, status, bodyError] of expected) {
    for (const input of [code, ` ${code} `, new Error(code)]) {
      const res = mapFollowupFailure(input);
      assert.equal(res.status, status, code);
      assert.equal(res.headers.get('content-type'), 'application/json');
      assert.equal(res.headers.get('access-control-allow-origin'), '*');
      assert.deepEqual(await res.json(), { ok: false, error: bodyError }, code);
    }
  }

  const unknownInputs = [
    'unknown_code',
    'invalid_payload extra detail',
    'forbidden_actor extra detail',
    'forbidden_actor +919000000012 raw-db-secret-value',
    'INVALID_PAYLOAD',
    'provider_error',
    '',
    '   ',
    null,
    undefined,
    42,
    {},
    [],
    Object.create(null),
    new Error('boom +919000000012 raw-db-secret-value'),
    new Error('invalid_payload extra'),
    new Error('forbidden_actor extra'),
    new Error('raw-db-secret-value'),
  ];
  for (let index = 0; index < unknownInputs.length; index += 1) {
    const input = unknownInputs[index];
    const res = mapFollowupFailure(input);
    assert.equal(res.status, 500, `unknown input ${index}`);
    assert.equal(res.headers.get('content-type'), 'application/json');
    const text = await res.text();
    assert.deepEqual(JSON.parse(text), { ok: false, error: 'internal_error' });
    assert.ok(!text.includes('boom'));
    assert.ok(!text.includes('raw-db-secret-value'));
    assert.ok(!text.includes('extra'));
    assert.ok(!text.includes(PHONE));
    assert.ok(!text.includes('forbidden_actor'));
    assert.ok(!text.includes('invalid_payload'));
  }

  // Throwing getters and odd values are throw-safe and become internal_error.
  const throwing = {};
  Object.defineProperty(throwing, 'message', {
    get() {
      throw new Error('boom +919000000012 raw-db-secret-value');
    },
  });
  const throwingRes = mapFollowupFailure(throwing);
  assert.equal(throwingRes.status, 500);
  assert.deepEqual(await throwingRes.json(), { ok: false, error: 'internal_error' });

  const symbolInput = mapFollowupFailure(Symbol('x'));
  assert.equal(symbolInput.status, 500);
  assert.deepEqual(await symbolInput.json(), { ok: false, error: 'internal_error' });
});

test('11. every validator leaves deep-frozen inputs untouched', () => {
  const cases = [
    [
      validateFollowupCreateInput,
      deepFreeze({
        kind: 'callback',
        contact_id: CONTACT_ID,
        ticket_id: TICKET_ID,
        phone_e164: PHONE,
        requested_text: '  call back  ',
        due_at: ISO_IN,
        assigned_to: ASSIGNEE_ID,
        note: '  note  ',
      }),
    ],
    [
      validateFollowupUpdateInput,
      deepFreeze({
        followup_id: FOLLOWUP_ID,
        action: 'set_time',
        patch: { due_at: ISO_IN },
      }),
    ],
    [
      validateFollowupUpdateInput,
      deepFreeze({ followup_id: FOLLOWUP_ID, action: 'close', patch: { note: '  done  ' } }),
    ],
    [
      validateFollowupsCallInput,
      deepFreeze({
        followup_id: FOLLOWUP_ID,
        action: 'record_result',
        connected: true,
        call_id: CALL_ID,
        outcome: ' info_given ',
        note: '  synthetic  ',
        retry_due_at: ISO_IN,
      }),
    ],
    [
      validateTransferSettingsPatch,
      deepFreeze({
        transfer_enabled: false,
        transfer_number: PHONE,
        transfer_start: '09:00',
        transfer_end: '18:00',
        transfer_days: [1, 2, 3],
        large_order_rule_confirmed: false,
      }),
    ],
    [validateTransferSyncInput, deepFreeze({ days: 3 })],
  ];
  for (const [validator, input] of cases) {
    const snapshot = JSON.stringify(input);
    const result = validator(input);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(JSON.stringify(input), snapshot);
  }
});

test('12. followups-rules.ts and callback-scheduler.ts are pure, reuse Phase 2/5 contracts and never log', () => {
  const rulesSource = read('supabase/functions/_shared/followups-rules.ts');
  const schedulerSource = read('supabase/functions/_shared/callback-scheduler.ts');
  const callbackTimeSource = read('supabase/functions/_shared/callback-time.ts');

  assert.match(
    rulesSource,
    /import\s*\{\s*jsonResponse\s*\}\s*from\s*'\.\/dashboard-auth\.ts'/,
    'must import jsonResponse from ./dashboard-auth.ts',
  );
  assert.match(
    rulesSource,
    /import\s*\{\s*OUTPUT_VARIABLE_ENUMS\s*\}\s*from\s*'\.\/agent-variables\.ts'/,
    'must import OUTPUT_VARIABLE_ENUMS from ./agent-variables.ts',
  );
  assert.ok(
    rulesSource.includes('OUTPUT_VARIABLE_ENUMS.call_outcome'),
    'must reuse OUTPUT_VARIABLE_ENUMS.call_outcome',
  );
  assert.ok(
    !rulesSource.includes("'info_given'"),
    'must not re-declare call_outcome allowlist literals',
  );
  assert.ok(
    !/call_outcome\s*:\s*\[/.test(rulesSource),
    'must not re-declare call_outcome array',
  );

  for (const needle of [
    'export const FOLLOWUP_KINDS',
    'export const FOLLOWUP_STATUSES',
    'export const FOLLOWUP_OPEN_STATUSES',
    "export const FOLLOWUP_ACTIONS",
    'export const FOLLOWUP_CALL_ACTIONS',
    'export const TRANSFER_SETTINGS_KEYS',
    'export const FOLLOWUP_CREATE_KEYS',
    'export const FOLLOWUP_RESULT_KEYS',
    'export const FOLLOWUP_CALL_OUTCOMES',
    'export const UUID_RE',
    'export function validateIsoTimestamp',
    'export function validateFollowupId',
    'export function validateFollowupCreateInput',
    'export function validateFollowupUpdateInput',
    'export function validateFollowupsCallInput',
    'export function validateTransferSettingsPatch',
    'export function validateTransferSyncInput',
    'export function validateResultRetryDue',
    'export function mapFollowupFailure',
  ]) {
    assert.ok(rulesSource.includes(needle), `followups-rules.ts must contain: ${needle}`);
  }
  for (const code of [
    'forbidden_actor',
    'followup_not_found',
    'contact_not_found',
    'ticket_not_found',
    'call_not_found',
    'assignee_not_found',
    'invalid_followup_state',
    'followup_dialing',
    'contact_not_callable',
    'contact_do_not_call',
    'provider_not_configured',
    'invalid_payload',
    'invalid_action',
    'invalid_request',
    'phone_required',
    'call_not_transferred',
    'internal_error',
  ]) {
    assert.ok(rulesSource.includes(`'${code}'`), `followups-rules.ts must map ${code}`);
  }

  for (const [label, source] of [
    ['followups-rules.ts', rulesSource],
    ['callback-scheduler.ts', schedulerSource],
  ]) {
    assert.ok(!source.includes('node:'), `${label}: must not import node builtins`);
    assert.ok(!source.includes('Deno.'), `${label}: must not use Deno`);
    assert.ok(!source.includes('process.env'), `${label}: must not read process.env`);
    assert.ok(!source.includes('fetch('), `${label}: must not fetch`);
    assert.ok(!source.includes('console.'), `${label}: must not log`);
    assert.ok(!/\benum\s+/.test(source), `${label}: must not use language enums`);
    assert.ok(!/\bnamespace\s+/.test(source), `${label}: must not use namespace declarations`);
    assert.ok(!source.includes('.from('), `${label}: must not access tables`);
    assert.ok(!source.includes('.rpc('), `${label}: must not call RPCs`);
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), `${label}: must not contain sk_ literals`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), `${label}: must not contain whsec_ literals`);
    assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), `${label}: must not contain bearer literals`);
    assert.ok(!source.includes('.env.local'), `${label}: must not reference env files`);
    assert.ok(!source.includes('--no-verify-jwt'), `${label}: must not contain deploy flags`);
    assert.ok(
      !source.includes('SUPABASE_SERVICE_ROLE_KEY'),
      `${label}: must not reference service-role env names`,
    );
  }

  // Single free-text parser: scheduler owns parseCallbackTimeText; the frozen
  // Phase 3 callback-time module stays untouched and has no parser duplicate.
  assert.ok(schedulerSource.includes('export function parseCallbackTimeText'));
  assert.ok(!callbackTimeSource.includes('parseCallbackTimeText'));
  assert.ok(callbackTimeSource.includes('export function resolveCallbackTime'));
  assert.ok(!schedulerSource.includes('callback-time.ts'));
});
