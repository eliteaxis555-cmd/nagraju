// Zero-dependency tests for the AGENT-14 ticket and AGENT-15 transfer decision tables.
// Run with: node --test tests/phase2-decision-rules.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  decideTicket,
  ticketPriority,
  ticketDecisionFromVariables,
} from '../supabase/functions/_shared/ticket-rules.ts';
import { decideTransfer } from '../supabase/functions/_shared/transfer-rules.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const assertNoTicket = (decision, label) => {
  assert.equal(decision.ticket_needed, 'no', `${label}: ticket_needed`);
  assert.equal(decision.ticket_type, null, `${label}: ticket_type`);
  assert.equal(decision.priority, null, `${label}: priority`);
  assert.equal(decision.action, 'none', `${label}: action`);
  assert.equal(typeof decision.reason, 'string');
  assert.ok(decision.reason.length > 0, `${label}: reason present`);
};

const assertCreate = (decision, type, priority, label) => {
  assert.equal(decision.ticket_needed, 'yes', `${label}: ticket_needed`);
  assert.equal(decision.ticket_type, type, `${label}: ticket_type`);
  assert.equal(decision.priority, priority, `${label}: priority`);
  assert.equal(decision.action, 'create', `${label}: action`);
  assert.equal(typeof decision.reason, 'string');
  assert.ok(decision.reason.length > 0, `${label}: reason present`);
};

test('1. decideTicket returns no ticket for every no-ticket table row', () => {
  const cases = [
    ['address-only', { call_intent: 'branch_info' }],
    ['price listed and answered', { call_intent: 'price_enquiry', price_listed_and_answered: true }],
    ['house construction estimate_required no', { call_intent: 'house_construction', estimate_required: 'no' }],
    ['house construction estimate not asked', { call_intent: 'house_construction', estimate_required: 'not_asked' }],
    ['visit-only', { call_intent: 'purchase_visit', visit_only: true }],
    ['wants to buy without visit_only flag', { call_intent: 'purchase_visit', ticket_needed: 'no' }],
    ['wrong number', { wrong_number_spam_sales: true }],
    ['spam or sales pitch', { call_intent: 'other', wrong_number_spam_sales: true }],
    ['silent or abandoned', { silent_or_abandoned: true }],
    ['empty outcome other', { call_intent: 'other', ticket_needed: 'no', ticket_type: '' }],
  ];
  for (const [label, input] of cases) {
    assertNoTicket(decideTicket(input), label);
  }
});

test('2. decideTicket returns product_followup normal for unknown/unconfirmed/silver cases', () => {
  const cases = [
    ['unlisted or unconfirmed price', { call_intent: 'price_enquiry', unlisted_or_unconfirmed: true }],
    ['unlisted brand or size', { call_intent: 'product_enquiry', unlisted_or_unconfirmed: true }],
    ['wants staff to confirm', { call_intent: 'product_enquiry', wants_staff_to_confirm: true }],
    ['Finolex Silver on request', { call_intent: 'price_enquiry', silver_on_request: true, product_category: 'wires' }],
    ['unlisted wire price', { call_intent: 'price_enquiry', unlisted_or_unconfirmed: true, product_category: 'wires' }],
  ];
  for (const [label, input] of cases) {
    const decision = decideTicket(input);
    assertCreate(decision, 'product_followup', 'normal', label);
  }
});

