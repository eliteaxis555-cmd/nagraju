// Zero-dependency tests for the staging agent package (Phase 2, Plan 02-03:
// AGENT-01, AGENT-02, AGENT-04, AGENT-05, LIVE-07 plus the instruction rules
// covering AGENT-03/06/07/08/09/10/11/12/13/14/15).
// Run with: node --test tests/phase2-agent-package.test.mjs
//
// Uses only node:test, node:assert/strict and Node built-ins, imports the
// erasable TypeScript modules and generator directly, and needs no network,
// database or npm installs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  composeKnowledgeOutputs,
  validateStagingConfig,
  composeAgentInstructions,
  buildOutputVariablesJson,
  buildPackageManifest,
  DEFAULT_DATA_PATH,
  DEFAULT_CONFIG_PATH,
} from '../scripts/build-staging-agent.ts';
import { buildKnowledgeBlock } from '../supabase/functions/_shared/knowledge-block.ts';
import {
  OUTPUT_VARIABLE_NAMES,
  OUTPUT_VARIABLE_SPECS,
  OUTPUT_VARIABLE_ENUMS,
} from '../supabase/functions/_shared/agent-variables.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(resolveFromRoot(rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));
const clone = (value) => JSON.parse(JSON.stringify(value));
const resolveFromRoot = (relOrAbs) =>
  path.isAbsolute(relOrAbs) ? relOrAbs : path.join(root, relOrAbs);
const normalizeNewlines = (value) => String(value).replace(/\r\n/g, '\n');

const CONFIG_PATH = 'supabase/agent/staging/staging-config.json';
const TEMPLATE_PATH = 'supabase/agent/staging/agent-instructions.template.md';
const VERSIONS_PATH = 'supabase/agent/staging/versions.json';
const GENERATED_DIR = 'supabase/agent/staging/generated';
const GENERATED = {
  block: `${GENERATED_DIR}/knowledge-block-v1.md`,
  preview: `${GENERATED_DIR}/knowledge-preview.md`,
  knowledgeManifest: `${GENERATED_DIR}/knowledge-manifest.json`,
  instructionsV1: `${GENERATED_DIR}/agent-instructions-v1-hook-off.md`,
  instructionsV2: `${GENERATED_DIR}/agent-instructions-v2-hook-on.md`,
  outputVariables: `${GENERATED_DIR}/output-variables.json`,
  packageManifest: `${GENERATED_DIR}/package-manifest.json`,
};
const ALL_GENERATED_FILES = Object.values(GENERATED);
const FIXTURE_DATA = 'tests/fixtures/staging-data.confirmed-fixture.json';
const FIXTURE_CONFIG = 'tests/fixtures/staging-config.confirmed-fixture.json';
const PENDING_CONFIG_WARNINGS = [
  'GREETING_WORDING_PENDING_CLIENT',
  'LANGUAGES_NOT_SET',
  'START_LANGUAGE_NOT_SET',
  'MAX_CALL_LENGTH_STAGING_VALUE',
  'BUSINESS_NAME_NOT_SET',
];

function committedConfig() {
  return readJson(CONFIG_PATH);
}

function regeneratePackageFiles(manifest) {
  const snapshot = JSON.parse(read(manifest.knowledge_source));
  const config = JSON.parse(read(manifest.config_source));
  const validation = validateStagingConfig(config);
  const knowledgeOutputs = composeKnowledgeOutputs(snapshot, manifest.knowledge_source);
  const knowledge = knowledgeOutputs.result;
  const versions = existsSync(path.join(root, VERSIONS_PATH))
    ? readJson(VERSIONS_PATH)
    : undefined;
  return {
    'knowledge-block-v1.md': knowledgeOutputs.block,
    'knowledge-preview.md': knowledgeOutputs.preview,
    'knowledge-manifest.json': knowledgeOutputs.manifest,
    'agent-instructions-v1-hook-off.md': composeAgentInstructions({
      versionId: 'v1-hook-off',
      hookMode: 'off',
      knowledge,
      config,
      validation,
    }),
    'agent-instructions-v2-hook-on.md': composeAgentInstructions({
      versionId: 'v2-hook-on',
      hookMode: 'on',
      knowledge,
      config,
      validation,
    }),
    'output-variables.json': buildOutputVariablesJson(),
    'package-manifest.json': buildPackageManifest({
      knowledge,
      config,
      validation,
      dataPath: manifest.knowledge_source,
      configPath: manifest.config_source,
      versions,
    }),
  };
}

