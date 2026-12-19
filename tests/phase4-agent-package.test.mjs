// Zero-dependency static/schema tests for the Phase 4 agent package under
// supabase/agent/phase4/ (Phase 4, Plan 04-03: LIVE-01, LIVE-03, CALLER-04,
// OPS-05, LIVE-07). Run with: node --test tests/phase4-agent-package.test.mjs
//
// Reads the JSON package files, the shared agent-variables/tool-request
// modules and the existing Phase 2 staging package (read-only proof that it
// stays untouched). No network, database, credentials or env-file reads.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OUTPUT_VARIABLE_NAMES,
  OUTPUT_VARIABLE_SPECS,
} from '../supabase/functions/_shared/agent-variables.ts';
import { CALM_FAILURE_REPLY, TOOL_NAME } from '../supabase/functions/_shared/tool-request.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));
const clone = (value) => JSON.parse(JSON.stringify(value));

const PACKAGE_DIR = 'supabase/agent/phase4';
const PACKAGE = {
  tool: `${PACKAGE_DIR}/tool-config.json`,
  hook: `${PACKAGE_DIR}/hook-config.json`,
  versions: `${PACKAGE_DIR}/versions.json`,
  launch: `${PACKAGE_DIR}/expected-launch-config.json`,
  probe: `${PACKAGE_DIR}/expected-hook-probe-config.json`,
};
const EXPECTED_TOOL_URL =
  'https://<project-ref>.supabase.co/functions/v1/live-call/tool-create-ticket';
const EXPECTED_HOOK_URL =
  'https://<project-ref>.supabase.co/functions/v1/live-call/caller-context';
const EXPECTED_HOOK_VARIABLES = [
  'caller_name',
  'caller_known',
  'language',
  'previous_summary',
  'open_ticket',
  'business_status',
  'transfer_available',
  'transfer_number',
  'is_blocked',
];
const NAGARAJ_EXTRA_VARIABLES = [
  'ticket_number',
  'products_requested',
  'construction_type',
  'caller_location',
  'purchase_mode',
  'whatsapp_status',
];
const SECRET_SHAPES = [
  /sk_[A-Za-z0-9]{10,}/,
  /whsec_[A-Za-z0-9]{10,}/,
  /Bearer [A-Za-z0-9._-]{10,}/,
];

function versionSlotState(version) {
  if (version === null || typeof version !== 'object' || Array.isArray(version)) {
    return 'invalid';
  }
  const pending =
    version.status === 'pending-commit' &&
    version.sarvam_app_version === null &&
    version.committed_at === null;
  const committed =
    version.status === 'committed' &&
    Number.isInteger(version.sarvam_app_version) &&
    version.sarvam_app_version > 0 &&
    typeof version.committed_at === 'string' &&
    version.committed_at.trim() !== '';
  if (pending && !committed) return 'pending';
  if (committed && !pending) return 'committed';
  return 'invalid';
}

// ---------------------------------------------------------------------------
// tool-config.json
// ---------------------------------------------------------------------------

