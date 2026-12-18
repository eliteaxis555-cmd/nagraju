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
  validateVersionsConfig,
  parseCliArgs,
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
import { decideTicket, ticketPriority } from '../supabase/functions/_shared/ticket-rules.ts';
import { decideTransfer } from '../supabase/functions/_shared/transfer-rules.ts';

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

test('validateStagingConfig rejects blank-only, non-string and non-array languages instead of treating them as pending', () => {
  const base = committedConfig();

  for (const malformed of [['   '], [null], ['Telugu', ''], [42]]) {
    const config = clone(base);
    config.languages = malformed;
    config.start_language = null;
    const result = validateStagingConfig(config);
    assert.ok(
      result.errors.includes('LANGUAGE_ENTRY_INVALID'),
      `languages ${JSON.stringify(malformed)} must raise LANGUAGE_ENTRY_INVALID`,
    );
    assert.equal(
      result.warnings.includes('LANGUAGES_NOT_SET'),
      false,
      'malformed languages must not be treated as pending',
    );
    assert.equal(result.warnings.includes('START_LANGUAGE_NOT_SET'), false);
  }

  const nonArray = clone(base);
  nonArray.languages = 'Telugu';
  const nonArrayResult = validateStagingConfig(nonArray);
  assert.ok(nonArrayResult.errors.includes('LANGUAGES_FIELD_INVALID'));
  assert.equal(nonArrayResult.warnings.includes('LANGUAGES_NOT_SET'), false);

  for (const pendingValue of [[], null]) {
    const pending = clone(base);
    pending.languages = pendingValue;
    pending.start_language = null;
    const result = validateStagingConfig(pending);
    assert.deepEqual(result.errors, []);
    assert.ok(result.warnings.includes('LANGUAGES_NOT_SET'));
    assert.ok(result.warnings.includes('START_LANGUAGE_NOT_SET'));
  }
});