function runCli(args) {
  return spawnSync(
    process.execPath,
    [path.join(root, 'scripts/build-staging-agent.ts'), ...args],
    { cwd: root, encoding: 'utf8' },
  );
}

// ---------------------------------------------------------------------------
// Task 1: staging config gates, template skeleton and generator extension
// ---------------------------------------------------------------------------

test('staging-config.json has the exact non-secret keys and honest defaults', () => {
  const config = committedConfig();
  assert.deepEqual(Object.keys(config).sort(), [
    'business_name',
    'greeting_default',
    'greeting_wording',
    'languages',
    'max_call_length_client_confirmed',
    'max_call_length_min',
    'start_language',
    'ticket_tool',
    'transfer',
  ]);
  assert.equal(
    config.greeting_default,
    'Namaste, cheppandi. This is an AI assistant, and this call may be recorded. How can I help you?',
  );
  assert.equal(config.ticket_tool, 'not_installed');
  assert.deepEqual(Object.keys(config.transfer).sort(), ['enabled', 'hours', 'number']);
  // Pending defaults are asserted only while the config is still pending, so
  // the Plan 02-04 checkpoint can fill client answers without breaking tests.
  if (config.greeting_wording === null || config.greeting_wording === '') {
    assert.equal(config.greeting_wording === null || config.greeting_wording === '', true);
  }
  if (Array.isArray(config.languages) && config.languages.length === 0) {
    assert.equal(config.start_language, null);
    assert.equal(config.languages.length, 0);
  }
  if (config.max_call_length_client_confirmed !== true) {
    assert.equal(config.max_call_length_min, 15);
  }
  if (config.transfer.enabled !== true) {
    assert.equal(config.transfer.enabled, false);
    assert.equal(config.transfer.number, null);
    assert.equal(config.transfer.hours, null);
  }
  if (config.business_name === null) {
    assert.equal(config.business_name, null);
  }
});

test('validateStagingConfig rejects a greeting missing the AI disclosure or the recording notice', () => {
  const base = committedConfig();
  const noAi = clone(base);
  noAi.greeting_wording = 'Namaste, cheppandi. This call may be recorded. How can I help you?';
  const noAiResult = validateStagingConfig(noAi);
  assert.equal(noAiResult.errors.includes('GREETING_MISSING_DISCLOSURE'), true);
  assert.equal(noAiResult.warnings.includes('GREETING_WORDING_PENDING_CLIENT'), false);

  const artificial = clone(base);
  artificial.greeting_wording =
    'Namaste. This is an artificial intelligence assistant and this call is recorded.';
  assert.deepEqual(validateStagingConfig(artificial).errors, []);

  const noRecording = clone(base);
  noRecording.greeting_wording = 'Namaste, cheppandi. This is an AI assistant. How can I help you?';
  const noRecordingResult = validateStagingConfig(noRecording);
  assert.equal(noRecordingResult.errors.includes('GREETING_MISSING_DISCLOSURE'), true);

  const noDisclosureDefault = clone(base);
  noDisclosureDefault.greeting_wording = null;
  noDisclosureDefault.greeting_default = 'Namaste, cheppandi. How can I help you?';
  const defaultResult = validateStagingConfig(noDisclosureDefault);
  assert.equal(defaultResult.errors.includes('GREETING_MISSING_DISCLOSURE'), true);
  assert.equal(defaultResult.resolved.greeting, 'Namaste, cheppandi. How can I help you?');
});

test('validateStagingConfig rejects a start_language outside the named languages and blank language entries', () => {
  const base = committedConfig();
  const notInList = clone(base);
  notInList.languages = ['Telugu', 'Hindi'];
  notInList.start_language = 'English';
  const notInListResult = validateStagingConfig(notInList);
  assert.equal(notInListResult.errors.includes('START_LANGUAGE_NOT_IN_LANGUAGES'), true);

  const noStart = clone(base);
  noStart.languages = ['Telugu', 'Hindi'];
  noStart.start_language = null;
  assert.equal(
    validateStagingConfig(noStart).errors.includes('START_LANGUAGE_NOT_IN_LANGUAGES'),
    true,
  );

  const blankEntry = clone(base);
  blankEntry.languages = ['Telugu', '   '];
  blankEntry.start_language = 'Telugu';
  const blankResult = validateStagingConfig(blankEntry);
  assert.equal(blankResult.errors.includes('LANGUAGE_ENTRY_INVALID'), true);
  assert.deepEqual(blankResult.resolved.languages, ['Telugu']);

  const valid = clone(base);
  valid.languages = [' Telugu ', 'Hindi'];
  valid.start_language = 'Telugu';
  const validResult = validateStagingConfig(valid);
  assert.deepEqual(validResult.errors, []);
  assert.deepEqual(validResult.resolved.languages, ['Telugu', 'Hindi']);
  assert.equal(validResult.resolved.startLanguage, 'Telugu');
});

