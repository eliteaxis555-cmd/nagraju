// Zero-dependency tests for the Phase 5 Tickets screen (UI-05, TICKET-05,
// TICKET-08, UI-14).
// Run with: node --test tests/phase5-tickets-ui.test.mjs
//
// Task 1: pure ticket transition/validation/grouping helpers in
// src/lib/tickets.mjs. Tasks 2-3 append static contract assertions for
// src/app/tickets/page.jsx. Synthetic values only; no network, database or
// env-file reads; loads with no installed dependencies.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  TICKET_STATUSES,
  TICKET_TYPES,
  TICKET_PRIORITIES,
  ESTIMATE_OUTCOMES,
  ALLOWED_TICKET_TRANSITIONS,
  allowedNextStatuses,
  nextStatusOptionsForTicket,
  validateTicketUpdate,
  ticketNumberLabel,
  groupTicketsByStatus,
  filterTicketsByType,
  estimateTicketDetails,
  statusLabel,
  typeLabel,
} from '../src/lib/tickets.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const ticket = (overrides = {}) => ({
  id: 't-1',
  number: 1,
  type: 'other',
  priority: 'normal',
  status: 'open',
  ...overrides,
});

// ---------------------------------------------------------------------------
// Task 1 - pure ticket helpers
// ---------------------------------------------------------------------------

test('ticket constants and ALLOWED_TICKET_TRANSITIONS mirror migration 013 exactly', () => {
  assert.deepEqual(TICKET_STATUSES, [
    'open',
    'in_progress',
    'waiting_customer',
    'resolved',
    'closed',
  ]);
  assert.deepEqual(TICKET_TYPES, [
    'estimate_request',
    'product_followup',
    'complaint',
    'callback',
    'other',
  ]);
  assert.deepEqual(TICKET_PRIORITIES, ['urgent', 'high', 'normal', 'low']);
  assert.deepEqual(ESTIMATE_OUTCOMES, ['won', 'lost', 'no_response']);
  assert.deepEqual(ALLOWED_TICKET_TRANSITIONS, {
    open: ['in_progress', 'waiting_customer', 'resolved'],
    in_progress: ['waiting_customer', 'resolved'],
    waiting_customer: ['resolved'],
    resolved: ['closed'],
    closed: [],
  });
});

test('allowedNextStatuses returns fresh copies, allows forward skipping and rejects invalid statuses', () => {
  for (const status of TICKET_STATUSES) {
    assert.deepEqual(allowedNextStatuses(status), [...ALLOWED_TICKET_TRANSITIONS[status]]);
  }

  const copy = allowedNextStatuses('open');
  copy.push('closed');
  assert.deepEqual(allowedNextStatuses('open'), ['in_progress', 'waiting_customer', 'resolved']);
  assert.deepEqual(ALLOWED_TICKET_TRANSITIONS.open, [
    'in_progress',
    'waiting_customer',
    'resolved',
  ]);

  for (const invalid of [
    'pending',
    '',
    null,
    undefined,
    42,
    {},
    ['open'],
    '__proto__',
    'constructor',
    'toString',
  ]) {
    assert.deepEqual(allowedNextStatuses(invalid), []);
  }
});

test('nextStatusOptionsForTicket encodes role and agent assignment rules', () => {
  const admin = { id: 'u-admin', role: 'admin' };
  const manager = { id: 'u-manager', role: 'manager' };
  const agent = { id: 'u-agent', role: 'agent' };
  const viewer = { id: 'u-viewer', role: 'viewer' };

  assert.deepEqual(nextStatusOptionsForTicket(admin, ticket({ status: 'open' })), [
    'in_progress',
    'waiting_customer',
    'resolved',
  ]);
  assert.deepEqual(nextStatusOptionsForTicket(manager, ticket({ status: 'resolved' })), ['closed']);
  assert.deepEqual(nextStatusOptionsForTicket(admin, ticket({ status: 'closed' })), []);
  assert.deepEqual(nextStatusOptionsForTicket(viewer, ticket({ status: 'open' })), []);

  assert.deepEqual(
    nextStatusOptionsForTicket(agent, ticket({ status: 'open', assigned_to: 'u-agent' })),
    ['in_progress', 'waiting_customer', 'resolved'],
  );
  assert.deepEqual(
    nextStatusOptionsForTicket(agent, ticket({ status: 'open', assigned_to: null })),
    [],
  );
  assert.deepEqual(
    nextStatusOptionsForTicket(agent, ticket({ status: 'open', assigned_to: 'u-other' })),
    [],
  );
  assert.deepEqual(
    nextStatusOptionsForTicket(agent, ticket({ status: 'resolved', assigned_to: 'u-agent' })),
    ['closed'],
  );
  assert.deepEqual(
    nextStatusOptionsForTicket(agent, ticket({ status: 'closed', assigned_to: 'u-agent' })),
    [],
  );

  assert.deepEqual(nextStatusOptionsForTicket({ id: 'u-x', role: 'unknown' }, ticket()), []);
  assert.deepEqual(nextStatusOptionsForTicket(null, ticket()), []);
  assert.deepEqual(nextStatusOptionsForTicket(admin, null), []);
  assert.deepEqual(nextStatusOptionsForTicket(admin, 'ticket'), []);
  assert.deepEqual(nextStatusOptionsForTicket(admin, {}), []);

  const options = nextStatusOptionsForTicket(admin, ticket({ status: 'open' }));
  options.push('closed');
  assert.deepEqual(nextStatusOptionsForTicket(admin, ticket({ status: 'open' })), [
    'in_progress',
    'waiting_customer',
    'resolved',
  ]);
});