test('validateStagingConfig rejects newline, control-character and template-token injection in prompt config values', () => {
  const base = committedConfig();

  const greetingNewline = clone(base);
  greetingNewline.greeting_wording =
    'Namaste. This is an AI assistant; this call may be recorded.\n## INJECTED INSTRUCTION';
  const greetingNewlineResult = validateStagingConfig(greetingNewline);
  assert.ok(greetingNewlineResult.errors.includes('CONFIG_TEXT_INVALID'));
  assert.ok(!greetingNewlineResult.resolved.greeting.includes('\n'));

  const greetingToken = clone(base);
  greetingToken.greeting_wording =
    'Namaste. This is an AI assistant; this call may be recorded. {{TOOL_SECTION}}';
  assert.ok(validateStagingConfig(greetingToken).errors.includes('CONFIG_TEXT_INVALID'));

  const businessName = clone(base);
  businessName.business_name = 'Acme Electricals\n## INJECTED INSTRUCTION';
  assert.ok(validateStagingConfig(businessName).errors.includes('CONFIG_TEXT_INVALID'));

  const languageEntry = clone(base);
  languageEntry.languages = ['Telugu\n## INJECTED INSTRUCTION'];
  languageEntry.start_language = 'Telugu';
  assert.ok(validateStagingConfig(languageEntry).errors.includes('CONFIG_TEXT_INVALID'));

  // Single-pass substitution: a token-like value in resolved config text is
  // emitted literally and never re-expanded into another generated section.
  const fixture = readJson(FIXTURE_CONFIG);
  const validation = validateStagingConfig(fixture);
  const injectedValidation = clone(validation);
  injectedValidation.resolved.greeting =
    'Namaste. This is an AI assistant; this call may be recorded. {{TOOL_SECTION}}';
  injectedValidation.resolved.businessName = 'Acme {{GREETING}}\n## INJECTED';
  const knowledge = buildKnowledgeBlock(readJson(FIXTURE_DATA));
  const text = composeAgentInstructions({
    versionId: 'v1-hook-off',
    hookMode: 'off',
    knowledge,
    config: fixture,
    validation: injectedValidation,
  });
  assert.ok(
    text.includes('Namaste. This is an AI assistant; this call may be recorded. {{TOOL_SECTION}}'),
  );
  assert.ok(!text.includes('\n## INJECTED'));
  assert.equal(text.split('## Tools').length - 1, 1, '{{TOOL_SECTION}} must not re-expand');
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

test('parseCliArgs rejects a following --flag as a missing value and parses valid arguments', () => {
  assert.throws(
    () => parseCliArgs(['--data', '--config', 'foo.json']),
    /Missing value for --data/,
  );
  for (const flag of ['--data', '--config', '--versions', '--out-dir']) {
    const next = flag === '--data' ? '--config' : '--data';
    assert.throws(() => parseCliArgs([flag, next]), new RegExp(`Missing value for ${flag}`));
    assert.throws(() => parseCliArgs([flag]), new RegExp(`Missing value for ${flag}`));
  }
  assert.throws(() => parseCliArgs(['--data=--config']), /Missing value for --data/);
  assert.deepEqual(
    parseCliArgs(['--data', 'a.json', '--config', 'b.json', '--versions', 'c.json', '--out-dir', 'd']),
    { data: 'a.json', config: 'b.json', versions: 'c.json', outDir: 'd' },
  );
});

test('CLI defaults stay on the example snapshot and default staging config, never the fixture', () => {
  assert.equal(DEFAULT_DATA_PATH, 'supabase/staging/staging-data.example.json');
  assert.equal(DEFAULT_CONFIG_PATH, 'supabase/agent/staging/staging-config.json');
  const source = read('scripts/build-staging-agent.ts');
  assert.ok(!source.includes('confirmed-fixture'), 'CLI must never reference a fixture');
  assert.ok(read(TEMPLATE_PATH).includes('{{GREETING}}'));
});

// ---------------------------------------------------------------------------
// Task 2: full instruction rules, output-variable section and decision tables
// ---------------------------------------------------------------------------

function sliceSection(text, startHeading, endHeading) {
  const start = text.indexOf(startHeading);
  assert.ok(start >= 0, `section ${startHeading} must exist`);
  const end = endHeading ? text.indexOf(endHeading, start + startHeading.length) : -1;
  return text.slice(start, end === -1 ? undefined : end);
}

test('both generated instruction versions carry every plan section 4 rule clause', () => {
  const required = [
    'Do not invent or alter the greeting.',
    'Always answer the call at any hour, including when the shop is closed; opening hours never decide whether the agent answers.',
    'CONFIRMED KNOWLEDGE BLOCK',
    'never from memory',
    'digit by digit',
    'offer to repeat',
    'Omit any detail that is not in the CONFIRMED KNOWLEDGE BLOCK',
    'what product do you need?',
    'place of construction first',
    "then the caller's name, then the product requirements, then whether they want a cost estimate",
    'outside Vizag or the caller is unsure',
    'never refuse',
    'brand, then series, then price',
    'confirmed unit',
    'Say "around" when the price is marked approximate',
    'state the unit',
    'Never add prices into totals',
    'give the unit price only and offer an estimate',
    'team will confirm',
    'product_followup',
    'fixed wire policy',
    'independent of the WIRES section',
    'may be empty while this fixed wire policy still applies',
    'do not restrict this fixed wire policy to only what is in the block',
    'Never quote any wire price',
    'Finolex',
    '90, 180 and 300 metres',
    'Gold',
    'Silver',
    'not recommended but can be arranged on request',
    'Polycab',
    'Etira',
    'Optima',
    'Suprema',
    'Greenplus',
    '90 and 180 metres',
    'Vijaya',
    'named only',
    'no other wire brand, series, price, variant or unconfirmed specific detail',
    'invite the caller to the right branch and ask which branch and when',
    'visit_branch',
    'visit_time_text',
    'A planned visit is not a ticket',
    'Never talk about opening hours unless they are in the CONFIRMED KNOWLEDGE BLOCK',
    'give the confirmed branch phone number',
    'otherwise say the team will confirm',
    'shop is closed and opening hours are known',
    'take the details or note a ticket, and never transfer',
    'Never ask for card numbers, OTPs or passwords',
    'politely stop them and do not repeat it',
    'End abusive or silent or empty calls quickly and politely',
    'Do not call back automatically or promise callback times',
  ];
  for (const file of [GENERATED.instructionsV1, GENERATED.instructionsV2]) {
    const text = read(file);
    for (const phrase of required) {
      assert.ok(text.includes(phrase), `${file} must contain rule phrase: ${phrase}`);
    }
  }
});

test('both generated instruction versions list all 26 output variables with exact enum values and extraction rules', () => {
  const rules = [
    'Extract every output variable after every call',
    'use only the listed enum values',
    'use an empty string when a value does not apply',
    'quoted_items lists every price you stated as series, price and unit, empty if none',
    'callback_datetime is ISO 8601 IST or empty',
    'call_summary is one sentence',
  ];
  for (const file of [GENERATED.instructionsV1, GENERATED.instructionsV2]) {
    const text = read(file);
    for (const rule of rules) {
      assert.ok(text.includes(rule), `${file} must contain output rule: ${rule}`);
    }
    for (const name of OUTPUT_VARIABLE_NAMES) {
      assert.ok(text.includes(name), `${file} must contain output variable ${name}`);
    }
    const lines = text.split('\n');
    for (const [field, values] of Object.entries(OUTPUT_VARIABLE_ENUMS)) {
      const line = lines.find((entry) => entry.startsWith(`- ${field} (enum:`));
      assert.ok(line, `${file} must list enum variable ${field}`);
      for (const value of values) {
        assert.ok(line.includes(value), `${file} enum ${field} must list value ${value}`);
      }
    }
    for (const spec of OUTPUT_VARIABLE_SPECS.filter((entry) => entry.type === 'string')) {
      assert.ok(
        lines.some((entry) => entry.startsWith(`- ${spec.name} (string):`)),
        `${file} must list string variable ${spec.name}`,
      );
    }
  }
});

test('v1 hook-off never speaks a caller name and v2 hook-on documents all nine hook variables and rules', () => {
  const v1 = read(GENERATED.instructionsV1);
  const v2 = read(GENERATED.instructionsV2);

  assert.ok(
    v1.includes(
      'Start hook: OFF. No hook variables are supplied. Never assume or speak a caller name in the greeting.',
    ),
  );
  assert.ok(v1.includes('Agent version: v1-hook-off.'));
  assert.ok(!v1.includes('caller_name'), 'v1 hook-off must not reference caller_name');
  assert.ok(!v1.includes('is_blocked'), 'v1 hook-off must not reference hook variables');

  assert.ok(v2.includes('Start hook: ON.'));
  assert.ok(v2.includes('Agent version: v2-hook-on.'));
  for (const hookVariable of [
    'caller_name',
    'caller_known',
    'language',
    'previous_summary',
    'open_ticket',
    'business_status',
    'transfer_available',
    'transfer_number',
    'is_blocked',
  ]) {
    assert.ok(v2.includes(hookVariable), `v2 hook-on must list ${hookVariable}`);
  }
  assert.ok(v2.includes('use caller_name only if non-empty'));
  assert.ok(v2.includes('otherwise use the plain greeting without a caller name'));
  assert.ok(v2.includes('use language only if non-empty, and only for the first sentence'));
  assert.ok(
    v2.includes(
      'When business_status is unknown, opening hours are not entered, so never state hours.',
    ),
  );
  assert.ok(
    v2.includes(
      'if is_blocked is yes, politely end the call and do not help further',
    ),
  );
  assert.ok(
    v2.includes('use only when the CONFIRMED KNOWLEDGE BLOCK says transfers are ON; otherwise never transfer'),
  );
});

test('greeting rule is hook-mode aware: v1 forbids a caller name, v2 allows only hook-supplied caller_name', () => {
  const v1 = read(GENERATED.instructionsV1);
  const v2 = read(GENERATED.instructionsV2);
  const v1Greeting = sliceSection(v1, '## Opening Greeting', '## Languages');
  const v2Greeting = sliceSection(v2, '## Opening Greeting', '## Languages');

  assert.ok(v1Greeting.includes('Open every call with exactly this greeting, verbatim.'));
  assert.ok(v1Greeting.includes('Do not invent or alter the greeting.'));
  assert.ok(v1Greeting.includes('Never speak a caller name in the greeting.'));
  assert.ok(!v1Greeting.includes('caller_name'));

  assert.ok(!v2Greeting.includes('exactly this greeting, verbatim'));
  assert.ok(v2Greeting.includes('Do not invent or alter the greeting.'));
  assert.ok(v2Greeting.includes('caller_name'));
  assert.ok(v2Greeting.includes('never guess or invent a name'));
  assert.ok(v2Greeting.includes('when caller_name is empty use this greeting verbatim'));
});

test('ticket decision section agrees with ticket-rules.ts and carries the no-live-tool and inactive short-line clauses', () => {
  const v1 = read(GENERATED.instructionsV1);
  const v2 = read(GENERATED.instructionsV2);
  for (const text of [v1, v2]) {
    const section = sliceSection(text, '## Ticket Decision Table', '## Transfer Decision Table');
    assert.ok(section.includes('product_followup, normal'));
    assert.ok(section.includes('estimate_request, high'));
    assert.ok(section.includes('complaint, high'));
    assert.ok(section.includes('callback, normal'));
    assert.ok(section.includes('urgent when urgency is high or sentiment is negative'));
    assert.ok(section.includes('merge window'));
    assert.ok(section.includes('adds an event'));
    assert.ok(section.includes('instead of a new ticket'));
    assert.ok(section.includes('Asks only for an address'));
    assert.ok(/a price that is in the list and gets the answer/i.test(section));
    assert.ok(/does not want a cost estimate/i.test(section));
    assert.ok(/Wants to buy or says they will visit/i.test(section));
    assert.ok(/Wrong number, spam, sales pitch/i.test(section));
    assert.ok(/Silent, cut off, or hung up in seconds/i.test(section));
    assert.ok(/Finolex Silver on request/i.test(section));
    assert.ok(
      section.includes(
        'No live ticket tool is installed in this staging version: never promise a ticket number; say the team will confirm and record the details.',
      ),
    );
    assert.ok(
      section.includes(
        'When a live ticket tool is installed: say a short line first, then repeat back only the number the tool returns.',
      ),
    );
  }

  const productFollowup = decideTicket({ unlisted_or_unconfirmed: true });
  const estimateRequest = decideTicket({
    call_intent: 'house_construction',
    estimate_required: 'yes',
  });
  const complaint = decideTicket({ complaint_past_purchase: true });
  const callback = decideTicket({ callback_requested: 'yes' });
  const merge = decideTicket({
    complaint_past_purchase: true,
    existing_open_ticket_same_type: true,
    merge_enabled: true,
  });
  assert.equal(`${productFollowup.ticket_type}, ${productFollowup.priority}`, 'product_followup, normal');
  assert.equal(`${estimateRequest.ticket_type}, ${estimateRequest.priority}`, 'estimate_request, high');
  assert.equal(`${complaint.ticket_type}, ${complaint.priority}`, 'complaint, high');
  assert.equal(`${callback.ticket_type}, ${callback.priority}`, 'callback, normal');
  assert.equal(ticketPriority('complaint', 'high', 'neutral'), 'urgent');
  assert.equal(merge.action, 'merge_event');
  assert.equal(v1.includes('adds an event to the open ticket instead of a new ticket'), true);
});

test('transfer decision section mirrors transfer-rules.ts with never-transfer types and the inactive short-line clause', () => {
  const v1 = read(GENERATED.instructionsV1);
  const v2 = read(GENERATED.instructionsV2);
  for (const text of [v1, v2]) {
    const section = sliceSection(text, '## Transfer Decision Table', '## Tools');
    for (const phrase of [
      'person',
      'owner',
      'manager',
      'complaint',
      'billing',
      'delivery',
      'warranty',
      'Large or contractor order',
      'two tries',
      'branch-specific staff',
      'address',
      'price from the list',
      'estimate details',
      'visit planning',
      'branch information',
      'any other question',
      'Take a message',
      'team will confirm',
      'promise no time',
      'say one short line first before transferring',
    ]) {
      assert.ok(section.includes(phrase), `transfer section must contain ${phrase}`);
    }
    assert.ok(!section.includes('say one short line first before transferring. When'));
  }

  const neverReasons = [
    'branch_specific_staff',
    'address',
    'price',
    'estimate_details',
    'visit_planning',
    'branch_info',
    'other',
  ];
  for (const reason of neverReasons) {
    const decision = decideTransfer({
      reason,
      transfers_enabled: true,
      destination_number: 'destination',
      transfer_hours_known: true,
      within_transfer_hours: true,
      someone_available: true,
    });
    assert.equal(decision.action, 'complete_without_transfer', `${reason} must never transfer`);
  }
  const expectedOtherwise = [
    ['asks_person', 'callback'],
    ['complaint', 'complaint'],
    ['billing_delivery_warranty', 'product_followup'],
    ['large_contractor_order', 'estimate_request'],
    ['unable_after_two_tries', 'product_followup'],
  ];
  for (const [reason, expectedType] of expectedOtherwise) {
    const decision = decideTransfer({ reason, transfers_enabled: false });
    assert.equal(decision.otherwise_ticket_type, expectedType);
    assert.ok(v1.includes(`${expectedType} ticket`), `transfer section must mention ${expectedType} ticket`);
  }
});

test('fixed wire policy text is present even when the committed knowledge block has no confirmed wire details', () => {
  const manifest = readJson(GENERATED.packageManifest);
  const knowledgeManifest = readJson(GENERATED.knowledgeManifest);
  const snapshot = JSON.parse(read(manifest.knowledge_source));
  const confirmedWireRows = (snapshot.catalog_items ?? []).filter(
    (row) => row.category === 'wires' && row.needs_confirmation === false && row.active !== false,
  );
  if (confirmedWireRows.length === 0) {
    const block = read(GENERATED.block);
    assert.ok(block.includes('No confirmed wire details are in this block'));
  }
  for (const file of [GENERATED.instructionsV1, GENERATED.instructionsV2]) {
    const text = read(file);
    assert.ok(text.includes('The fixed wire policy below applies in every call'));
    assert.ok(text.includes('Never quote any wire price.'));
    assert.ok(text.includes('Finolex: coils of 90, 180 and 300 metres. Recommend Gold.'));
    assert.ok(
      text.includes('Silver is not recommended but can be arranged on request'),
    );
    assert.ok(
      text.includes(
        'Polycab: the four series Etira, Optima, Suprema and Greenplus, with coils of 90 and 180 metres.',
      ),
    );
    assert.ok(text.includes('Vijaya: named only;'));
    assert.ok(!text.includes('only wire details in the block may be spoken'));
  }
  assert.equal(Array.isArray(knowledgeManifest.warnings), true);
});

test('max call length line renders the resolved staging value', () => {
  const config = committedConfig();
  const validation = validateStagingConfig(config);
  const expected = `Conversation maximum call length is set to ${validation.resolved.maxCallLengthMin} minutes; wrap up politely as the limit approaches.`;
  assert.ok(read(GENERATED.instructionsV1).includes(expected));
  assert.ok(read(GENERATED.instructionsV2).includes(expected));

  const fixture = readJson(FIXTURE_CONFIG);
  const fixtureValidation = validateStagingConfig(fixture);
  const fixtureKnowledge = buildKnowledgeBlock(readJson(FIXTURE_DATA));
  const fixtureInstructions = composeAgentInstructions({
    versionId: 'v1-hook-off',
    hookMode: 'off',
    knowledge: fixtureKnowledge,
    config: fixture,
    validation: fixtureValidation,
  });
  assert.ok(
    fixtureInstructions.includes(
      `Conversation maximum call length is set to ${fixture.max_call_length_min} minutes; wrap up politely as the limit approaches.`,
    ),
  );
});

// ---------------------------------------------------------------------------
// Task 3: version manifest and package parity (LIVE-07)
// ---------------------------------------------------------------------------

test('versions.json defines exactly two committed-version slots with hook-off as launch and hook-on as the lite probe', () => {
  const versions = readJson(VERSIONS_PATH);
  assert.equal(versions.agent_key, 'staging');
  assert.equal(versions.launch_version, 'v1-hook-off');
  assert.deepEqual(Object.keys(versions.staging_deployment).sort(), [
    'create_body_shape',
    'deployment_id',
    'pinned_version',
    'status',
  ]);
  assert.equal(Array.isArray(versions.versions), true);
  assert.equal(versions.versions.length, 2);
  assert.deepEqual(
    versions.versions.map((version) => version.id),
    ['v1-hook-off', 'v2-hook-on'],
  );

  const [v1, v2] = versions.versions;
  assert.equal(v1.is_launch, true);
  assert.equal(v1.hook_mode, 'off');
  assert.equal(v1.hook_attached, false);
  assert.equal(v1.ticket_tool, 'not_installed');
  assert.equal(v1.instructions_file, GENERATED.instructionsV1);
  assert.equal(v1.requires_hook_probe_endpoint, undefined);
  assert.equal(v2.is_launch, false);
  assert.equal(v2.hook_mode, 'lite');
  assert.equal(v2.hook_attached, true);
  assert.equal(v2.requires_hook_probe_endpoint, true);
  assert.equal(v2.ticket_tool, 'not_installed');
  assert.equal(v2.instructions_file, GENERATED.instructionsV2);

  for (const version of versions.versions) {
    assert.equal('on_end_hook' in version, false, 'no on-end hook configured in either version');
    assert.equal('onEndHook' in version, false);
    assert.equal('tool' in version, false);
    assert.equal('tools' in version, false);
    assert.ok(
      version.sarvam_app_version === null ||
        (Number.isInteger(version.sarvam_app_version) && version.sarvam_app_version > 0),
      'sarvam_app_version must be null or a positive integer',
    );
    assert.equal(typeof version.status, 'string');
    assert.ok(version.status.length > 0);
    assert.ok(version.committed_at === null || typeof version.committed_at === 'string');
  }

  const manifest = readJson(GENERATED.packageManifest);
  assert.deepEqual(
    manifest.version_ids,
    versions.versions.map((version) => version.id),
  );
  for (const file of manifest.generated_files) {
    assert.ok(
      existsSync(path.join(root, GENERATED_DIR, file)),
      `manifest generated file must exist: ${file}`,
    );
  }
});

test('validateVersionsConfig enforces the exact v1 hook-off launch / v2 lite probe contract', () => {
  const versions = readJson(VERSIONS_PATH);
  const valid = validateVersionsConfig(versions);
  assert.deepEqual(valid.errors, []);
  assert.deepEqual(valid.ids, ['v1-hook-off', 'v2-hook-on']);

  const bothLaunch = clone(versions);
  bothLaunch.versions[1].is_launch = true;
  const bothLaunchResult = validateVersionsConfig(bothLaunch);
  assert.ok(bothLaunchResult.errors.some((error) => error.includes('v2-hook-on is_launch must be false')));
  assert.ok(bothLaunchResult.errors.some((error) => error.includes('exactly one version entry must be marked is_launch true')));

  const v1HookOn = clone(versions);
  v1HookOn.versions[0].hook_attached = true;
  v1HookOn.versions[0].hook_mode = 'on';
  const v1HookOnResult = validateVersionsConfig(v1HookOn);
  assert.ok(v1HookOnResult.errors.some((error) => error.includes('v1-hook-off hook_attached must be false')));
  assert.ok(v1HookOnResult.errors.some((error) => error.includes('v1-hook-off hook_mode must be "off"')));

  const v2Off = clone(versions);
  v2Off.versions[1].hook_attached = false;
  v2Off.versions[1].hook_mode = 'off';
  v2Off.versions[1].is_launch = true;
  const v2OffResult = validateVersionsConfig(v2Off);
  assert.ok(v2OffResult.errors.some((error) => error.includes('v2-hook-on hook_attached must be true')));
  assert.ok(v2OffResult.errors.some((error) => error.includes('v2-hook-on hook_mode must be "lite"')));
  assert.ok(v2OffResult.errors.some((error) => error.includes('v2-hook-on is_launch must be false')));

  const wrongFile = clone(versions);
  wrongFile.versions[0].instructions_file =
    'supabase/agent/staging/generated/agent-instructions-v2-hook-on.md';
  assert.ok(
    validateVersionsConfig(wrongFile).errors.some((error) =>
      error.includes('v1-hook-off instructions_file must be'),
    ),
  );

  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'gsd-02-03-versions-contract-'));
  const malformedPath = path.join(tmpDir, 'both-launch.json');
  writeFileSync(malformedPath, JSON.stringify(bothLaunch, null, 2), 'utf8');
  const run = runCli([
    '--versions',
    malformedPath,
    '--out-dir',
    path.join(tmpDir, 'out'),
  ]);
  assert.notEqual(run.status, 0, 'contradictory versions flags must fail the CLI');
  assert.match(run.stderr, /versions\.json is invalid/);
});