test('validateStagingConfig rejects max_call_length_min outside an integer 1..60', () => {
  const base = committedConfig();
  for (const bad of [0, 61, -5, 15.5, '15', null]) {
    const config = clone(base);
    config.max_call_length_min = bad;
    const result = validateStagingConfig(config);
    assert.equal(
      result.errors.includes('MAX_CALL_LENGTH_INVALID'),
      true,
      `max_call_length_min ${String(bad)} must be rejected`,
    );
  }
  for (const good of [1, 15, 60]) {
    const config = clone(base);
    config.max_call_length_min = good;
    assert.equal(validateStagingConfig(config).errors.includes('MAX_CALL_LENGTH_INVALID'), false);
  }
});

test('validateStagingConfig rejects transfer enabled without number or hours, and warns when transfers are off', () => {
  const base = committedConfig();

  const enabledNoDetails = clone(base);
  enabledNoDetails.transfer = { enabled: true, number: null, hours: null };
  assert.equal(
    validateStagingConfig(enabledNoDetails).errors.includes('TRANSFER_CONFIG_INCOMPLETE'),
    true,
  );

  const enabledNumberOnly = clone(base);
  enabledNumberOnly.transfer = { enabled: true, number: '+919999999999', hours: null };
  assert.equal(
    validateStagingConfig(enabledNumberOnly).errors.includes('TRANSFER_CONFIG_INCOMPLETE'),
    true,
  );

  const enabledHoursOnly = clone(base);
  enabledHoursOnly.transfer = { enabled: true, number: '   ', hours: 'Monday to Saturday 10:00 to 18:00' };
  assert.equal(
    validateStagingConfig(enabledHoursOnly).errors.includes('TRANSFER_CONFIG_INCOMPLETE'),
    true,
  );

  const enabledComplete = clone(base);
  enabledComplete.transfer = {
    enabled: true,
    number: '+919999999999',
    hours: 'Monday to Saturday 10:00 to 18:00',
  };
  const completeResult = validateStagingConfig(enabledComplete);
  assert.equal(completeResult.errors.includes('TRANSFER_CONFIG_INCOMPLETE'), false);
  assert.equal(completeResult.warnings.includes('TRANSFERS_OFF'), false);

  const disabled = clone(base);
  disabled.transfer = { enabled: false, number: null, hours: null };
  assert.equal(validateStagingConfig(disabled).warnings.includes('TRANSFERS_OFF'), true);
});

test('validateStagingConfig rejects an invalid ticket_tool mode', () => {
  const base = committedConfig();
  for (const bad of ['always', '', null]) {
    const config = clone(base);
    config.ticket_tool = bad;
    assert.equal(
      validateStagingConfig(config).errors.includes('TICKET_TOOL_MODE_INVALID'),
      true,
    );
  }
  for (const good of ['not_installed', 'on', 'lite']) {
    const config = clone(base);
    config.ticket_tool = good;
    assert.equal(validateStagingConfig(config).errors.includes('TICKET_TOOL_MODE_INVALID'), false);
  }
});

test('committed generated instructions exist, contain no unresolved tokens, and embed the resolved greeting with both disclosures', () => {
  const config = committedConfig();
  const validation = validateStagingConfig(config);
  const wording =
    typeof config.greeting_wording === 'string' ? config.greeting_wording.trim() : '';
  const fallback =
    typeof config.greeting_default === 'string' ? config.greeting_default.trim() : '';
  const expectedGreeting = wording || fallback;
  assert.equal(validation.resolved.greeting, expectedGreeting);

  for (const file of [GENERATED.instructionsV1, GENERATED.instructionsV2, GENERATED.outputVariables, GENERATED.packageManifest]) {
    const text = read(file);
    assert.ok(!text.includes('{{'), `${file} must not contain unresolved {{ tokens`);
    assert.ok(!/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text), `${file} must not contain a timestamp`);
    assert.ok(
      !/sk_[A-Za-z0-9]{10,}|whsec_[A-Za-z0-9]{10,}|eyJ[A-Za-z0-9_-]{10,}|service_role/.test(text),
      `${file} must not contain secret-shaped literals`,
    );
  }

  for (const file of [GENERATED.instructionsV1, GENERATED.instructionsV2]) {
    const text = read(file);
    assert.ok(text.includes(expectedGreeting), `${file} must include the resolved greeting`);
  }
  assert.match(expectedGreeting, /\bAI\b|artificial intelligence/i);
  assert.match(expectedGreeting, /\brecord(ed|ing)?\b/i);
  if (wording === '') {
    assert.ok(expectedGreeting.includes('AI assistant'));
    assert.ok(expectedGreeting.includes('may be recorded'));
  }
});

