/**
 * Staging agent package generator (Phase 2, Plans 02-01 and 02-03).
 *
 * Reads a staging data snapshot (JSON exported from the Supabase SQL Editor
 * query in supabase/staging/export-staging-data.sql, or the seed-parity
 * example snapshot) plus the non-secret staging config
 * (supabase/agent/staging/staging-config.json) and writes deterministic
 * artifacts under supabase/agent/staging/generated/:
 *
 *   - knowledge-block-v1.md              confirmed-only knowledge text
 *   - knowledge-preview.md               every included/excluded row + reason
 *   - knowledge-manifest.json            catalog_version, counts, warnings
 *   - agent-instructions-v1-hook-off.md  paste-ready launch instructions
 *   - agent-instructions-v2-hook-on.md   hook-probe staging instructions
 *   - output-variables.json              26-variable schema for Sarvam
 *   - package-manifest.json              package inputs, warnings, versions
 *
 * The pure helpers composeKnowledgeOutputs(), validateStagingConfig(),
 * composeAgentInstructions(), buildOutputVariablesJson() and
 * buildPackageManifest() return file contents so tests can assert
 * byte-for-byte regeneration parity. The CLI has a guarded main so importing
 * this module in tests never runs the generator.
 *
 * Run:
 *   node scripts/build-staging-agent.ts
 *   node scripts/build-staging-agent.ts --data supabase/staging/staging-data.json
 *   node scripts/build-staging-agent.ts --config <path> --out-dir <path>
 *
 * No environment variables are read, no network is called and no npm
 * dependencies are used.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildKnowledgeBlock } from '../supabase/functions/_shared/knowledge-block.ts';
import type {
  KnowledgeBlockResult,
  KnowledgeDataset,
} from '../supabase/functions/_shared/knowledge-block.ts';
import { OUTPUT_VARIABLE_SPECS } from '../supabase/functions/_shared/agent-variables.ts';

export const DEFAULT_DATA_PATH = 'supabase/staging/staging-data.example.json';
export const DEFAULT_CONFIG_PATH = 'supabase/agent/staging/staging-config.json';
export const DEFAULT_OUT_DIR = 'supabase/agent/staging/generated';
export const TEMPLATE_PATH = 'supabase/agent/staging/agent-instructions.template.md';
export const BLOCK_FILE = 'knowledge-block-v1.md';
export const PREVIEW_FILE = 'knowledge-preview.md';
export const MANIFEST_FILE = 'knowledge-manifest.json';
export const INSTRUCTIONS_V1_FILE = 'agent-instructions-v1-hook-off.md';
export const INSTRUCTIONS_V2_FILE = 'agent-instructions-v2-hook-on.md';
export const OUTPUT_VARIABLES_FILE = 'output-variables.json';
export const PACKAGE_MANIFEST_FILE = 'package-manifest.json';
export const OUTPUT_VARIABLES_VERSION = 'phase2-v1';
export const DEFAULT_VERSION_IDS = ['v1-hook-off', 'v2-hook-on'];

export interface KnowledgeOutputs {
  block: string;
  preview: string;
  manifest: string;
  result: KnowledgeBlockResult;
}

export interface StagingTransferConfig {
  enabled?: boolean | null;
  number?: string | null;
  hours?: string | null;
}

export interface StagingConfig {
  business_name?: string | null;
  languages?: string[] | null;
  start_language?: string | null;
  greeting_wording?: string | null;
  greeting_default?: string | null;
  max_call_length_min?: number | null;
  max_call_length_client_confirmed?: boolean | null;
  ticket_tool?: string | null;
  transfer?: StagingTransferConfig | null;
}

export interface StagingValidationResult {
  errors: string[];
  warnings: string[];
  resolved: {
    greeting: string;
    languages: string[];
    startLanguage: string | null;
    maxCallLengthMin: number | null;
    businessName: string | null;
    ticketTool: string | null;
  };
}

export interface ComposeInstructionsInput {
  versionId: string;
  hookMode: string;
  knowledge: KnowledgeBlockResult;
  config: StagingConfig;
  validation: StagingValidationResult;
}

export interface PackageManifestInput {
  knowledge: KnowledgeBlockResult;
  config: StagingConfig;
  validation: StagingValidationResult;
  dataPath: string;
  configPath: string;
  versions?: unknown;
}

export interface CliArgs {
  data: string;
  config: string;
  outDir: string;
}

function normalizeSourcePath(sourcePath: string): string {
  return String(sourcePath).replace(/\\/g, '/');
}

/**
 * Pure helper: build the three generated file contents for a dataset. Pass the
 * snapshot path as sourcePath so the manifest records exactly where the data
 * came from (the parity test regenerates from the manifest's knowledge_source).
 */