test('1. tool-config.json defines create_ticket as the only live API tool with safe auth, Max wait and calm fallback', () => {
  const config = readJson(PACKAGE.tool);
  assert.deepEqual(Object.keys(config).sort(), [
    'auth',
    'body_fields',
    'call_context',
    'enabled',
    'if_it_fails',
    'max_wait_ms',
    'method',
    'notes',
    'only_allowed_live_tool',
    'prompt_instruction',
    'save_reply_into_variable',
    'tool_name',
    'type',
    'url',
  ]);
  assert.equal(config.tool_name, 'create_ticket');
  assert.equal(config.tool_name, TOOL_NAME);
  assert.equal(config.type, 'api');
  assert.equal(config.enabled, true);
  assert.equal(config.method, 'POST');
  assert.equal(config.only_allowed_live_tool, true);
  assert.equal(Array.isArray(config.tools), false);
  assert.equal(Array.isArray(config.custom_tools), false);

  assert.equal(config.url, EXPECTED_TOOL_URL);
  assert.match(
    config.url,
    /^https:\/\/[^/]+\.supabase\.co\/functions\/v1\/live-call\/tool-create-ticket$/,
  );
  assert.ok(!config.url.includes('?'), 'tool URL has no query string');
  assert.ok(!config.url.includes('#'), 'tool URL has no hash fragment');

  assert.deepEqual(Object.keys(config.auth).sort(), [
    'header_name',
    'secret_env',
    'type',
    'value_location',
  ]);
  assert.equal(config.auth.type, 'api_key');
  assert.equal(config.auth.header_name, 'x-tool-secret');
  assert.equal(config.auth.secret_env, 'TOOL_SECRET');
  assert.ok(config.auth.value_location.includes('never inline'));
  for (const forbiddenKey of ['secret', 'value', 'secret_value', 'api_key', 'password', 'token']) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(config.auth, forbiddenKey),
      false,
      `tool auth must not carry ${forbiddenKey}`,
    );
  }

  assert.equal(config.max_wait_ms, 3000);
  assert.ok(config.max_wait_ms <= 3000 && config.max_wait_ms > 0);
  assert.equal(config.if_it_fails, CALM_FAILURE_REPLY);
  assert.ok(config.if_it_fails.includes('I have noted your request, the team will contact you.'));
  assert.equal(config.save_reply_into_variable, 'ticket_number');

  assert.deepEqual(config.call_context, {
    interaction_id: 'Interaction ID',
    caller_number: 'User Identifier',
  });

  const expectedFields = [
    'interaction_id',
    'caller_number',
    'ticket_type',
    'summary',
    'priority',
    'call_intent',
    'urgency',
    'sentiment',
    'customer_name',
    'site_place',
    'site_in_vizag',
    'estimate_required',
    'requirements_text',
    'product_category',
    'brand',
    'series',
    'quantity_text',
    'callback_time_text',
    'unanswered_question',
  ];
  assert.deepEqual([...config.body_fields].sort(), [...expectedFields].sort());
  assert.equal(new Set(config.body_fields).size, config.body_fields.length);
  assert.ok(!config.body_fields.includes('ticket_number'));
  assert.ok(!config.body_fields.includes('password'));
  assert.ok(!config.body_fields.includes('secret'));

  assert.ok(config.prompt_instruction.includes('Say a short line first before calling create_ticket'));
  assert.ok(config.prompt_instruction.includes('Call create_ticket only when the ticket decision table'));
  assert.ok(config.prompt_instruction.includes('Repeat back only the ticket number the tool returns'));
  assert.ok(config.prompt_instruction.includes('If the tool fails or returns no ticket number'));
  assert.ok(config.prompt_instruction.includes(CALM_FAILURE_REPLY));

  assert.deepEqual(config.notes, [
    'create_ticket is the only mid-call API tool',
    'no branch/price lookup tool',
    'no callback tool',
    'no on-end hook',
  ]);
});

// ---------------------------------------------------------------------------
// hook-config.json
// ---------------------------------------------------------------------------

test('2. hook-config.json describes the off/lite/full on_start nine-variable shell with no on-end hook or secret value', () => {
  const config = readJson(PACKAGE.hook);
  assert.deepEqual(Object.keys(config).sort(), [
    'auth',
    'default_mode',
    'endpoint_mode_env',
    'hook_timing',
    'launch_attached',
    'method',
    'modes',
    'no_on_end_hook',
    'on_end_hook',
    'probe_attached',
    'response_schema_note',
    'rules',
    'transfer_config',
    'url',
    'variables',
  ]);
  assert.equal(config.hook_timing, 'on_start');
  assert.equal(config.method, 'POST');
  assert.equal(config.url, EXPECTED_HOOK_URL);
  assert.match(
    config.url,
    /^https:\/\/[^/]+\.supabase\.co\/functions\/v1\/live-call\/caller-context$/,
  );
  assert.ok(!config.url.includes('?'));
  assert.ok(!config.url.includes('#'));
  assert.equal(config.auth.type, 'api_key');
  assert.equal(config.auth.header_name, 'x-tool-secret');
  assert.equal(config.auth.secret_env, 'TOOL_SECRET');
  for (const forbiddenKey of ['secret', 'value', 'secret_value', 'api_key', 'password', 'token']) {
    assert.equal(Object.prototype.hasOwnProperty.call(config.auth, forbiddenKey), false);
  }
  assert.deepEqual(config.variables, EXPECTED_HOOK_VARIABLES);
  assert.deepEqual(config.modes, ['off', 'lite', 'full']);
  assert.equal(config.endpoint_mode_env, 'START_HOOK_MODE');
  assert.equal(config.default_mode, 'off');
  assert.equal(config.launch_attached, false);
  assert.equal(config.probe_attached, true);
  assert.equal(config.on_end_hook, null);
  assert.equal(config.transfer_config, null);
  assert.equal(config.no_on_end_hook, true);
  assert.equal(config.hook_timing === 'on_end', false);

  const rulesText = config.rules.join('\n');
  assert.ok(rulesText.includes('Use caller_name only when non-empty'));
  assert.ok(rulesText.includes('Use language only for the first sentence'));
  assert.ok(rulesText.includes('never state hours'));
  assert.ok(rulesText.includes('transfers are ON'));
  assert.ok(rulesText.includes('If is_blocked is yes, politely end the call'));
  assert.ok(rulesText.includes('still logged by the post-call webhook'));
  assert.match(config.response_schema_note, /UNVERIFIED/);
  assert.match(config.response_schema_note, /PU-06/);
  assert.match(config.response_schema_note, /timed/);
  assert.match(config.response_schema_note, /greeting delay/);
});