test('validateTicketUpdate accepts forward transitions including skipping and rejects backward or same-status moves', () => {
  assert.deepEqual(validateTicketUpdate(ticket({ status: 'open' }), { status: 'in_progress' }), {
    ok: true,
    patch: { status: 'in_progress' },
  });
  assert.deepEqual(validateTicketUpdate(ticket({ status: 'open' }), { status: 'resolved' }), {
    ok: true,
    patch: { status: 'resolved' },
  });
  assert.deepEqual(
    validateTicketUpdate(ticket({ status: 'in_progress' }), { status: 'resolved' }),
    { ok: true, patch: { status: 'resolved' } },
  );
  assert.deepEqual(
    validateTicketUpdate(ticket({ status: 'waiting_customer' }), { status: 'resolved' }),
    { ok: true, patch: { status: 'resolved' } },
  );
  assert.deepEqual(validateTicketUpdate(ticket({ status: 'resolved' }), { status: 'closed' }), {
    ok: true,
    patch: { status: 'closed' },
  });

  for (const [from, to] of [
    ['open', 'closed'],
    ['open', 'open'],
    ['in_progress', 'open'],
    ['in_progress', 'in_progress'],
    ['waiting_customer', 'in_progress'],
    ['resolved', 'open'],
    ['closed', 'open'],
    ['closed', 'closed'],
    ['open', 'pending'],
    ['open', ''],
  ]) {
    const result = validateTicketUpdate(ticket({ status: from }), { status: to });
    assert.deepEqual(result, { ok: false, error: 'That status change is not allowed.' }, `${from} -> ${to}`);
  }

  assert.deepEqual(validateTicketUpdate(ticket({ status: 'open' }), { status: 123 }), {
    ok: false,
    error: 'That status change is not allowed.',
  });
  assert.deepEqual(validateTicketUpdate(ticket({ status: 'mystery' }), { status: 'open' }), {
    ok: false,
    error: 'That status change is not allowed.',
  });
});