export function composeKnowledgeOutputs(
  dataset: KnowledgeDataset,
  sourcePath: string = DEFAULT_DATA_PATH,
): KnowledgeOutputs {
  const result = buildKnowledgeBlock(dataset);
  const includedBranches = result.included.filter((entry) => entry.type === 'branch').length;
  const includedCatalog = result.included.filter((entry) => entry.type === 'catalog').length;
  const excludedBranches = result.excluded.filter((entry) => entry.type === 'branch').length;
  const excludedCatalog = result.excluded.filter((entry) => entry.type === 'catalog').length;
  const manifestObject = {
    knowledge_source: normalizeSourcePath(sourcePath),
    catalog_version: result.catalog_version,
    confirmed_only: result.confirmed_only,
    generated_files: [BLOCK_FILE, PREVIEW_FILE, MANIFEST_FILE],
    counts: {
      included_total: result.included.length,
      included_branches: includedBranches,
      included_catalog: includedCatalog,
      excluded_total: result.excluded.length,
      excluded_branches: excludedBranches,
      excluded_catalog: excludedCatalog,
      warnings: result.warnings.length,
    },
    included: result.included,
    excluded: result.excluded,
    warnings: result.warnings,
  };
  return {
    block: result.text,
    preview: result.preview,
    manifest: `${JSON.stringify(manifestObject, null, 2)}\n`,
    result,
  };
}

/**
 * Validate the non-secret staging config (AGENT-02, AGENT-05, S17).
 *
 * Fatal errors (returned in `errors`) block generation:
 *   - resolved greeting must contain an AI disclosure AND a recording notice;
 *   - each named language must be a non-empty string and start_language must
 *     be one of the named languages;
 *   - max_call_length_min must be an integer 1..60;
 *   - transfer.enabled true requires a non-empty number and hours;
 *   - ticket_tool must be not_installed, on or lite.
 *
 * Pending client answers (returned in `warnings`) never block the seed build:
 *   - greeting_wording not supplied -> GREETING_WORDING_PENDING_CLIENT;
 *   - languages empty -> LANGUAGES_NOT_SET + START_LANGUAGE_NOT_SET;
 *   - max_call_length_client_confirmed !== true -> MAX_CALL_LENGTH_STAGING_VALUE;
 *   - business_name null/empty -> BUSINESS_NAME_NOT_SET;
 *   - transfer disabled -> TRANSFERS_OFF.
 */