// ---------------------------------------------------------------------------
// versions.json
// ---------------------------------------------------------------------------

test('3. versions.json records baseline app_version 3, flagged deviations and exactly two honestly pending slots', () => {
  const ledger = readJson(PACKAGE.versions);
  assert.equal(ledger.agent_key, 'phase4-staging');
  assert.equal(ledger.sarvam_app_id, 'AI-Inbound--c6b96606-9b6e');
  assert.equal(ledger.launch_version, 'launch-ticket-tool-hook-off');
  assert.equal(ledger.no_on_end_hook, true);
  assert.equal('on_end_hook' in ledger, false);
  assert.equal('onEndHook' in ledger, false);

  const baseline = ledger.baseline_hosted_version;
  assert.equal(baseline.app_version, 3);
  assert.equal(baseline.status, 'observed-hosted-2026-12-19');
  assert.ok(baseline.prompt.includes('Nagaraj prompt retained'));
  assert.ok(baseline.prompt.includes('no AI disclosure'));
  assert.ok(baseline.prompt.includes('no recording disclosure'));
  assert.ok(baseline.output_variables.includes('exact 26'));
  assert.ok(baseline.tools.includes('no custom/API tools'));
  assert.ok(baseline.hooks.includes('null'));
  assert.equal(baseline.transfer, null);
  assert.ok(Array.isArray(baseline.flagged_deviations));
  assert.ok(baseline.flagged_deviations.length > 0);
  const deviationsText = baseline.flagged_deviations.join('\n').toLowerCase();
  assert.ok(deviationsText.includes('ai disclosure'));
  assert.ok(deviationsText.includes('recording disclosure'));
  assert.ok(deviationsText.includes('unconfirmed'));
  assert.ok(deviationsText.includes('sign-off'));

  assert.equal(Array.isArray(ledger.versions), true);
  assert.equal(ledger.versions.length, 2);
  assert.deepEqual(
    ledger.versions.map((entry) => entry.id),
    ['launch-ticket-tool-hook-off', 'probe-ticket-tool-hook-on'],
  );

  const [launchVersion, probeVersion] = ledger.versions;
  assert.equal(launchVersion.is_launch, true);
  assert.equal(launchVersion.hook_attached, false);
  assert.equal(launchVersion.hook_mode, 'off');
  assert.equal(launchVersion.ticket_tool, 'create_ticket');
  assert.equal(launchVersion.tool_attached, true);
  assert.equal(launchVersion.tool_config, PACKAGE.tool);
  assert.equal(launchVersion.hook_config, null);
  assert.ok(launchVersion.prompt_policy.includes('Nagaraj prompt unchanged'));
  assert.ok(launchVersion.prompt_policy.includes('approved minimal tool-use instruction overlay'));
  assert.ok(launchVersion.prompt_policy.includes('do not silently rewrite or revert'));

  assert.equal(probeVersion.is_launch, false);
  assert.equal(probeVersion.hook_attached, true);
  assert.equal(probeVersion.hook_mode, 'attached');
  assert.equal(probeVersion.ticket_tool, 'create_ticket');
  assert.equal(probeVersion.tool_attached, true);
  assert.equal(probeVersion.requires_hook_timing_probe, true);
  assert.equal(probeVersion.hook_config, PACKAGE.hook);

  assert.equal(ledger.versions.filter((entry) => entry.is_launch === true).length, 1);
  const launchEntry = ledger.versions.find((entry) => entry.is_launch === true);
  assert.equal(launchEntry.hook_mode, 'off');
  assert.equal(launchEntry.hook_attached, false);

  for (const version of ledger.versions) {
    assert.equal('on_end_hook' in version, false, 'no on_end_hook key in a version slot');
    assert.equal('onEndHook' in version, false, 'no onEndHook key in a version slot');
    assert.ok(
      ['pending', 'committed'].includes(versionSlotState(version)),
      `version ${version.id} must be exactly pending or committed`,
    );
  }
});