test('validateTicketUpdate enforces estimate-ticket close outcome and resolution note rules', () => {
  const estimate = ticket({ status: 'resolved', type: 'estimate_request' });

  assert.deepEqual(validateTicketUpdate(estimate, { status: 'closed' }), {
    ok: false,
    error: 'Choose won, lost, or no response to close this estimate ticket.',
  });
  assert.deepEqual(validateTicketUpdate(estimate, { status: 'closed', outcome: 'won' }), {
    ok: false,
    error: 'Enter a resolution note before closing this estimate ticket.',
  });
  assert.deepEqual(
    validateTicketUpdate(estimate, { status: 'closed', resolution_note: 'Site visit done' }),
    {
      ok: false,
      error: 'Choose won, lost, or no response to close this estimate ticket.',
    },
  );
  assert.deepEqual(
    validateTicketUpdate(estimate, { status: 'closed', outcome: null, resolution_note: 'Done' }),
    {
      ok: false,
      error: 'Choose won, lost, or no response to close this estimate ticket.',
    },
  );
  assert.deepEqual(
    validateTicketUpdate(estimate, {
      status: 'closed',
      outcome: 'pending',
      resolution_note: 'Done',
    }),
    { ok: false, error: 'Choose won, lost, or no response.' },
  );
  assert.deepEqual(
    validateTicketUpdate(estimate, {
      status: 'closed',
      outcome: 'won',
      resolution_note: '   ',
    }),
    {
      ok: false,
      error: 'Enter a resolution note before closing this estimate ticket.',
    },
  );
  assert.deepEqual(
    validateTicketUpdate(estimate, {
      status: 'closed',
      outcome: 'won',
      resolution_note: `${'a'.repeat(2001)}`,
    }),
    { ok: false, error: 'Resolution note must be 2000 characters or fewer.' },
  );
  assert.deepEqual(
    validateTicketUpdate(estimate, {
      status: 'closed',
      outcome: 'won',
      resolution_note: 42,
    }),
    { ok: false, error: 'Resolution note must be text.' },
  );

  for (const outcome of ESTIMATE_OUTCOMES) {
    assert.deepEqual(
      validateTicketUpdate(estimate, {
        status: 'closed',
        outcome,
        resolution_note: '  Quotation shared, customer confirmed  ',
      }),
      {
        ok: true,
        patch: {
          status: 'closed',
          outcome,
          resolution_note: 'Quotation shared, customer confirmed',
        },
      },
    );
  }

  // Non-estimate tickets may close without outcome or resolution note.
  assert.deepEqual(
    validateTicketUpdate(ticket({ status: 'resolved', type: 'complaint' }), {
      status: 'closed',
    }),
    { ok: true, patch: { status: 'closed' } },
  );

  // Outcome/resolution_note are rejected on non-estimate tickets, including close.
  for (const patch of [
    { status: 'closed', outcome: 'won' },
    { status: 'closed', resolution_note: 'Illegal note' },
    { outcome: null },
    { resolution_note: null },
  ]) {
    assert.deepEqual(
      validateTicketUpdate(ticket({ status: 'resolved', type: 'complaint' }), patch),
      { ok: false, error: 'Outcome and resolution note are set when closing a ticket.' },
      JSON.stringify(patch),
    );
  }
  assert.deepEqual(
    validateTicketUpdate(ticket({ status: 'closed', type: 'other' }), { outcome: 'won' }),
    { ok: false, error: 'Outcome and resolution note are set when closing a ticket.' },
  );
  // Already-closed estimate tickets may still update outcome/resolution_note.
  assert.deepEqual(
    validateTicketUpdate(ticket({ status: 'closed', type: 'estimate_request' }), {
      outcome: 'lost',
    }),
    { ok: true, patch: { outcome: 'lost' } },
  );

  // Closing an estimate ticket that is still open is rejected by the transition graph.
  assert.deepEqual(
    validateTicketUpdate(ticket({ status: 'open', type: 'estimate_request' }), {
      status: 'closed',
      outcome: 'won',
      resolution_note: 'Done',
    }),
    { ok: false, error: 'That status change is not allowed.' },
  );
});

test('validateTicketUpdate validates notes, patch keys, shape and empty patches without mutating inputs', () => {
  assert.deepEqual(validateTicketUpdate(ticket(), { note: '  Call back Friday  ' }), {
    ok: true,
    patch: { note: 'Call back Friday' },
  });
  assert.deepEqual(validateTicketUpdate(ticket(), { note: '' }), {
    ok: false,
    error: 'Note must be between 1 and 2000 characters.',
  });
  assert.deepEqual(validateTicketUpdate(ticket(), { note: '   ' }), {
    ok: false,
    error: 'Note must be between 1 and 2000 characters.',
  });
  assert.deepEqual(validateTicketUpdate(ticket(), { note: 'x'.repeat(2001) }), {
    ok: false,
    error: 'Note must be between 1 and 2000 characters.',
  });
  assert.deepEqual(validateTicketUpdate(ticket(), { note: 123 }), {
    ok: false,
    error: 'Note must be between 1 and 2000 characters.',
  });

  assert.deepEqual(
    validateTicketUpdate(ticket(), { status: 'in_progress', note: '  Working on it ' }),
    { ok: true, patch: { status: 'in_progress', note: 'Working on it' } },
  );

  assert.deepEqual(validateTicketUpdate(ticket(), {}), {
    ok: false,
    error: 'Choose a status or add a note.',
  });
  assert.deepEqual(validateTicketUpdate(ticket(), null), {
    ok: false,
    error: 'Nothing to update.',
  });
  assert.deepEqual(validateTicketUpdate(ticket(), []), {
    ok: false,
    error: 'Nothing to update.',
  });
  assert.deepEqual(validateTicketUpdate(null, { status: 'in_progress' }), {
    ok: false,
    error: 'Ticket is missing.',
  });
  assert.deepEqual(validateTicketUpdate([], { status: 'in_progress' }), {
    ok: false,
    error: 'Ticket is missing.',
  });

  for (const key of ['assigned_to', 'priority', 'actor', 'summary']) {
    assert.deepEqual(validateTicketUpdate(ticket(), { [key]: 'x' }), {
      ok: false,
      error: 'Unsupported ticket field.',
    });
    assert.deepEqual(validateTicketUpdate(ticket(), { status: 'in_progress', [key]: 'x' }), {
      ok: false,
      error: 'Unsupported ticket field.',
    });
  }

  assert.deepEqual(validateTicketUpdate(ticket(), { outcome: 'won' }), {
    ok: false,
    error: 'Outcome and resolution note are set when closing a ticket.',
  });
  assert.deepEqual(validateTicketUpdate(ticket(), { resolution_note: 'stale' }), {
    ok: false,
    error: 'Outcome and resolution note are set when closing a ticket.',
  });
  assert.deepEqual(validateTicketUpdate(ticket(), { resolution_note: null }), {
    ok: false,
    error: 'Outcome and resolution note are set when closing a ticket.',
  });
  assert.deepEqual(
    validateTicketUpdate(ticket(), { status: 'in_progress', outcome: 'won' }),
    { ok: false, error: 'Outcome and resolution note are set when closing a ticket.' },
  );
  assert.deepEqual(validateTicketUpdate(ticket(), { outcome: 'pending' }), {
    ok: false,
    error: 'Choose won, lost, or no response.',
  });
  assert.deepEqual(validateTicketUpdate(ticket(), { outcome: 42 }), {
    ok: false,
    error: 'Choose won, lost, or no response.',
  });

  const frozenTicket = Object.freeze(ticket({ status: 'open' }));
  const frozenPatch = Object.freeze({ status: 'in_progress', note: '  Frozen ok  ' });
  assert.deepEqual(validateTicketUpdate(frozenTicket, frozenPatch), {
    ok: true,
    patch: { status: 'in_progress', note: 'Frozen ok' },
  });

  const input = ticket({ status: 'in_progress' });
  const patch = { status: 'resolved', note: '  ready  ' };
  const before = JSON.stringify({ input, patch });
  const result = validateTicketUpdate(input, patch);
  assert.equal(result.ok, true);
  assert.notEqual(result.patch, patch);
  assert.equal(JSON.stringify({ input, patch }), before);
});