export function validateStagingConfig(config: StagingConfig | null | undefined): StagingValidationResult {
  const safe: StagingConfig = config && typeof config === 'object' ? config : {};
  const errors: string[] = [];
  const warnings: string[] = [];

  // Greeting resolution: trimmed greeting_wording when non-empty, else greeting_default.
  const wording =
    typeof safe.greeting_wording === 'string' ? safe.greeting_wording.trim() : '';
  const fallback =
    typeof safe.greeting_default === 'string' ? safe.greeting_default.trim() : '';
  const greeting = wording || fallback;
  const hasAiDisclosure = /\bAI\b|artificial intelligence/i.test(greeting);
  const hasRecordingNotice = /\brecord(ed|ing)?\b/i.test(greeting);
  if (!hasAiDisclosure || !hasRecordingNotice) {
    errors.push('GREETING_MISSING_DISCLOSURE');
  }
  if (wording === '') {
    warnings.push('GREETING_WORDING_PENDING_CLIENT');
  }

  // Languages.
  const rawLanguages = Array.isArray(safe.languages) ? safe.languages : [];
  const normalizedLanguages: string[] = [];
  let hasBlankLanguage = false;
  for (const entry of rawLanguages) {
    const trimmed = typeof entry === 'string' ? entry.trim() : '';
    if (trimmed === '') {
      hasBlankLanguage = true;
      continue;
    }
    normalizedLanguages.push(trimmed);
  }
  let startLanguage: string | null = null;
  if (normalizedLanguages.length === 0) {
    warnings.push('LANGUAGES_NOT_SET');
    warnings.push('START_LANGUAGE_NOT_SET');
  } else {
    if (hasBlankLanguage) {
      errors.push('LANGUAGE_ENTRY_INVALID');
    }
    const rawStart =
      typeof safe.start_language === 'string' ? safe.start_language.trim() : '';
    if (rawStart === '' || !normalizedLanguages.includes(rawStart)) {
      errors.push('START_LANGUAGE_NOT_IN_LANGUAGES');
      startLanguage = rawStart === '' ? null : rawStart;
    } else {
      startLanguage = rawStart;
    }
  }

  // Max call length (S17: set explicitly; plan suggests 15-20 minutes).
  const rawMax = safe.max_call_length_min;
  const maxCallLengthMin =
    typeof rawMax === 'number' && Number.isInteger(rawMax) ? rawMax : null;
  if (maxCallLengthMin === null || maxCallLengthMin < 1 || maxCallLengthMin > 60) {
    errors.push('MAX_CALL_LENGTH_INVALID');
  }
  if (safe.max_call_length_client_confirmed !== true) {
    warnings.push('MAX_CALL_LENGTH_STAGING_VALUE');
  }

  // Business name.
  const businessName =
    typeof safe.business_name === 'string' && safe.business_name.trim() !== ''
      ? safe.business_name.trim()
      : null;
  if (businessName === null) {
    warnings.push('BUSINESS_NAME_NOT_SET');
  }

  // Transfers (off until the client supplies destination and hours).
  const transfer: StagingTransferConfig =
    safe.transfer && typeof safe.transfer === 'object' ? safe.transfer : {};
  if (transfer.enabled === true) {
    const number = typeof transfer.number === 'string' ? transfer.number.trim() : '';
    const hours = typeof transfer.hours === 'string' ? transfer.hours.trim() : '';
    if (number === '' || hours === '') {
      errors.push('TRANSFER_CONFIG_INCOMPLETE');
    }
  } else {
    warnings.push('TRANSFERS_OFF');
  }

  // Ticket tool mode.
  const ticketToolRaw =
    typeof safe.ticket_tool === 'string' ? safe.ticket_tool.trim() : '';
  if (!['not_installed', 'on', 'lite'].includes(ticketToolRaw)) {
    errors.push('TICKET_TOOL_MODE_INVALID');
  }

  return {
    errors,
    warnings,
    resolved: {
      greeting,
      languages: normalizedLanguages,
      startLanguage,
      maxCallLengthMin:
        maxCallLengthMin !== null && maxCallLengthMin >= 1 && maxCallLengthMin <= 60
          ? maxCallLengthMin
          : null,
      businessName,
      ticketTool: ticketToolRaw === '' ? null : ticketToolRaw,
    },
  };
}

function buildBusinessNameLine(validation: StagingValidationResult): string {
  const name = validation.resolved.businessName;
  if (name) {
    return `You are the inbound phone assistant for ${name}.`;
  }
  return 'You are the inbound phone assistant for the business. BUSINESS NAME: PENDING CLIENT - not yet supplied; never invent or speak a business name.';
}

function buildLanguageSection(validation: StagingValidationResult): string {
  const languages = validation.resolved.languages;
  if (languages.length === 0) {
    return [
      '## Languages',
      "PENDING CLIENT Q6: languages not named. The client has not yet supplied the languages callers use or the starting language. Do not assume or invent a language. Speak only in the caller's language from the named list once it is supplied.",
    ].join('\n');
  }
  return [
    '## Languages',
    `Named client languages: ${languages.join(', ')}.`,
    `Start every call in: ${validation.resolved.startLanguage ?? languages[0]}.`,
    'Speak only the client-named languages listed here and never switch to or accept a language the client has not named.',
  ].join('\n');
}