test('4. version slot state accepts only clean pending or committed states and rejects mixed/placeholder values', () => {
  const pending = {
    id: 'x',
    status: 'pending-commit',
    sarvam_app_version: null,
    committed_at: null,
  };
  const committed = {
    id: 'x',
    status: 'committed',
    sarvam_app_version: 4,
    committed_at: '2026-12-19T12:00:00Z',
  };
  assert.equal(versionSlotState(pending), 'pending');
  assert.equal(versionSlotState(committed), 'committed');

  for (const invalid of [
    null,
    [],
    { ...pending, status: 'committed' },
    { ...pending, sarvam_app_version: 3 },
    { ...pending, committed_at: '2026-12-19T12:00:00Z' },
    { ...committed, sarvam_app_version: null },
    { ...committed, sarvam_app_version: '3' },
    { ...committed, sarvam_app_version: 0 },
    { ...committed, sarvam_app_version: 3.5 },
    { ...committed, committed_at: '' },
    { ...committed, committed_at: '   ' },
    { ...committed, committed_at: null },
    { ...committed, status: 'pending-commit' },
    { ...committed, status: 'committed-ish' },
    { ...committed, sarvam_app_version: undefined },
  ]) {
    assert.equal(
      versionSlotState(invalid),
      'invalid',
      `expected invalid version slot: ${JSON.stringify(invalid)}`,
    );
  }

  // Fresh pending clones of the real package slots still validate as pending
  // or committed (supporting the Plan 04-04 checkpoint update).
  const ledger = readJson(PACKAGE.versions);
  for (const version of ledger.versions) {
    const pendingClone = { ...clone(version), status: 'pending-commit', sarvam_app_version: null, committed_at: null };
    assert.equal(versionSlotState(pendingClone), 'pending');
    const committedClone = {
      ...clone(version),
      status: 'committed',
      sarvam_app_version: 4,
      committed_at: '2026-12-19T12:00:00Z',
    };
    assert.equal(versionSlotState(committedClone), 'committed');
  }
});

// ---------------------------------------------------------------------------
// expected launch and hook-probe snapshots
// ---------------------------------------------------------------------------

test('5. expected snapshots are labelled local contracts with exact 26 output variables and only create_ticket', () => {
  const toolConfig = readJson(PACKAGE.tool);
  const hookConfig = readJson(PACKAGE.hook);
  assert.deepEqual(OUTPUT_VARIABLE_NAMES, OUTPUT_VARIABLE_SPECS.map((spec) => spec.name));
  assert.equal(OUTPUT_VARIABLE_NAMES.length, 26);

  for (const [rel, expectedProfile, expectedVersionId] of [
    [PACKAGE.launch, 'launch_hook_off', 'launch-ticket-tool-hook-off'],
    [PACKAGE.probe, 'hook_probe', 'probe-ticket-tool-hook-on'],
  ]) {
    const snapshot = readJson(rel);
    assert.equal(snapshot.snapshot_kind, 'expected_contract_not_hosted_observation');
    assert.ok(snapshot.snapshot_kind.includes('expected_contract'));
    assert.ok(snapshot.snapshot_kind.includes('not_hosted_observation'));
    assert.equal(snapshot.profile, expectedProfile);
    assert.equal(snapshot.version_id, expectedVersionId);
    assert.equal(snapshot.agent_id, 'AI-Inbound--c6b96606-9b6e');
    assert.equal(snapshot.app_version, null);
    assert.equal('onEndHook' in snapshot, false);

    assert.deepEqual(snapshot.output_variables, OUTPUT_VARIABLE_NAMES);
    assert.equal(snapshot.output_variables.length, 26);
    for (const extra of NAGARAJ_EXTRA_VARIABLES) {
      assert.ok(
        !snapshot.output_variables.includes(extra),
        `${rel} must not include extra variable ${extra}`,
      );
    }

    assert.deepEqual(snapshot.built_in_tools, {
      end_interaction: true,
      handle_voicemail: true,
      change_output_language: true,
      query_knowledge_base: false,
      call_transfer: false,
    });

    assert.equal(Array.isArray(snapshot.custom_tools), true);
    assert.equal(snapshot.custom_tools.length, 1);
    const tool = snapshot.custom_tools[0];
    assert.deepEqual(Object.keys(tool).sort(), [
      'auth',
      'enabled',
      'if_it_fails',
      'max_wait_ms',
      'method',
      'name',
      'save_reply_into_variable',
      'type',
      'url',
    ]);
    assert.equal(tool.name, 'create_ticket');
    assert.equal(tool.name, toolConfig.tool_name);
    assert.equal(tool.type, 'api');
    assert.equal(tool.enabled, true);
    assert.equal(tool.method, toolConfig.method);
    assert.equal(tool.url, toolConfig.url);
    assert.equal(tool.auth.type, toolConfig.auth.type);
    assert.equal(tool.auth.header_name, toolConfig.auth.header_name);
    assert.equal(tool.max_wait_ms, toolConfig.max_wait_ms);
    assert.equal(tool.max_wait_ms, 3000);
    assert.equal(tool.if_it_fails, toolConfig.if_it_fails);
    assert.equal(tool.if_it_fails, CALM_FAILURE_REPLY);
    assert.equal(tool.save_reply_into_variable, toolConfig.save_reply_into_variable);
    assert.equal(tool.save_reply_into_variable, 'ticket_number');
    assert.deepEqual(Object.keys(tool.auth).sort(), ['header_name', 'type']);
    for (const forbiddenKey of ['secret', 'secret_value', 'value', 'api_key', 'password', 'token', 'bearer']) {
      assert.equal(Object.prototype.hasOwnProperty.call(tool.auth, forbiddenKey), false);
    }

    assert.equal(snapshot.on_end_hook, null);
    assert.equal(snapshot.transfer, null);
  }

  const launchSnapshot = readJson(PACKAGE.launch);
  assert.equal(launchSnapshot.start_hook, null);

  const probeSnapshot = readJson(PACKAGE.probe);
  const hook = probeSnapshot.start_hook;
  assert.deepEqual(Object.keys(hook).sort(), [
    'attached',
    'auth',
    'method',
    'timing',
    'url',
    'variables',
  ]);
  assert.equal(hook.attached, true);
  assert.equal(hook.timing, 'on_start');
  assert.equal(hook.method, 'POST');
  assert.equal(hook.url, hookConfig.url);
  assert.equal(hook.auth.type, hookConfig.auth.type);
  assert.equal(hook.auth.header_name, hookConfig.auth.header_name);
  assert.deepEqual(hook.variables, EXPECTED_HOOK_VARIABLES);
  assert.deepEqual(hook.variables, hookConfig.variables);
  assert.equal(hook.variables.length, 9);
});