test('ticketNumberLabel formats T-0001 labels and rejects invalid numbers', () => {
  assert.equal(ticketNumberLabel(1), 'T-0001');
  assert.equal(ticketNumberLabel(42), 'T-0042');
  assert.equal(ticketNumberLabel(999), 'T-0999');
  assert.equal(ticketNumberLabel(1000), 'T-1000');
  assert.equal(ticketNumberLabel(12345), 'T-12345');
  assert.equal(ticketNumberLabel(0), 'T-0000');

  for (const invalid of [
    null,
    undefined,
    '1',
    'abc',
    '',
    NaN,
    Infinity,
    -1,
    1.5,
    {},
    [],
    true,
  ]) {
    assert.equal(ticketNumberLabel(invalid), 'T-—', `invalid: ${String(invalid)}`);
  }
});

test('groupTicketsByStatus returns five ordered columns sorted by priority desc then created_at asc then id', () => {
  const input = [
    { id: 'open-low', status: 'open', priority: 'low', created_at: '2026-12-19T08:00:00Z' },
    { id: 'open-urgent', status: 'open', priority: 'urgent', created_at: '2026-12-19T12:00:00Z' },
    { id: 'open-normal-b', status: 'open', priority: 'normal', created_at: '2026-12-19T09:00:00Z' },
    { id: 'open-normal-a', status: 'open', priority: 'normal', created_at: '2026-12-19T08:00:00Z' },
    { id: 'open-normal-c', status: 'open', priority: 'normal', created_at: '2026-12-19T08:00:00Z' },
    { id: 'open-normal-bad-date', status: 'open', priority: 'normal', created_at: 'not-a-date' },
    { id: 'resolved-high', status: 'resolved', priority: 'high', created_at: '2026-12-18T08:00:00Z' },
    { id: 'closed-one', status: 'closed', priority: 'normal', created_at: '2026-12-17T08:00:00Z' },
    { id: 'unknown-status', status: 'pending', priority: 'urgent', created_at: '2026-12-19T08:00:00Z' },
    null,
    'garbage',
  ];
  const before = JSON.stringify(input);

  const columns = groupTicketsByStatus(input);
  assert.deepEqual(
    columns.map((column) => column.status),
    TICKET_STATUSES,
  );
  assert.deepEqual(
    columns.map((column) => ({ status: column.status, ids: column.tickets.map((t) => t.id) })),
    [
      {
        status: 'open',
        ids: [
          'open-urgent',
          'open-normal-a',
          'open-normal-c',
          'open-normal-b',
          'open-normal-bad-date',
          'open-low',
        ],
      },
      { status: 'in_progress', ids: [] },
      { status: 'waiting_customer', ids: [] },
      { status: 'resolved', ids: ['resolved-high'] },
      { status: 'closed', ids: ['closed-one'] },
    ],
  );
  assert.equal(JSON.stringify(input), before, 'input must not be mutated');
  assert.equal(input[0].id, 'open-low', 'input order unchanged');

  for (const bad of [null, undefined, 'nope', {}, 42]) {
    const empty = groupTicketsByStatus(bad);
    assert.deepEqual(
      empty.map((column) => column.status),
      TICKET_STATUSES,
    );
    assert.ok(empty.every((column) => column.tickets.length === 0));
  }
});