function buildHookSection(versionId: string, hookOff: boolean): string {
  if (hookOff) {
    return [
      '## Start Hook',
      `Agent version: ${versionId}.`,
      'Start hook: OFF. No hook variables are supplied. Never assume or speak a caller name in the greeting.',
    ].join('\n');
  }
  return [
    '## Start Hook',
    `Agent version: ${versionId}.`,
    'Start hook: ON.',
    'The start hook supplies these nine variables: caller_name, caller_known, language, previous_summary, open_ticket, business_status, transfer_available, transfer_number, is_blocked.',
  ].join('\n');
}

function buildOutputVariablesSection(): string {
  return [
    '## Output Variables',
    '(Placeholder: the 26 output-variable extraction rules are completed in the next task.)',
  ].join('\n');
}

function buildTicketDecisionSection(): string {
  return [
    '## Ticket Decision Table',
    '(Placeholder: the ticket decision table is completed in the next task.)',
  ].join('\n');
}

function buildTransferDecisionSection(): string {
  return [
    '## Transfer Decision Table',
    '(Placeholder: the transfer decision table is completed in the next task.)',
  ].join('\n');
}

function buildToolSection(validation: StagingValidationResult): string {
  const tool = validation.resolved.ticketTool;
  if (tool === 'not_installed' || !tool) {
    return [
      '## Tools',
      'No live ticket tool is installed in this staging version: never promise a ticket number; say the team will confirm and record the details.',
    ].join('\n');
  }
  return [
    '## Tools',
    `Ticket tool mode: ${tool}. Use the ticket tool only as the ticket decision table says.`,
  ].join('\n');
}

function resolveTemplatePath(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', TEMPLATE_PATH);
}

/**
 * Compose one version of the agent instructions by replacing every {{TOKEN}}
 * in agent-instructions.template.md. Throws if any token remains unresolved.
 */
export function composeAgentInstructions(input: ComposeInstructionsInput): string {
  const { versionId, hookMode, knowledge, validation } = input;
  const template = readFileSync(resolveTemplatePath(), 'utf8');
  const hookOff = String(hookMode).toLowerCase() === 'off';
  const maxCallLength =
    validation.resolved.maxCallLengthMin !== null
      ? String(validation.resolved.maxCallLengthMin)
      : 'not set';

  const replacements: Array<[string, string]> = [
    ['{{BUSINESS_NAME_LINE}}', buildBusinessNameLine(validation)],
    ['{{GREETING}}', validation.resolved.greeting],
    ['{{LANGUAGE_SECTION}}', buildLanguageSection(validation)],
    ['{{HOOK_SECTION}}', buildHookSection(versionId, hookOff)],
    ['{{KNOWLEDGE_BLOCK}}', knowledge.text],
    ['{{OUTPUT_VARIABLES_SECTION}}', buildOutputVariablesSection()],
    ['{{TICKET_DECISION_SECTION}}', buildTicketDecisionSection()],
    ['{{TRANSFER_DECISION_SECTION}}', buildTransferDecisionSection()],
    ['{{TOOL_SECTION}}', buildToolSection(validation)],
    ['{{MAX_CALL_LENGTH}}', maxCallLength],
  ];

  let output = template;
  for (const [token, value] of replacements) {
    output = output.split(token).join(value);
  }
  if (output.includes('{{')) {
    throw new Error('composeAgentInstructions: unresolved template token remains in output');
  }
  return output.endsWith('\n') ? output : `${output}\n`;
}

/** Machine-readable 26-variable schema for Sarvam output-variable configuration. */
export function buildOutputVariablesJson(): string {
  const variables = OUTPUT_VARIABLE_SPECS.map((spec) => {
    if (spec.type === 'enum') {
      return {
        name: spec.name,
        type: spec.type,
        values: [...(spec.values ?? [])],
        description: spec.description,
      };
    }
    return {
      name: spec.name,
      type: spec.type,
      description: spec.description,
    };
  });
  return `${JSON.stringify({ version: OUTPUT_VARIABLES_VERSION, variables }, null, 2)}\n`;
}

