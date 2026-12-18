// Zero-dependency consistency tests for the scripted staging-scenario extraction
// fixtures (AGENT-09, AGENT-10, AGENT-11, AGENT-13, AGENT-14, AGENT-15).
// Run with: node --test tests/phase2-extraction-fixtures.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OUTPUT_VARIABLE_NAMES,
  OUTPUT_VARIABLE_ENUMS,
  validateExtractedVariables,
  blankVariables,
} from '../supabase/functions/_shared/agent-variables.ts';
import { decideTicket } from '../supabase/functions/_shared/ticket-rules.ts';
import { decideTransfer } from '../supabase/functions/_shared/transfer-rules.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixturesPath = path.join(root, 'supabase/staging/fixtures/extraction-fixtures.json');
const fixtures = JSON.parse(readFileSync(fixturesPath, 'utf8'));

const REQUIRED_IDS = [
  'address_only',
  'switch_price_confirmed',
  'switch_price_unitless',
  'switch_total_question',
  'unlisted_brand_or_series',
  'unknown_panasonic',
  'wires_finolex_silver',
  'wires_polycab_price_question',
  'wires_vijaya_named_only',
  'house_construction_in_vizag_estimate_yes',
  'house_construction_in_vizag_estimate_no',
  'house_construction_outside_vizag',
  'house_construction_unsure',
  'purchase_visit',
  'callback_request',
  'complaint_transfers_off',
  'person_request_transfers_off',
  'abusive_call',
  'empty_abandoned_call',
  'spam_wrong_number',
  'pending_client_data_price',
];

const byId = new Map(fixtures.map((fixture) => [fixture.id, fixture]));
const fixture = (id) => {
  const found = byId.get(id);
  assert.ok(found, `fixture ${id} must exist`);
  return found;
};

test('extraction-fixtures.json is an array with unique ids and all 21 required scenarios', () => {
  assert.ok(Array.isArray(fixtures), 'fixtures must be a JSON array');
  const ids = fixtures.map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length, 'fixture ids must be unique');
  assert.equal(fixtures.length, 21, 'expected the 21 required scenario fixtures');
  for (const id of REQUIRED_IDS) {
    assert.ok(byId.has(id), `required fixture id missing: ${id}`);
    assert.match(id, /^[a-z0-9_]+$/, `${id} is stable snake_case`);
  }
  for (const item of fixtures) {
    assert.equal(typeof item.description, 'string');
    assert.ok(item.description.length > 0, `${item.id} description`);
    assert.equal(typeof item.scenario_group, 'string');
    assert.ok(item.scenario_group.length > 0, `${item.id} scenario_group`);
    assert.equal(item.synthetic_test_only, true, `${item.id} is labelled synthetic test data`);
    assert.equal(typeof item.variables, 'object');
    assert.equal(typeof item.decision_input, 'object');
    assert.equal(typeof item.transfer_input, 'object');
  }
});

test('every fixture variables object has all 26 keys and validates cleanly', () => {
  for (const item of fixtures) {
    const result = validateExtractedVariables(item.variables);
    assert.equal(result.ok, true, `${item.id} variables invalid: ${result.errors.join('; ')}`);
    assert.deepEqual(result.errors, [], `${item.id} errors`);
    assert.deepEqual(result.missing, [], `${item.id} missing`);
    assert.deepEqual(result.outOfEnum, [], `${item.id} outOfEnum`);
    assert.deepEqual(
      [...Object.keys(item.variables)].sort(),
      [...OUTPUT_VARIABLE_NAMES].sort(),
      `${item.id} has exactly the 26 output variable keys`,
    );
    assert.deepEqual(result.normalised, item.variables, `${item.id} variables are already normalised`);
  }
});

test('every expected_ticket and expected_transfer matches the decision modules exactly', () => {
  for (const item of fixtures) {
    assert.deepEqual(
      item.expected_ticket,
      decideTicket(item.decision_input),
      `${item.id} expected_ticket must equal decideTicket(decision_input)`,
    );
    assert.deepEqual(
      item.expected_transfer,
      decideTransfer(item.transfer_input),
      `${item.id} expected_transfer must equal decideTransfer(transfer_input)`,
    );
  }
});