test('3. decideTicket priorities: estimate_request high, complaint high/urgent, callback normal', () => {
  const estimate = decideTicket({ call_intent: 'house_construction', estimate_required: 'yes' });
  assertCreate(estimate, 'estimate_request', 'high', 'house construction estimate yes');
  // Outside Vizag / unsure sites do not change the ticket type or priority.
  const estimateOutside = decideTicket({
    call_intent: 'house_construction',
    estimate_required: 'yes',
    silver_on_request: true,
  });
  assertCreate(estimateOutside, 'estimate_request', 'high', 'precedence keeps estimate_request high');

  const complaintNeutral = decideTicket({
    complaint_past_purchase: true,
    sentiment: 'neutral',
    urgency: 'normal',
  });
  assertCreate(complaintNeutral, 'complaint', 'high', 'complaint neutral');

  const complaintUrgencyHigh = decideTicket({
    complaint_past_purchase: true,
    sentiment: 'neutral',
    urgency: 'high',
  });
  assertCreate(complaintUrgencyHigh, 'complaint', 'urgent', 'complaint with high urgency');

  const complaintNegative = decideTicket({
    complaint_past_purchase: true,
    sentiment: 'negative',
    urgency: 'normal',
  });
  assertCreate(complaintNegative, 'complaint', 'urgent', 'complaint with negative sentiment');

  const complaintBoth = decideTicket({
    complaint_past_purchase: true,
    sentiment: 'negative',
    urgency: 'high',
  });
  assertCreate(complaintBoth, 'complaint', 'urgent', 'complaint with high urgency and negative');

  const callback = decideTicket({ call_intent: 'callback_request', callback_requested: 'yes' });
  assertCreate(callback, 'callback', 'normal', 'callback request');

  const callbackByFlagOnly = decideTicket({ call_intent: 'price_enquiry', callback_requested: 'yes' });
  assertCreate(callbackByFlagOnly, 'callback', 'normal', 'callback flag on other intent');

  // TICKET-02 priority helper directly.
  assert.equal(ticketPriority('estimate_request', 'normal', 'neutral'), 'high');
  assert.equal(ticketPriority('estimate_request', 'high', 'negative'), 'high');
  assert.equal(ticketPriority('complaint', 'normal', 'neutral'), 'high');
  assert.equal(ticketPriority('complaint', 'low', 'neutral'), 'high');
  assert.equal(ticketPriority('complaint', 'high', 'neutral'), 'urgent');
  assert.equal(ticketPriority('complaint', 'normal', 'negative'), 'urgent');
  assert.equal(ticketPriority('complaint', 'high', 'negative'), 'urgent');
  assert.equal(ticketPriority('product_followup', 'high', 'negative'), 'normal');
  assert.equal(ticketPriority('callback', 'high', 'negative'), 'normal');
  assert.equal(ticketPriority('other', 'high', 'negative'), 'normal');
});

test('4. precedence complaint > estimate_request > product_followup > callback > none and merge', () => {
  const allTriggers = {
    complaint_past_purchase: true,
    call_intent: 'house_construction',
    estimate_required: 'yes',
    unlisted_or_unconfirmed: true,
    wants_staff_to_confirm: true,
    silver_on_request: true,
    callback_requested: 'yes',
    urgency: 'normal',
    sentiment: 'neutral',
  };
  assert.equal(decideTicket(allTriggers).ticket_type, 'complaint');

  const withoutComplaint = { ...allTriggers, complaint_past_purchase: false };
  assert.equal(decideTicket(withoutComplaint).ticket_type, 'estimate_request');

  const withoutEstimate = { ...withoutComplaint, call_intent: 'price_enquiry', estimate_required: 'not_asked' };
  assert.equal(decideTicket(withoutEstimate).ticket_type, 'product_followup');

  const onlyCallback = {
    call_intent: 'price_enquiry',
    estimate_required: 'not_asked',
    callback_requested: 'yes',
    urgency: 'normal',
    sentiment: 'neutral',
  };
  assert.equal(decideTicket(onlyCallback).ticket_type, 'callback');

  assertNoTicket(decideTicket({ call_intent: 'price_enquiry', estimate_required: 'not_asked' }), 'none');

  // Merge: existing open ticket of the same type + merging enabled.
  const mergeComplaint = decideTicket({
    complaint_past_purchase: true,
    existing_open_ticket_same_type: true,
    merge_enabled: true,
  });
  assert.equal(mergeComplaint.action, 'merge_event');
  assert.equal(mergeComplaint.ticket_needed, 'no');
  assert.equal(mergeComplaint.ticket_type, 'complaint');
  assert.equal(mergeComplaint.priority, 'high');
  assert.equal(mergeComplaint.reason, 'merge_existing_open_ticket');

  const mergeEstimate = decideTicket({
    call_intent: 'house_construction',
    estimate_required: 'yes',
    existing_open_ticket_same_type: true,
    merge_enabled: true,
  });
  assert.equal(mergeEstimate.action, 'merge_event');
  assert.equal(mergeEstimate.ticket_needed, 'no');
  assert.equal(mergeEstimate.ticket_type, 'estimate_request');
  assert.equal(mergeEstimate.priority, 'high');

  // Merge only when both flags are true.
  assert.equal(
    decideTicket({ complaint_past_purchase: true, existing_open_ticket_same_type: true, merge_enabled: false }).action,
    'create',
  );
  assert.equal(
    decideTicket({ complaint_past_purchase: true, existing_open_ticket_same_type: false, merge_enabled: true }).action,
    'create',
  );
});