test('CLI exits non-zero when versions.json is missing or invalid', () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'gsd-02-03-versions-'));

  const missing = runCli([
    '--versions',
    path.join(tmpDir, 'no-such-versions.json'),
    '--out-dir',
    path.join(tmpDir, 'out-missing'),
  ]);
  assert.notEqual(missing.status, 0, 'missing versions file must fail the CLI');
  assert.match(missing.stderr, /versions/i);

  const badJsonPath = path.join(tmpDir, 'bad.json');
  writeFileSync(badJsonPath, '{not json', 'utf8');
  const badJson = runCli([
    '--versions',
    badJsonPath,
    '--out-dir',
    path.join(tmpDir, 'out-bad-json'),
  ]);
  assert.notEqual(badJson.status, 0, 'invalid JSON versions file must fail the CLI');
  assert.match(badJson.stderr, /invalid JSON|versions/i);

  const badShapePath = path.join(tmpDir, 'bad-shape.json');
  writeFileSync(
    badShapePath,
    JSON.stringify({ agent_key: 'staging', launch_version: 'v1-hook-off', versions: [] }),
    'utf8',
  );
  const badShape = runCli([
    '--versions',
    badShapePath,
    '--out-dir',
    path.join(tmpDir, 'out-bad-shape'),
  ]);
  assert.notEqual(badShape.status, 0, 'invalid versions shape must fail the CLI');
  assert.match(badShape.stderr, /invalid|versions/i);
});