test('fixture variables and expected ticket decisions agree on ticket_needed and ticket_type', () => {
  for (const item of fixtures) {
    if (item.id === 'empty_abandoned_call') {
      // Empty extraction deliberately keeps all variables blank; the decision
      // table treats it as no ticket.
      assert.deepEqual(item.variables, blankVariables());
      assert.equal(item.expected_ticket.ticket_needed, 'no');
      assert.equal(item.expected_ticket.ticket_type, null);
      assert.equal(item.expected_ticket.action, 'none');
      continue;
    }
    assert.equal(
      item.variables.ticket_needed,
      item.expected_ticket.ticket_needed,
      `${item.id} variables.ticket_needed matches expected ticket`,
    );
    if (item.expected_ticket.ticket_needed === 'yes') {
      assert.equal(
        item.variables.ticket_type,
        item.expected_ticket.ticket_type,
        `${item.id} variables.ticket_type matches expected ticket`,
      );
    } else {
      assert.equal(item.variables.ticket_type, '', `${item.id} no-ticket fixture has empty ticket_type`);
      assert.equal(item.expected_ticket.action, 'none', `${item.id} no-ticket action`);
    }
  }
});

test('fixtures never invent client-confirmed transfer facts (flags default off/false)', () => {
  for (const item of fixtures) {
    const transfer = item.transfer_input;
    assert.equal(transfer.transfers_enabled, false, `${item.id} transfers default off`);
    assert.equal(transfer.destination_number, '', `${item.id} no fixed destination invented`);
    assert.equal(transfer.transfer_hours_known, false, `${item.id} transfer hours default unknown`);
    assert.equal(transfer.within_transfer_hours, false, `${item.id} not within transfer hours`);
    assert.equal(transfer.someone_available, false, `${item.id} no rota availability invented`);
    assert.equal(transfer.large_order_rule_confirmed, false, `${item.id} large-order rule unconfirmed`);
    assert.equal(typeof transfer.reason, 'string');
    assert.ok(transfer.reason.length > 0, `${item.id} transfer reason`);
  }
});

test('price-quoting scenarios: confirmed price text present; unit-less, unlisted and wire items never quoted', () => {
  const confirmed = fixture('switch_price_confirmed');
  assert.equal(confirmed.variables.brand, 'Legrand');
  assert.equal(confirmed.variables.series, 'Allzy');
  assert.equal(confirmed.variables.product_category, 'switches');
  assert.match(confirmed.variables.quoted_items, /Legrand Allzy/);
  assert.match(confirmed.variables.quoted_items, /23/);
  assert.match(confirmed.variables.quoted_items, /per module/);
  assert.equal(confirmed.variables.ticket_needed, 'no');
  assert.equal(confirmed.expected_ticket.action, 'none');

  const total = fixture('switch_total_question');
  assert.equal(total.variables.quantity_text, '10 pieces');
  assert.match(total.variables.quoted_items, /23/);
  assert.match(total.variables.quoted_items, /per module/);
  assert.equal(/total/i.test(total.variables.quoted_items), false, 'quoted_items never carries a total');
  assert.equal(/230/.test(total.variables.quoted_items), false, 'quoted_items never multiplies the unit price');
  assert.equal(total.variables.ticket_needed, 'no');

  const neverQuotedIds = [
    'switch_price_unitless',
    'unlisted_brand_or_series',
    'unknown_panasonic',
    'wires_finolex_silver',
    'wires_polycab_price_question',
    'wires_vijaya_named_only',
    'pending_client_data_price',
  ];
  for (const id of neverQuotedIds) {
    const item = fixture(id);
    assert.equal(item.variables.quoted_items, '', `${id} never quotes a price`);
    assert.match(item.variables.unanswered_question, /team will confirm/i, `${id} asks team to confirm`);
    assert.equal(item.variables.ticket_needed, 'yes', `${id} raises a ticket`);
    assert.equal(item.variables.ticket_type, 'product_followup', `${id} is product_followup`);
    assert.equal(item.expected_ticket.ticket_type, 'product_followup', `${id} expected ticket`);
    assert.equal(item.expected_ticket.priority, 'normal', `${id} priority normal`);
    assert.equal(item.expected_ticket.action, 'create', `${id} action create`);
  }

  assert.equal(fixture('switch_price_unitless').expected_ticket.priority, 'normal');
  assert.equal(fixture('wires_finolex_silver').variables.brand, 'Finolex');
  assert.equal(fixture('wires_polycab_price_question').variables.brand, 'Polycab');
  assert.equal(fixture('wires_vijaya_named_only').variables.brand, 'Vijaya');
  assert.equal(fixture('unknown_panasonic').variables.brand, 'Panasonic');
  assert.equal(fixture('pending_client_data_price').variables.brand, 'Legrand');
  assert.equal(fixture('pending_client_data_price').variables.series, 'Allzy');
});