test('filterTicketsByType treats empty/all as a copy and otherwise matches exact type', () => {
  const input = [
    ticket({ id: 'a', type: 'estimate_request' }),
    ticket({ id: 'b', type: 'complaint' }),
    ticket({ id: 'c', type: 'estimate_request' }),
    null,
  ];

  for (const all of [undefined, null, '', 'all']) {
    const result = filterTicketsByType(input, all);
    assert.equal(result.length, 4);
    assert.notEqual(result, input);
    result.pop();
    assert.equal(input.length, 4, 'mutating the result must not change the input');
  }

  assert.deepEqual(
    filterTicketsByType(input, 'estimate_request').map((t) => t.id),
    ['a', 'c'],
  );
  assert.deepEqual(
    filterTicketsByType(input, 'complaint').map((t) => t.id),
    ['b'],
  );
  assert.deepEqual(filterTicketsByType(input, 'callback'), []);

  for (const bad of [null, undefined, 'nope', {}, 42]) {
    assert.deepEqual(filterTicketsByType(bad, 'all'), []);
    assert.deepEqual(filterTicketsByType(bad, 'estimate_request'), []);
  }
});

test('estimateTicketDetails reads canonical and fallback keys with trimmed values or em dash', () => {
  assert.deepEqual(
    estimateTicketDetails({
      details: {
        customer_name: '  Asha Rao  ',
        site_place: ' MVP Colony ',
        site_in_vizag: 'yes',
        requirements_text: ' 3 ceiling fans ',
        estimate_required: 'yes',
      },
    }),
    {
      customer_name: 'Asha Rao',
      site_place: 'MVP Colony',
      site_in_vizag: 'yes',
      requirements_text: '3 ceiling fans',
      estimate_required: 'yes',
    },
  );

  assert.deepEqual(
    estimateTicketDetails({
      details: {
        name: 'Ravi',
        place: 'Gajuwaka',
        in_vizag: 'no',
        requirements: 'House wiring',
        estimate_wanted: 'not_asked',
      },
    }),
    {
      customer_name: 'Ravi',
      site_place: 'Gajuwaka',
      site_in_vizag: 'no',
      requirements_text: 'House wiring',
      estimate_required: 'not_asked',
    },
  );

  assert.deepEqual(
    estimateTicketDetails({
      details: {
        customer_name: 'Canonical wins',
        name: 'Fallback loses',
        site_place: '   ',
        place: 'Fallback place',
      },
    }),
    {
      customer_name: 'Canonical wins',
      site_place: 'Fallback place',
      site_in_vizag: '—',
      requirements_text: '—',
      estimate_required: '—',
    },
  );

  const empty = {
    customer_name: '—',
    site_place: '—',
    site_in_vizag: '—',
    requirements_text: '—',
    estimate_required: '—',
  };
  for (const bad of [
    null,
    undefined,
    {},
    { details: null },
    { details: [] },
    { details: 'text' },
    { details: { customer_name: '   ', site_place: 42, site_in_vizag: false } },
  ]) {
    assert.deepEqual(estimateTicketDetails(bad), empty);
  }

  const input = { details: { customer_name: 'No mutation' } };
  const before = JSON.stringify(input);
  estimateTicketDetails(input);
  assert.equal(JSON.stringify(input), before);
});

test('statusLabel and typeLabel humanise underscores and fall back safely', () => {
  assert.equal(statusLabel('open'), 'Open');
  assert.equal(statusLabel('in_progress'), 'In progress');
  assert.equal(statusLabel('waiting_customer'), 'Waiting customer');
  assert.equal(statusLabel('resolved'), 'Resolved');
  assert.equal(statusLabel('closed'), 'Closed');
  assert.equal(statusLabel('pending'), 'pending');
  assert.equal(statusLabel(null), '');
  assert.equal(statusLabel(undefined), '');
  assert.equal(statusLabel('constructor'), 'constructor');

  assert.equal(typeLabel('estimate_request'), 'Estimate request');
  assert.equal(typeLabel('product_followup'), 'Product follow-up');
  assert.equal(typeLabel('complaint'), 'Complaint');
  assert.equal(typeLabel('callback'), 'Callback');
  assert.equal(typeLabel('other'), 'Other');
  assert.equal(typeLabel('mystery'), 'mystery');
  assert.equal(typeLabel(null), '');
  assert.equal(typeLabel(undefined), '');
});