test('synthetic regeneration in a temp dir combines fixture data and fixture config and never leaks into committed outputs', () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'gsd-02-03-synthetic-'));
  const run = runCli(['--data', FIXTURE_DATA, '--config', FIXTURE_CONFIG, '--out-dir', tmpDir]);
  assert.equal(run.status, 0, `synthetic CLI run failed: ${run.stderr}`);

  const fixtureConfig = readJson(FIXTURE_CONFIG);
  const tmpV1 = readFileSync(path.join(tmpDir, 'agent-instructions-v1-hook-off.md'), 'utf8');
  const tmpV2 = readFileSync(path.join(tmpDir, 'agent-instructions-v2-hook-on.md'), 'utf8');
  const tmpBlock = readFileSync(path.join(tmpDir, 'knowledge-block-v1.md'), 'utf8');

  for (const text of [tmpV1, tmpV2]) {
    // Confirmed synthetic branch/price lines appear.
    assert.ok(text.includes('Fixture Full Branch'));
    assert.ok(text.includes('Sells: Switches, Wires.'));
    assert.ok(text.includes('Address: 12 Fixture Street, Vizag.'));
    assert.ok(text.includes('Phone: +91 12345 67890 (Say digit by digit: 9 1 1 2 3 4 5 6 7 8 9 0).'));
    assert.ok(text.includes('₹23 per module'));
    assert.ok(text.includes('around ₹220 per module (approximate)'));
    // Named languages and custom greeting appear.
    assert.ok(text.includes('Named client languages: Telugu, Hindi, English.'));
    assert.ok(text.includes('Start every call in: Telugu.'));
    assert.ok(text.includes(fixtureConfig.greeting_wording));
    assert.ok(text.includes('Fixture Staging Business'));
    assert.ok(!text.includes('PENDING CLIENT Q6'));
    assert.ok(text.includes('Conversation maximum call length is set to 20 minutes'));
    // Unconfirmed/inactive fixture rows are excluded.
    for (const forbidden of [
      'FixtureUnconfirmedSwitch',
      'Hidden Series',
      'UNCONFIRMED SWITCH NOTE',
      'FixtureUnconfirmedWire',
      'Hidden Wire Series',
      'UNCONFIRMED WIRE NOTE',
      'FixtureInactiveWire',
      'Retired Wire Series',
      'INACTIVE WIRE NOTE',
      'Fixture Unconfirmed Branch',
      'Unconfirmed Address Text',
      'Fixture Inactive Branch',
    ]) {
      assert.ok(!text.includes(forbidden), `synthetic instructions must exclude ${forbidden}`);
    }
  }

  assert.ok(tmpBlock.includes('Fixture Full Branch'));
  assert.ok(tmpBlock.includes('₹23 per module'));
  assert.ok(!tmpBlock.includes('FixtureUnconfirmedSwitch'));

  const tmpManifest = JSON.parse(
    readFileSync(path.join(tmpDir, 'package-manifest.json'), 'utf8'),
  );
  assert.deepEqual(tmpManifest.version_ids, ['v1-hook-off', 'v2-hook-on']);
  assert.equal(tmpManifest.knowledge_source, FIXTURE_DATA);
  assert.equal(tmpManifest.config_source, FIXTURE_CONFIG);
  assert.equal(tmpManifest.config_errors.length, 0);
  assert.equal(tmpManifest.config_warnings.includes('TRANSFERS_OFF'), true);
  for (const pending of PENDING_CONFIG_WARNINGS) {
    assert.equal(tmpManifest.config_warnings.includes(pending), false);
  }

  const fixtureOnly = [
    'Fixture Staging Business',
    fixtureConfig.greeting_wording,
    'Fixture Full Branch',
    'Fixture Minimal Branch',
    'Fixture Unconfirmed Branch',
    'FixtureInactiveWire',
    'FixtureUnconfirmedSwitch',
    '12 Fixture Street, Vizag',
    'UNCONFIRMED SWITCH NOTE',
    'UNCONFIRMED WIRE NOTE',
    '₹23 per module',
    'around ₹220 per module',
  ];
  for (const file of ALL_GENERATED_FILES) {
    const committed = read(file);
    for (const value of fixtureOnly) {
      assert.ok(
        !committed.includes(value),
        `${file} must not contain fixture-only value: ${value}`,
      );
    }
  }
});