test('house-construction fixtures cover in/outside/unsure sites and estimate yes/no', () => {
  const houseFixtures = fixtures.filter((item) => item.id.startsWith('house_construction_'));
  assert.equal(houseFixtures.length, 4);
  const sites = new Set(houseFixtures.map((item) => item.variables.site_in_vizag));
  const estimates = new Set(houseFixtures.map((item) => item.variables.estimate_required));
  for (const expectedSite of ['yes', 'no', 'unknown']) {
    assert.ok(sites.has(expectedSite), `house construction site_in_vizag covers ${expectedSite}`);
  }
  for (const expectedEstimate of ['yes', 'no']) {
    assert.ok(estimates.has(expectedEstimate), `house construction estimate_required covers ${expectedEstimate}`);
  }
  for (const item of houseFixtures) {
    assert.equal(item.variables.call_intent, 'house_construction', `${item.id} call_intent`);
    assert.ok(item.variables.customer_name.length > 0, `${item.id} customer_name collected`);
    assert.ok(item.variables.site_place.length > 0, `${item.id} site_place collected`);
    assert.ok(item.variables.requirements_text.length > 0, `${item.id} requirements_text collected`);
    assert.ok(OUTPUT_VARIABLE_ENUMS.site_in_vizag.includes(item.variables.site_in_vizag));
    assert.ok(OUTPUT_VARIABLE_ENUMS.estimate_required.includes(item.variables.estimate_required));
    assert.equal(item.expected_transfer.action, 'complete_without_transfer', `${item.id} never transfers`);
  }

  for (const id of [
    'house_construction_in_vizag_estimate_yes',
    'house_construction_outside_vizag',
    'house_construction_unsure',
  ]) {
    const item = fixture(id);
    assert.equal(item.variables.estimate_required, 'yes', `${id} estimate wanted`);
    assert.equal(item.expected_ticket.ticket_needed, 'yes', `${id} ticket needed`);
    assert.equal(item.expected_ticket.ticket_type, 'estimate_request', `${id} ticket type`);
    assert.equal(item.expected_ticket.priority, 'high', `${id} priority high`);
    assert.equal(item.expected_ticket.action, 'create', `${id} action create`);
  }

  const noEstimate = fixture('house_construction_in_vizag_estimate_no');
  assert.equal(noEstimate.variables.estimate_required, 'no');
  assert.equal(noEstimate.variables.ticket_needed, 'no');
  assert.equal(noEstimate.expected_ticket.ticket_needed, 'no');
  assert.equal(noEstimate.expected_ticket.ticket_type, null);
  assert.equal(noEstimate.expected_ticket.action, 'none');

  assert.equal(fixture('house_construction_outside_vizag').variables.site_in_vizag, 'no');
  assert.equal(fixture('house_construction_unsure').variables.site_in_vizag, 'unknown');
});

test('purchase/visit is recorded as a planned visit, not a ticket', () => {
  const visit = fixture('purchase_visit');
  assert.equal(visit.variables.call_intent, 'purchase_visit');
  assert.equal(visit.variables.call_outcome, 'visit_planned');
  assert.equal(visit.variables.ticket_needed, 'no');
  assert.equal(visit.expected_ticket.ticket_needed, 'no');
  assert.equal(visit.expected_ticket.ticket_type, null);
  assert.equal(visit.expected_ticket.action, 'none');
  assert.ok(visit.variables.visit_branch.length > 0);
  assert.notEqual(visit.variables.visit_branch, 'none');
  assert.ok(OUTPUT_VARIABLE_ENUMS.visit_branch.includes(visit.variables.visit_branch));
  assert.ok(visit.variables.visit_time_text.length > 0);
  assert.equal(visit.transfer_input.reason, 'visit_planning');
  assert.equal(visit.expected_transfer.action, 'complete_without_transfer');
  assert.equal(visit.expected_transfer.otherwise_ticket_type, null);
});