function resolveVersionIds(versions: unknown): string[] {
  if (versions && typeof versions === 'object' && !Array.isArray(versions)) {
    const container = versions as { versions?: unknown };
    if (Array.isArray(container.versions)) {
      return resolveVersionIds(container.versions);
    }
  }
  if (Array.isArray(versions)) {
    const ids: string[] = [];
    for (const item of versions) {
      if (typeof item === 'string' && item.trim() !== '') {
        ids.push(item.trim());
      } else if (
        item &&
        typeof item === 'object' &&
        typeof (item as { id?: unknown }).id === 'string'
      ) {
        ids.push((item as { id: string }).id);
      }
    }
    if (ids.length > 0) return ids;
  }
  return [...DEFAULT_VERSION_IDS];
}

/** Deterministic package manifest: inputs, warnings, counts, versions, files. */
export function buildPackageManifest(input: PackageManifestInput): string {
  const { knowledge, validation, dataPath, configPath, versions } = input;
  const includedBranches = knowledge.included.filter((entry) => entry.type === 'branch').length;
  const includedCatalog = knowledge.included.filter((entry) => entry.type === 'catalog').length;
  const excludedBranches = knowledge.excluded.filter((entry) => entry.type === 'branch').length;
  const excludedCatalog = knowledge.excluded.filter((entry) => entry.type === 'catalog').length;
  const manifestObject = {
    phase: '02',
    knowledge_source: normalizeSourcePath(dataPath),
    config_source: normalizeSourcePath(configPath),
    catalog_version: knowledge.catalog_version,
    knowledge_warnings: [...knowledge.warnings],
    config_warnings: [...validation.warnings],
    config_errors: [...validation.errors],
    counts: {
      included_total: knowledge.included.length,
      included_branches: includedBranches,
      included_catalog: includedCatalog,
      excluded_total: knowledge.excluded.length,
      excluded_branches: excludedBranches,
      excluded_catalog: excludedCatalog,
    },
    included: knowledge.included,
    excluded: knowledge.excluded,
    version_ids: resolveVersionIds(versions),
    generated_files: [
      BLOCK_FILE,
      PREVIEW_FILE,
      MANIFEST_FILE,
      INSTRUCTIONS_V1_FILE,
      INSTRUCTIONS_V2_FILE,
      OUTPUT_VARIABLES_FILE,
      PACKAGE_MANIFEST_FILE,
    ],
  };
  return `${JSON.stringify(manifestObject, null, 2)}\n`;
}

export function parseCliArgs(argv: string[]): CliArgs {
  let data = DEFAULT_DATA_PATH;
  let config = DEFAULT_CONFIG_PATH;
  let outDir = DEFAULT_OUT_DIR;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--data') {
      const value = argv[i + 1];
      if (!value) throw new Error('Missing value for --data');
      data = value;
      i += 1;
    } else if (arg.startsWith('--data=')) {
      data = arg.slice('--data='.length);
      if (!data) throw new Error('Missing value for --data');
    } else if (arg === '--config') {
      const value = argv[i + 1];
      if (!value) throw new Error('Missing value for --config');
      config = value;
      i += 1;
    } else if (arg.startsWith('--config=')) {
      config = arg.slice('--config='.length);
      if (!config) throw new Error('Missing value for --config');
    } else if (arg === '--out-dir') {
      const value = argv[i + 1];
      if (!value) throw new Error('Missing value for --out-dir');
      outDir = value;
      i += 1;
    } else if (arg.startsWith('--out-dir=')) {
      outDir = arg.slice('--out-dir='.length);
      if (!outDir) throw new Error('Missing value for --out-dir');
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { data, config, outDir };
}