test('6. Phase 4 package files contain no secret-shaped literals, no .env references and no placeholder markers', () => {
  const files = readdirSync(path.join(root, PACKAGE_DIR)).sort();
  for (const expected of [
    'expected-hook-probe-config.json',
    'expected-launch-config.json',
    'hook-config.json',
    'tool-config.json',
    'versions.json',
  ]) {
    assert.ok(files.includes(expected), `expected package file ${expected}`);
  }
  for (const file of files) {
    const rel = `${PACKAGE_DIR}/${file}`;
    const text = read(rel);
    JSON.parse(text);
    for (const pattern of SECRET_SHAPES) {
      assert.doesNotMatch(text, pattern, `${rel} must not contain a secret-shaped literal`);
    }
    assert.ok(!text.includes('.env.local'), `${rel} must not reference .env.local`);
    assert.ok(!/\bTBD\b/.test(text), `${rel} must not contain TBD`);
    assert.ok(!/\bTODO\b/.test(text), `${rel} must not contain TODO`);
  }
});

// ---------------------------------------------------------------------------
// Phase 2 staging package untouched
// ---------------------------------------------------------------------------

test('7. Phase 2 staging package files still exist and keep their two-slot hook-off/hook-on contract', () => {
  for (const rel of [
    'supabase/agent/staging/staging-config.json',
    'supabase/agent/staging/versions.json',
    'supabase/agent/staging/generated/output-variables.json',
    'supabase/agent/staging/generated/agent-instructions-v1-hook-off.md',
    'supabase/agent/staging/generated/agent-instructions-v2-hook-on.md',
    'supabase/agent/staging/generated/knowledge-block-v1.md',
    'supabase/agent/staging/generated/package-manifest.json',
  ]) {
    assert.ok(existsSync(path.join(root, rel)), `Phase 2 staging file must still exist: ${rel}`);
  }
  const stagingVersions = readJson('supabase/agent/staging/versions.json');
  assert.deepEqual(
    stagingVersions.versions.map((entry) => entry.id),
    ['v1-hook-off', 'v2-hook-on'],
  );
  const stagingConfig = readJson('supabase/agent/staging/staging-config.json');
  assert.equal(stagingConfig.ticket_tool, 'not_installed');
});