test('tickets.mjs stays pure with no framework, env, logging, network or unsafe HTML usage', () => {
  const source = read('src/lib/tickets.mjs');
  assert.ok(source.includes('TICKET_STATUSES'));
  assert.ok(source.includes('ALLOWED_TICKET_TRANSITIONS'));
  assert.ok(source.includes('nextStatusOptionsForTicket'));
  assert.ok(source.includes('validateTicketUpdate'));
  assert.ok(source.includes('estimateTicketDetails'));

  assert.ok(!/@supabase\/supabase-js/.test(source));
  assert.ok(!/from\s+['"]react['"]/.test(source));
  assert.ok(!/from\s+['"]next(\/|['"])/.test(source));
  assert.ok(!/from\s+['"]node:/.test(source));
  assert.ok(!/process\.env/.test(source));
  assert.ok(!/console\s*\./.test(source));
  assert.ok(!/\bfetch\s*\(/.test(source));
  assert.ok(!/dangerouslySetInnerHTML/.test(source));
  assert.ok(!/localStorage/.test(source));
  assert.ok(!/sessionStorage/.test(source));
  assert.ok(!/\bwindow\b/.test(source));
  assert.ok(!/\bdocument\b/.test(source));
  assert.ok(!/service_role/i.test(source));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(source));
});

// ---------------------------------------------------------------------------
// Task 2 - Tickets read view (static contract)
// ---------------------------------------------------------------------------

test('Tickets page reads tickets, profiles and manager-only deactivation alerts under RLS', () => {
  const source = read('src/app/tickets/page.jsx');
  assert.ok(source.includes("'use client'"));
  assert.ok(source.includes('useDashboardSession'));
  assert.ok(source.includes('useCallback'));
  assert.ok(source.includes('useEffect'));
  assert.ok(source.includes('useRef'));
  assert.ok(source.includes('useState'));
  assert.ok(source.includes('useLiveRefresh'));
  assert.ok(source.includes("useLiveRefresh(client, ['tickets'], load)"));

  assert.ok(source.includes("from('tickets')"));
  assert.ok(source.includes("from('profiles')"));
  assert.ok(source.includes("from('notifications')"));
  assert.ok(source.includes("can(profile?.role, 'readManagerAlerts')"));
  assert.match(
    source,
    /can\(profile\?\.role, 'readManagerAlerts'\)[\s\S]{0,400}\.from\('notifications'\)/,
  );
  assert.ok(source.includes('assignee_deactivated'));
  assert.ok(source.includes("select('id, full_name, role, active')"));
  assert.ok(source.includes("from '../../lib/paging.mjs'"));
  assert.match(
    source,
    /fetchAllRows\(\(\) =>\s*client\s*\.from\('tickets'\)[\s\S]{0,900}\.order\('created_at', \{ ascending: false \}\)\s*\.order\('id', \{ ascending: true \}\)/,
  );
  assert.ok(!/\.from\('tickets'\)[\s\S]{0,900}\.limit\(500\)/.test(source));
  assert.match(source, /\.from\('notifications'\)[\s\S]{0,500}\.limit\(20\)/);
  for (const column of [
    'id',
    'number',
    'type',
    'priority',
    'status',
    'summary',
    'details',
    'source',
    'assigned_to',
    'due_at',
    'first_response_at',
    'resolved_at',
    'outcome',
    'resolution_note',
    'repeat_count',
    'created_at',
    'updated_at',
    'contact_id',
  ]) {
    assert.ok(source.includes(column), `tickets select should include ${column}`);
  }
  assert.ok(!source.includes('Suspense'));
  assert.ok(!source.includes('useSearchParams'));
  assert.ok(!source.includes('searchParams'));
});

test('Tickets page renders board and list views, type filter, estimate details, manager alerts and states', () => {
  const source = read('src/app/tickets/page.jsx');
  for (const needle of [
    'groupTicketsByStatus',
    'filterTicketsByType',
    'estimateTicketDetails',
    'ticketNumberLabel',
    'statusLabel',
    'typeLabel',
    'TICKET_TYPES',
    'Filter by type',
    'All types',
    'Board',
    'List',
    "aria-pressed={view === 'board'}",
    "aria-pressed={view === 'list'}",
    'Manager alerts',
    'Unassigned',
    'Times shown in IST',
    'Loading tickets…',
    'Retry',
    'role="alert"',
    'role="status"',
    'aria-live="polite"',
    'No tickets yet.',
    'No tickets of this type.',
    'No tickets.',
    'count-badge',
    'section-title',
    'grid-3',
    'table-wrap',
    'scope="col"',
    'ticket.due_at ?',
    'formatIst(',
    'Repeats:',
    'Name',
    'Place',
    'In Vizag',
    'Requirements',
    'Estimate wanted',
    'Outcome:',
    'Resolution:',
  ]) {
    assert.ok(source.includes(needle), `page should include ${needle}`);
  }
  assert.ok(source.includes('Due {formatIst(ticket.due_at)}'));
  assert.ok(source.includes("profileMap[ticket.assigned_to]?.full_name || 'Unassigned'"));
  assert.ok(source.includes("ticket.status === 'closed' || ticket.outcome"));
  assert.ok(source.includes("ticket.type === 'estimate_request'"));
  assert.ok(source.includes('Could not load tickets. Try again.'));
  assert.ok(source.includes('onClick={() => load()}'));
  assert.ok(source.includes('requestSeqRef'));
  assert.ok(source.includes('const seq = requestSeqRef.current + 1'));
  assert.ok(source.includes('setLoading(true)'));
  assert.ok(!source.includes('error.message'));
});

test('Tickets page separates initial loading from background Realtime refresh and preserves action forms', () => {
  const source = read('src/app/tickets/page.jsx');
  assert.ok(source.includes('const loadedRef = useRef(false);'));
  assert.match(
    source,
    /const initial = !loadedRef\.current;\s*if \(initial\) \{\s*setLoading\(true\);/,
  );
  assert.equal((source.match(/setLoading\(true\)/g) || []).length, 1);
  assert.ok(source.includes('loadedRef.current = true;'));
  assert.match(
    source,
    /useEffect\(\(\) => \{\s*setStatusChoice\(''\);\s*setOutcome\(''\);\s*setResolutionNote\(''\);\s*\}, \[ticket\.id, ticket\.status\]\);/,
  );
  assert.ok(!source.includes('[ticket]'));
  assert.match(source, /<article key=\{ticket\.id\} className="card">[\s\S]*<TicketActions/);
  assert.ok(source.includes('useLiveRefresh(client, [\'tickets\'], load)'));
});

test('Tickets read view stays write-free, read-only-safe and free of logging, storage, secrets, search and assignment controls', () => {
  const source = read('src/app/tickets/page.jsx');
  for (const writeCall of ['.insert(', '.update(', '.delete(', '.upsert(', '.rpc(']) {
    assert.ok(!source.includes(writeCall), `page must not call ${writeCall}`);
  }
  assert.ok(!source.includes('console.'));
  assert.ok(!source.includes('localStorage'));
  assert.ok(!source.includes('sessionStorage'));
  assert.ok(!source.includes('dangerouslySetInnerHTML'));
  assert.ok(!source.includes('process.env'));
  assert.ok(!source.includes('@supabase/supabase-js'));
  assert.ok(!source.includes('NEXT_PUBLIC_'));
  assert.ok(!/service_role/i.test(source));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(source));
  assert.ok(!source.includes('Assign ticket'));
  assert.ok(!/reassign/i.test(source));
  assert.ok(!source.includes('type="search"'));
  assert.ok(!source.includes('<input'));
  assert.ok(!source.includes('phone'));
  assert.ok(!source.includes('window.'));
  assert.ok(!source.includes('assigned_to:'));
  assert.ok(!source.includes('priority:'));
});

// ---------------------------------------------------------------------------
// Task 3 - Tickets per-ticket actions via tickets-update (static contract)
// ---------------------------------------------------------------------------

test('Tickets actions wire helpers, build allowlisted patches and invoke tickets-update once per submit', () => {
  const source = read('src/app/tickets/page.jsx');
  assert.ok(source.includes('TicketActions'));
  assert.ok(source.includes("from '../../lib/edge-client.mjs'"));
  assert.ok(source.includes('invokeDashboardFunction'));
  assert.ok(source.includes('nextStatusOptionsForTicket'));
  assert.ok(source.includes('validateTicketUpdate'));
  assert.ok(source.includes('ESTIMATE_OUTCOMES'));

  for (const label of [
    'Next status',
    'Outcome',
    'Resolution note',
    'Note (optional)',
    'Update ticket',
    'Choose status',
    'Choose outcome',
  ]) {
    assert.ok(source.includes(label), `actions should include ${label}`);
  }
  for (const outcome of ['Won', 'Lost', 'No response']) {
    assert.ok(source.includes(outcome), `actions should include outcome label ${outcome}`);
  }

  assert.ok(source.includes('const options = nextStatusOptionsForTicket(profile, ticket)'));
  assert.ok(source.includes('if (options.length === 0) return null'));
  assert.ok(source.includes("statusChoice === 'closed' && ticket.type === 'estimate_request'"));
  assert.ok(source.includes('typeof onNotice === \'function\''));
  assert.ok(source.includes('typeof onError === \'function\''));
  assert.ok(source.includes('disabled={saving}'));
  assert.ok(source.includes('aria-required="true"'));
  assert.ok(source.includes('maxLength={2000}'));

  assert.ok(source.includes("invokeDashboardFunction(client, 'tickets-update'"));
  assert.ok(source.includes('{ ticket_id: ticket.id, patch: check.patch }'));
  assert.ok(source.includes('const check = validateTicketUpdate(ticket, patch)'));
  assert.ok(source.includes('if (!check.ok) {'));
  assert.ok(source.includes('patch.status = statusChoice;'));
  assert.ok(source.includes('patch.outcome = outcome || null;'));
  assert.ok(source.includes('patch.resolution_note ='));
  assert.ok(source.includes('patch.note = note.trim();'));
  assert.ok(!source.includes('assigned_to:'));
  assert.ok(!source.includes('priority:'));
  assert.ok(!source.includes('check.patch.assigned_to'));
  assert.ok(!source.includes('check.patch.priority'));
  assert.ok((source.match(/invokeDashboardFunction\(/g) || []).length === 1);
  assert.ok(source.includes("onNotice('Ticket updated.')"));
  assert.ok(source.includes("if (typeof onChanged === 'function') await onChanged();"));

  assert.ok((source.match(/<TicketActions/g) || []).length >= 2);
  assert.ok((source.match(/TicketActions/g) || []).length >= 3);
  assert.ok((source.match(/onNotice=\{setNotice\}/g) || []).length >= 2);
  assert.ok((source.match(/onError=\{setActionError\}/g) || []).length >= 2);
  assert.ok((source.match(/onChanged=\{load\}/g) || []).length >= 2);
});

test('Tickets actions map backend errors to safe messages and render status/alert notices', () => {
  const source = read('src/app/tickets/page.jsx');
  for (const needle of [
    'That status change is not allowed.',
    'Estimate tickets need an outcome and a resolution note to close.',
    'You do not have permission to update this ticket.',
    'This ticket no longer exists.',
    'Check the form and try again.',
    'Could not update the ticket. Try again.',
    'forbidden',
    'invalid_ticket_transition',
    'invalid_ticket_close',
    'ticket_not_found',
    'invalid_outcome',
    'invalid_note',
    'invalid_request',
    'Ticket updated.',
    'role="alert"',
    'role="status"',
    'notice-ok',
    'notice-error',
    'localError',
    'setLocalError(check.error)',
    'ticketUpdateErrorMessage(code)',
  ]) {
    assert.ok(source.includes(needle), `actions should include ${needle}`);
  }
  assert.ok(source.includes('onNotice={setNotice}'));
  assert.ok(source.includes('onError={setActionError}'));
  assert.ok(source.includes("saving ? 'Updating…' : 'Update ticket'"));
});

test('Tickets actions avoid direct writes, window dialogs, logging, storage, secrets and assignment/priority payloads', () => {
  const source = read('src/app/tickets/page.jsx');
  for (const writeCall of ['.insert(', '.update(', '.delete(', '.upsert(', '.rpc(']) {
    assert.ok(!source.includes(writeCall), `page must not call ${writeCall}`);
  }
  assert.ok(!source.includes('window.confirm'));
  assert.ok(!source.includes('window.alert'));
  assert.ok(!source.includes('window.'));
  assert.ok(!source.includes('console.'));
  assert.ok(!source.includes('localStorage'));
  assert.ok(!source.includes('sessionStorage'));
  assert.ok(!source.includes('dangerouslySetInnerHTML'));
  assert.ok(!source.includes('process.env'));
  assert.ok(!/service_role/i.test(source));
  assert.ok(!source.includes('assigned_to:'));
  assert.ok(!source.includes('priority:'));
  assert.ok(!source.includes('type="search"'));
  assert.ok(!source.includes('<input'));
  assert.ok(!source.includes('phone'));
  assert.ok(!/assign ticket/i.test(source));
  assert.ok(!/reassign/i.test(source));
});