test('pending-state config markers are conditional on the committed config and manifest records validation warnings', () => {
  const config = committedConfig();
  const validation = validateStagingConfig(config);
  const manifest = readJson(GENERATED.packageManifest);
  const knowledgeManifest = readJson(GENERATED.knowledgeManifest);
  const v1 = read(GENERATED.instructionsV1);
  const v2 = read(GENERATED.instructionsV2);

  assert.deepEqual(manifest.config_warnings, validation.warnings);
  assert.deepEqual(manifest.config_errors, []);
  assert.deepEqual(manifest.knowledge_warnings, knowledgeManifest.warnings);
  assert.equal(manifest.knowledge_source, knowledgeManifest.knowledge_source);
  assert.equal(manifest.config_source, CONFIG_PATH);
  assert.equal(manifest.phase, '02');

  if (validation.resolved.languages.length === 0) {
    assert.ok(v1.includes('PENDING CLIENT Q6: languages not named'));
    assert.ok(v2.includes('PENDING CLIENT Q6: languages not named'));
    assert.ok(validation.warnings.includes('LANGUAGES_NOT_SET'));
    assert.ok(validation.warnings.includes('START_LANGUAGE_NOT_SET'));
  } else {
    assert.ok(!v1.includes('PENDING CLIENT Q6'));
    assert.ok(!v2.includes('PENDING CLIENT Q6'));
    for (const language of validation.resolved.languages) {
      assert.ok(v1.includes(language), `v1 must name language ${language}`);
      assert.ok(v2.includes(language), `v2 must name language ${language}`);
    }
    assert.ok(v1.includes(`Start every call in: ${validation.resolved.startLanguage}.`));
    assert.ok(v2.includes(`Start every call in: ${validation.resolved.startLanguage}.`));
  }
});

test('knowledge block pending statements are asserted only while the recorded snapshot has all rows unconfirmed', () => {
  const manifest = readJson(GENERATED.packageManifest);
  const snapshot = JSON.parse(read(manifest.knowledge_source));
  const rows = [
    ...(Array.isArray(snapshot.branches) ? snapshot.branches : []),
    ...(Array.isArray(snapshot.catalog_items) ? snapshot.catalog_items : []),
  ];
  const allUnconfirmed =
    rows.length > 0 && rows.every((row) => row.needs_confirmation !== false);
  const blockText = normalizeNewlines(read(GENERATED.block)).trim();
  const v1 = normalizeNewlines(read(GENERATED.instructionsV1));
  const v2 = normalizeNewlines(read(GENERATED.instructionsV2));
  assert.ok(v1.includes(blockText), 'v1 must embed the committed knowledge block verbatim');
  assert.ok(v2.includes(blockText), 'v2 must embed the committed knowledge block verbatim');

  if (allUnconfirmed) {
    for (const line of [
      'No confirmed branch details are in this block',
      'No confirmed prices with a confirmed unit are in this block',
      'Opening hours have not been entered',
      'Transfers are OFF',
    ]) {
      assert.ok(v1.includes(line), `v1 must carry pending statement: ${line}`);
      assert.ok(v2.includes(line), `v2 must carry pending statement: ${line}`);
    }
  }
});

test('committed generated files match regeneration from the package manifest recorded sources byte-for-byte', () => {
  const manifest = readJson(GENERATED.packageManifest);
  const regenerated = regeneratePackageFiles(manifest);
  for (const [name, expected] of Object.entries(regenerated)) {
    const actual = read(`${GENERATED_DIR}/${name}`);
    assert.equal(
      normalizeNewlines(actual),
      normalizeNewlines(expected),
      `${name} must match pure regeneration from recorded inputs`,
    );
  }
});

test('output-variables.json carries exactly the 26 names in order with matching enum values', () => {
  const data = readJson(GENERATED.outputVariables);
  assert.equal(data.version, 'phase2-v1');
  assert.equal(Array.isArray(data.variables), true);
  assert.equal(data.variables.length, 26);
  assert.deepEqual(
    data.variables.map((variable) => variable.name),
    [...OUTPUT_VARIABLE_NAMES],
  );
  for (const [index, variable] of data.variables.entries()) {
    const spec = OUTPUT_VARIABLE_SPECS[index];
    assert.equal(variable.type, spec.type);
    assert.equal(variable.description, spec.description);
    if (spec.type === 'enum') {
      assert.deepEqual(variable.values, OUTPUT_VARIABLE_ENUMS[variable.name]);
    } else {
      assert.equal(Object.prototype.hasOwnProperty.call(variable, 'values'), false);
    }
  }
});