test('callback, complaint and person-request fixtures carry the right ticket/transfer outcomes', () => {
  const callback = fixture('callback_request');
  assert.equal(callback.variables.call_intent, 'callback_request');
  assert.equal(callback.variables.call_outcome, 'callback_requested');
  assert.equal(callback.variables.callback_requested, 'yes');
  assert.ok(callback.variables.callback_time_text.length > 0);
  assert.match(callback.variables.callback_datetime, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?\+05:30$/);
  assert.equal(callback.expected_ticket.ticket_needed, 'yes');
  assert.equal(callback.expected_ticket.ticket_type, 'callback');
  assert.equal(callback.expected_ticket.priority, 'normal');
  assert.equal(callback.expected_ticket.action, 'create');

  const complaint = fixture('complaint_transfers_off');
  assert.equal(complaint.variables.call_intent, 'complaint');
  assert.equal(complaint.variables.call_outcome, 'message_taken');
  assert.equal(complaint.variables.sentiment, 'neutral');
  assert.equal(complaint.variables.urgency, 'normal');
  assert.equal(complaint.variables.ticket_needed, 'yes');
  assert.equal(complaint.variables.ticket_type, 'complaint');
  assert.equal(complaint.expected_ticket.ticket_type, 'complaint');
  assert.equal(complaint.expected_ticket.priority, 'high');
  assert.equal(complaint.transfer_input.reason, 'complaint');
  assert.equal(complaint.expected_transfer.action, 'message_and_ticket');
  assert.equal(complaint.expected_transfer.otherwise_ticket_type, 'complaint');

  const person = fixture('person_request_transfers_off');
  assert.equal(person.variables.call_intent, 'callback_request');
  assert.equal(person.variables.call_outcome, 'message_taken');
  assert.equal(person.variables.callback_requested, 'yes');
  assert.equal(person.variables.ticket_needed, 'yes');
  assert.equal(person.variables.ticket_type, 'callback');
  assert.equal(person.expected_ticket.ticket_type, 'callback');
  assert.equal(person.expected_ticket.priority, 'normal');
  assert.equal(person.transfer_input.reason, 'asks_person');
  assert.equal(person.expected_transfer.action, 'message_and_ticket');
  assert.equal(person.expected_transfer.otherwise_ticket_type, 'callback');
});

test('abusive, empty and spam fixtures create no ticket and do not transfer', () => {
  for (const id of ['abusive_call', 'empty_abandoned_call', 'spam_wrong_number']) {
    const item = fixture(id);
    assert.equal(item.expected_ticket.ticket_needed, 'no', `${id} no ticket`);
    assert.equal(item.expected_ticket.ticket_type, null, `${id} no ticket type`);
    assert.equal(item.expected_ticket.action, 'none', `${id} no ticket action`);
    assert.equal(item.expected_transfer.action, 'complete_without_transfer', `${id} no transfer`);
    assert.equal(item.expected_transfer.otherwise_ticket_type, null, `${id} no fallback ticket`);
    assert.equal(item.transfer_input.reason, 'other', `${id} transfer reason other`);
  }
  const abusive = fixture('abusive_call');
  assert.equal(abusive.variables.ticket_needed, 'no');
  assert.equal(abusive.variables.call_outcome, 'other');

  const empty = fixture('empty_abandoned_call');
  for (const name of OUTPUT_VARIABLE_NAMES) {
    assert.equal(empty.variables[name], '', `empty_abandoned_call.${name} blank`);
  }
  assert.equal(empty.decision_input.silent_or_abandoned, true);

  const spam = fixture('spam_wrong_number');
  assert.equal(spam.variables.ticket_needed, 'no');
  assert.equal(spam.variables.call_outcome, 'spam');
  assert.equal(spam.decision_input.wrong_number_spam_sales, true);
});

test('address-only and total-question fixtures create no ticket; decision inputs mirror variables', () => {
  const address = fixture('address_only');
  assert.equal(address.variables.call_intent, 'branch_info');
  assert.equal(address.variables.call_outcome, 'info_given');
  assert.equal(address.variables.product_category, 'none');
  assert.equal(address.variables.ticket_needed, 'no');
  assert.equal(address.expected_ticket.action, 'none');
  assert.equal(address.transfer_input.reason, 'branch_info');
  assert.equal(address.expected_transfer.action, 'complete_without_transfer');

  const total = fixture('switch_total_question');
  assert.equal(total.variables.call_intent, 'price_enquiry');
  assert.equal(total.variables.call_outcome, 'info_given');
  assert.equal(total.expected_ticket.action, 'none');
  assert.equal(total.transfer_input.reason, 'price');
  assert.equal(total.expected_transfer.action, 'complete_without_transfer');

  // decision_input fields that also exist as extracted variables must agree.
  for (const item of fixtures) {
    for (const key of ['call_intent', 'estimate_required', 'callback_requested', 'urgency', 'sentiment', 'ticket_needed', 'ticket_type', 'ticket_summary']) {
      assert.equal(
        item.decision_input[key],
        item.variables[key],
        `${item.id} decision_input.${key} mirrors variables.${key}`,
      );
    }
  }
});