function main(argv: string[]): number {
  let args: CliArgs;
  try {
    args = parseCliArgs(argv);
  } catch (error) {
    process.stderr.write(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }

  const dataPath = path.resolve(args.data);
  let raw: string;
  try {
    raw = readFileSync(dataPath, 'utf8');
  } catch {
    process.stderr.write(`Error: snapshot file not found or unreadable: ${args.data}\n`);
    return 1;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    process.stderr.write(`Error: invalid JSON in snapshot file: ${args.data}\n`);
    return 1;
  }

  const dataset = parsed as Partial<KnowledgeDataset> | null;
  if (
    !dataset ||
    typeof dataset !== 'object' ||
    !Array.isArray(dataset.branches) ||
    !Array.isArray(dataset.catalog_items)
  ) {
    process.stderr.write(
      'Error: snapshot must be a JSON object with "branches" and "catalog_items" arrays\n',
    );
    return 1;
  }

  let configRaw: string;
  try {
    configRaw = readFileSync(path.resolve(args.config), 'utf8');
  } catch {
    process.stderr.write(`Error: staging config file not found or unreadable: ${args.config}\n`);
    return 1;
  }
  let configParsed: unknown;
  try {
    configParsed = JSON.parse(configRaw);
  } catch {
    process.stderr.write(`Error: invalid JSON in staging config file: ${args.config}\n`);
    return 1;
  }
  if (!configParsed || typeof configParsed !== 'object' || Array.isArray(configParsed)) {
    process.stderr.write('Error: staging config must be a JSON object\n');
    return 1;
  }
  const config = configParsed as StagingConfig;
  const validation = validateStagingConfig(config);
  if (validation.errors.length > 0) {
    process.stderr.write(
      `Error: staging config validation failed: ${validation.errors.join(', ')}\n`,
    );
    return 1;
  }

  const outputs = composeKnowledgeOutputs(dataset as KnowledgeDataset, args.data);
  const knowledge = outputs.result;

  let instructionsV1: string;
  let instructionsV2: string;
  try {
    instructionsV1 = composeAgentInstructions({
      versionId: 'v1-hook-off',
      hookMode: 'off',
      knowledge,
      config,
      validation,
    });
    instructionsV2 = composeAgentInstructions({
      versionId: 'v2-hook-on',
      hookMode: 'on',
      knowledge,
      config,
      validation,
    });
  } catch (error) {
    process.stderr.write(
      `Error: could not compose agent instructions: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 1;
  }

  const outputVariables = buildOutputVariablesJson();
  const packageManifest = buildPackageManifest({
    knowledge,
    config,
    validation,
    dataPath: args.data,
    configPath: args.config,
  });

  const outDir = path.resolve(args.outDir);
  try {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(path.join(outDir, BLOCK_FILE), outputs.block, 'utf8');
    writeFileSync(path.join(outDir, PREVIEW_FILE), outputs.preview, 'utf8');
    writeFileSync(path.join(outDir, MANIFEST_FILE), outputs.manifest, 'utf8');
    writeFileSync(path.join(outDir, INSTRUCTIONS_V1_FILE), instructionsV1, 'utf8');
    writeFileSync(path.join(outDir, INSTRUCTIONS_V2_FILE), instructionsV2, 'utf8');
    writeFileSync(path.join(outDir, OUTPUT_VARIABLES_FILE), outputVariables, 'utf8');
    writeFileSync(path.join(outDir, PACKAGE_MANIFEST_FILE), packageManifest, 'utf8');
  } catch (error) {
    process.stderr.write(
      `Error: could not write generated files to ${args.outDir}: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 1;
  }

  const { result } = outputs;
  const includedBranches = result.included.filter((entry) => entry.type === 'branch').length;
  const includedCatalog = result.included.filter((entry) => entry.type === 'catalog').length;
  const knowledgeWarnings =
    result.warnings.length > 0 ? result.warnings.join(', ') : 'none';
  const configWarnings =
    validation.warnings.length > 0 ? validation.warnings.join(', ') : 'none';
  process.stdout.write(
    `Generated staging agent package from ${normalizeSourcePath(args.data)} and ${normalizeSourcePath(args.config)}: ${includedBranches} branch row(s) included, ${includedCatalog} catalog row(s) included, ${result.excluded.length} entry(ies) excluded. Knowledge warnings: ${knowledgeWarnings}. Config warnings: ${configWarnings}\n`,
  );
  return 0;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const modulePath = fileURLToPath(import.meta.url);
if (invokedPath && invokedPath === path.resolve(modulePath)) {
  const exitCode = main(process.argv.slice(2));
  if (exitCode !== 0) process.exitCode = exitCode;
}