test('5. decideTransfer never transfers for forbidden question types even with all gates open', () => {
  const forbidden = ['address', 'price', 'estimate_details', 'visit_planning', 'branch_info', 'branch_specific_staff', 'other'];
  for (const reason of forbidden) {
    const decision = decideTransfer({
      reason,
      transfers_enabled: true,
      destination_number: '+910000000000',
      transfer_hours_known: true,
      within_transfer_hours: true,
      someone_available: true,
      large_order_rule_confirmed: true,
    });
    assert.equal(decision.action, 'complete_without_transfer', `${reason} action`);
    assert.equal(decision.otherwise_ticket_type, null, `${reason} otherwise ticket`);
    assert.ok(decision.reason.length > 0, `${reason} reason`);
  }
});

test('6. decideTransfer eligible reasons fall back to message_and_ticket when any gate is closed', () => {
  const eligible = [
    ['asks_person', 'callback'],
    ['complaint', 'complaint'],
    ['billing_delivery_warranty', 'product_followup'],
    ['unable_after_two_tries', 'product_followup'],
    ['large_contractor_order', 'estimate_request'],
  ];
  const allOpen = (reason) => ({
    reason,
    transfers_enabled: true,
    destination_number: '+910000000000',
    transfer_hours_known: true,
    within_transfer_hours: true,
    someone_available: true,
    large_order_rule_confirmed: true,
  });
  const closedVariants = [
    ['transfers disabled', (input) => ({ ...input, transfers_enabled: false })],
    ['destination missing', (input) => ({ ...input, destination_number: '' })],
    ['destination null', (input) => ({ ...input, destination_number: null })],
    ['destination whitespace', (input) => ({ ...input, destination_number: '   ' })],
    ['hours unknown', (input) => ({ ...input, transfer_hours_known: false })],
    ['outside hours', (input) => ({ ...input, within_transfer_hours: false })],
    ['nobody available', (input) => ({ ...input, someone_available: false })],
  ];

  for (const [reason, expectedType] of eligible) {
    const base = allOpen(reason);
    for (const [label, mutate] of closedVariants) {
      const input = mutate(base);
      const decision = decideTransfer(input);
      assert.equal(decision.action, 'message_and_ticket', `${reason} / ${label} action`);
      assert.equal(decision.otherwise_ticket_type, expectedType, `${reason} / ${label} ticket type`);
      assert.ok(decision.reason.length > 0, `${reason} / ${label} reason`);
    }
    // Full default object (reason only) also refuses to transfer.
    const defaults = decideTransfer({ reason });
    assert.equal(defaults.action, 'message_and_ticket', `${reason} defaults action`);
    assert.equal(defaults.otherwise_ticket_type, expectedType, `${reason} defaults type`);
  }
});