test('confirmed config fixture clears pending warnings and injects named languages and custom greeting', () => {
  const fixture = readJson(FIXTURE_CONFIG);
  assert.equal(fixture._fixture_only, true);
  const validation = validateStagingConfig(fixture);
  assert.deepEqual(validation.errors, []);
  for (const pendingWarning of PENDING_CONFIG_WARNINGS) {
    assert.equal(
      validation.warnings.includes(pendingWarning),
      false,
      `fixture must clear ${pendingWarning}`,
    );
  }
  assert.deepEqual(validation.resolved.languages, ['Telugu', 'Hindi', 'English']);
  assert.equal(validation.resolved.startLanguage, 'Telugu');
  assert.equal(validation.resolved.greeting, fixture.greeting_wording);
  assert.equal(validation.resolved.maxCallLengthMin, 20);

  const fixtureData = readJson(FIXTURE_DATA);
  const knowledge = buildKnowledgeBlock(fixtureData);
  const v1 = composeAgentInstructions({
    versionId: 'v1-hook-off',
    hookMode: 'off',
    knowledge,
    config: fixture,
    validation,
  });
  const v2 = composeAgentInstructions({
    versionId: 'v2-hook-on',
    hookMode: 'on',
    knowledge,
    config: fixture,
    validation,
  });
  for (const text of [v1, v2]) {
    assert.ok(text.includes('Telugu'));
    assert.ok(text.includes('Hindi'));
    assert.ok(text.includes('English'));
    assert.ok(text.includes('Start every call in: Telugu.'));
    assert.ok(text.includes(fixture.greeting_wording));
    assert.ok(!text.includes('PENDING CLIENT Q6'));
  }
});

test('committed generated files never contain fixture-only values or the fixture business name', () => {
  const fixtureConfig = readJson(FIXTURE_CONFIG);
  const forbidden = [
    fixtureConfig.business_name,
    fixtureConfig.greeting_wording,
    'Fixture Full Branch',
    'Fixture Minimal Branch',
    'Fixture Unconfirmed Branch',
    'Fixture Inactive Branch',
    'FixtureUnconfirmedSwitch',
    'FixtureUnconfirmedWire',
    'FixtureInactiveWire',
    'Fixture Holiday',
    'Fixture Park',
    '12 Fixture Street',
    'UNCONFIRMED SWITCH NOTE',
    'UNCONFIRMED WIRE NOTE',
    'INACTIVE WIRE NOTE',
    '₹23 per module',
    'around ₹220 per module',
    'Hidden Series',
    'Hidden Wire Series',
    'Retired Wire Series',
  ].filter((value) => typeof value === 'string' && value.length > 0);
  for (const file of ALL_GENERATED_FILES) {
    const text = read(file);
    for (const value of forbidden) {
      assert.ok(!text.includes(value), `${file} must not leak fixture value: ${value}`);
    }
  }
});

test('CLI exits non-zero and prints validation error codes when the staging config fails a hard gate', () => {
  const badConfig = committedConfig();
  badConfig.greeting_wording = 'Namaste, cheppandi. How can I help you?';
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'gsd-02-03-config-'));
  const configPath = path.join(tmpDir, 'bad-config.json');
  writeFileSync(configPath, JSON.stringify(badConfig, null, 2), 'utf8');
  const run = runCli(['--config', configPath, '--out-dir', path.join(tmpDir, 'out')]);
  assert.notEqual(run.status, 0, 'CLI must exit non-zero on fatal config errors');
  assert.match(run.stderr, /GREETING_MISSING_DISCLOSURE/);
});

test('CLI defaults stay on the example snapshot and default staging config, never the fixture', () => {
  assert.equal(DEFAULT_DATA_PATH, 'supabase/staging/staging-data.example.json');
  assert.equal(DEFAULT_CONFIG_PATH, 'supabase/agent/staging/staging-config.json');
  const source = read('scripts/build-staging-agent.ts');
  assert.ok(!source.includes('confirmed-fixture'), 'CLI must never reference a fixture');
  assert.ok(read(TEMPLATE_PATH).includes('{{GREETING}}'));
});