test('7. decideTransfer transfers only with every gate open; large order needs confirmation; variables map consistently', () => {
  const eligible = ['asks_person', 'complaint', 'billing_delivery_warranty', 'unable_after_two_tries', 'large_contractor_order'];
  for (const reason of eligible) {
    const decision = decideTransfer({
      reason,
      transfers_enabled: true,
      destination_number: '+910000000000',
      transfer_hours_known: true,
      within_transfer_hours: true,
      someone_available: true,
      large_order_rule_confirmed: true,
    });
    assert.equal(decision.action, 'transfer', `${reason} transfers when all gates open`);
    assert.equal(decision.otherwise_ticket_type, null, `${reason} no fallback type on transfer`);
  }

  // Large/contractor order without client confirmation never transfers.
  for (const flag of [undefined, false]) {
    const input = {
      reason: 'large_contractor_order',
      transfers_enabled: true,
      destination_number: '+910000000000',
      transfer_hours_known: true,
      within_transfer_hours: true,
      someone_available: true,
    };
    if (flag !== undefined) input.large_order_rule_confirmed = flag;
    const decision = decideTransfer(input);
    assert.equal(decision.action, 'message_and_ticket', 'unconfirmed large order action');
    assert.equal(decision.otherwise_ticket_type, 'estimate_request', 'unconfirmed large order ticket');
    assert.equal(decision.reason, 'large_order_rule_not_confirmed');
  }

  // ticketDecisionFromVariables maps variables onto decideTicket consistently.
  const estimateVars = {
    call_intent: 'house_construction',
    estimate_required: 'yes',
    ticket_needed: 'yes',
    ticket_type: 'estimate_request',
    urgency: 'normal',
    sentiment: 'neutral',
  };
  assert.deepEqual(
    ticketDecisionFromVariables(estimateVars),
    decideTicket({
      call_intent: 'house_construction',
      estimate_required: 'yes',
      ticket_needed: 'yes',
      ticket_type: 'estimate_request',
      urgency: 'normal',
      sentiment: 'neutral',
    }),
  );
  assertCreate(ticketDecisionFromVariables(estimateVars), 'estimate_request', 'high', 'variables estimate');

  const complaintVars = {
    call_intent: 'complaint',
    ticket_needed: 'yes',
    ticket_type: 'complaint',
    urgency: 'high',
    sentiment: 'negative',
  };
  assertCreate(ticketDecisionFromVariables(complaintVars), 'complaint', 'urgent', 'variables complaint');

  assertNoTicket(
    ticketDecisionFromVariables({ call_intent: 'branch_info', ticket_needed: 'no' }),
    'variables address only',
  );

  assertCreate(
    ticketDecisionFromVariables({ call_intent: 'other', ticket_needed: 'yes', ticket_type: 'product_followup' }),
    'product_followup',
    'normal',
    'explicit ticket type fallback',
  );

  const mergeFromVars = ticketDecisionFromVariables(complaintVars, {
    existing_open_ticket_same_type: true,
    merge_enabled: true,
  });
  assert.equal(mergeFromVars.action, 'merge_event');
  assert.equal(mergeFromVars.ticket_needed, 'no');
  assert.equal(mergeFromVars.ticket_type, 'complaint');

  const unlistedFromFlags = ticketDecisionFromVariables(
    { call_intent: 'price_enquiry', ticket_needed: 'no' },
    { unlisted_or_unconfirmed: true },
  );
  assertCreate(unlistedFromFlags, 'product_followup', 'normal', 'unlisted flag');

  assertNoTicket(
    ticketDecisionFromVariables(
      { call_intent: 'price_enquiry', ticket_needed: 'yes', ticket_type: 'product_followup' },
      { price_listed_and_answered: true },
    ),
    'price listed flag overrides explicit ticket',
  );

  assertNoTicket(
    ticketDecisionFromVariables({}, { silent_or_abandoned: true }),
    'silent flag',
  );

  assertNoTicket(
    ticketDecisionFromVariables(
      { call_intent: 'complaint', ticket_needed: 'no', ticket_type: '' },
      { complaint_past_purchase: false },
    ),
    'complaint flag explicitly false',
  );
});

test('8. decision modules stay pure erasable TypeScript usable from Node and Deno', () => {
  for (const rel of ['supabase/functions/_shared/ticket-rules.ts', 'supabase/functions/_shared/transfer-rules.ts']) {
    const source = read(rel);
    assert.equal(/\bfrom\s+['"]node:/.test(source), false, `${rel} must not import node: builtins`);
    assert.equal(/\bprocess\.env\b/.test(source), false, `${rel} must not read process.env`);
    assert.equal(/\bDeno\.env\b/.test(source), false, `${rel} must not read Deno.env`);
    assert.equal(/^\s*(export\s+)?enum\s+/m.test(source), false, `${rel} must not use TS enums`);
    assert.equal(/^\s*(export\s+)?namespace\s+/m.test(source), false, `${rel} must not use namespaces`);
    assert.equal(/\bimport\s+.*\bfrom\b/.test(source), false, `${rel} has no imports`);
  }
});
