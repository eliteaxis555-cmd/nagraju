#!/usr/bin/env node
// Phase 9 local SEC-05 DPDP contract checker.
//
// Zero-dependency ESM using Node built-ins only (node:fs, node:path, node:url).
// No network, no fetch, no database, no hosted credentials, no env-file read,
// no subprocess and no secret printing. The script only reads local repository
// files and reports fixed boolean check names plus fixed status codes. It never
// prints file contents or secret values, and it never claims hosted/provider
// DPDP success: the flagged Phase 2 Nagaraj baseline stays a blocking hosted
// checkpoint until refreshed and verified with real calls.
//
// Usage:
//   node scripts/phase9-dpdp-check.mjs [--json] [--root <path>]
//
// Exit code: 0 when every local contract check is true and no secret-shaped
// literal was found; 1 otherwise (including missing files).

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DISCLOSURE_LITERAL =
  'This is an AI assistant, and this call may be recorded.';

export const HOSTED_WALKTHROUGH = 'pending_checkpoint';
export const LAUNCH_DISCLOSURE_GATE =
  'BLOCKED_PENDING_HOSTED_BASELINE_VERIFICATION';

export const LOCAL_CHECK_NAMES = [
  'hook_off_prompt_disclosure',
  'template_disclosure',
  'staging_config_default_disclosure',
  'launch_version_is_hook_off',
  'never_request_card_otp_password',
  'privacy_masking_exports',
  'sql_do_not_call_guards',
  'sql_callback_hours_guard',
  'sql_erase_contract',
  'flagged_baseline_documented',
];

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(SCRIPT_DIR, '..');

const PROMPT_FILE = 'supabase/agent/staging/generated/agent-instructions-v1-hook-off.md';
const TEMPLATE_FILE = 'supabase/agent/staging/agent-instructions.template.md';
const STAGING_CONFIG_FILE = 'supabase/agent/staging/staging-config.json';
const VERSIONS_FILE = 'supabase/agent/staging/versions.json';
const PRIVACY_FILE = 'supabase/functions/_shared/privacy.ts';
const MIGRATION_011 = 'supabase/migrations/011_apply_inbound_result.sql';
const MIGRATION_013 = 'supabase/migrations/013_dashboard_operations.sql';
const MIGRATION_016 = 'supabase/migrations/016_followups_callbacks_transfers.sql';
const RUNBOOK_PHASE2 = 'docs/runbook-phase2.md';

const CHECKED_FILES = [
  PROMPT_FILE,
  TEMPLATE_FILE,
  STAGING_CONFIG_FILE,
  VERSIONS_FILE,
  PRIVACY_FILE,
  MIGRATION_011,
  MIGRATION_013,
  MIGRATION_016,
  RUNBOOK_PHASE2,
];

function readText(root, relativePath) {
  try {
    return readFileSync(path.join(root, relativePath), 'utf8');
  } catch {
    return '';
  }
}

function readJson(root, relativePath) {
  try {
    return JSON.parse(readText(root, relativePath));
  } catch {
    return null;
  }
}

function sliceBetween(text, startNeedle, endNeedle) {
  const lower = text.toLowerCase();
  const start = lower.indexOf(startNeedle.toLowerCase());
  if (start < 0) return '';
  if (!endNeedle) return text.slice(start);
  const end = lower.indexOf(endNeedle.toLowerCase(), start + startNeedle.length);
  return end < 0 ? text.slice(start) : text.slice(start, end);
}

function normalizeWhitespace(text) {
  return text.replace(/\s+/g, ' ').trim();
}

function countForbiddenLiterals(texts) {
  const patterns = [
    /\bsk_[A-Za-z0-9_-]{10,}/g,
    /\bwhsec_[A-Za-z0-9]{10,}/g,
    /\bBearer\s+[A-Za-z0-9._-]{10,}/g,
    /\bSUPABASE_SERVICE_ROLE_KEY\s*=\s*[^\s'"]{8,}/g,
  ];
  let found = 0;
  for (const text of texts) {
    for (const pattern of patterns) {
      const matches = text.match(pattern);
      if (matches) found += matches.length;
    }
  }
  return found;
}

export function runDpdpCheck({ root = DEFAULT_ROOT } = {}) {
  const resolvedRoot = path.resolve(root);

  const prompt = readText(resolvedRoot, PROMPT_FILE);
  const template = readText(resolvedRoot, TEMPLATE_FILE);
  const stagingConfig = readJson(resolvedRoot, STAGING_CONFIG_FILE);
  const versions = readJson(resolvedRoot, VERSIONS_FILE);
  const privacy = readText(resolvedRoot, PRIVACY_FILE);
  const migration011 = readText(resolvedRoot, MIGRATION_011);
  const migration013 = readText(resolvedRoot, MIGRATION_013);
  const migration016 = readText(resolvedRoot, MIGRATION_016);
  const runbookPhase2 = readText(resolvedRoot, RUNBOOK_PHASE2);

  const promptNormalized = normalizeWhitespace(prompt);

  const hookOffPromptDisclosure = promptNormalized.includes(DISCLOSURE_LITERAL);

  const templateDisclosure =
    template.includes('{{GREETING}}') && template.includes('{{GREETING_RULE}}');

  const greetingDefault =
    stagingConfig && typeof stagingConfig.greeting_default === 'string'
      ? stagingConfig.greeting_default
      : '';
  const stagingConfigDefaultDisclosure = greetingDefault.includes(
    DISCLOSURE_LITERAL,
  );

  let launchVersionIsHookOff = false;
  if (versions && versions.launch_version === 'v1-hook-off' && Array.isArray(versions.versions)) {
    const launch = versions.versions.find(
      (entry) => entry && entry.id === 'v1-hook-off',
    );
    if (
      launch &&
      launch.is_launch === true &&
      typeof launch.instructions_file === 'string' &&
      launch.instructions_file.endsWith(
        'generated/agent-instructions-v1-hook-off.md',
      )
    ) {
      launchVersionIsHookOff = true;
    }
  }

  const neverRequestCardOtpPassword =
    /never ask for (?:card numbers?|cards),? otps?,? (?:or|and) passwords?/i.test(
      promptNormalized,
    ) &&
    /politely stop/i.test(promptNormalized) &&
    /do not repeat/i.test(promptNormalized);

  const privacyMaskingExports =
    /export\s+function\s+maskCardLikeDigits\s*\(/.test(privacy) &&
    /export\s+function\s+maskOtpLikeNumbers\s*\(/.test(privacy) &&
    /export\s+function\s+maskTranscript\s*\(/.test(privacy);

  const createFollowupBody = sliceBetween(
    migration016,
    'create or replace function public.create_followup',
    'revoke all on function public.create_followup',
  );
  const claimNowBody = sliceBetween(
    migration016,
    'create or replace function public.claim_followup_call_now',
    'revoke all on function public.claim_followup_call_now',
  );
  const claimDueBody = sliceBetween(
    migration016,
    'create or replace function public.claim_due_callbacks',
    'revoke all on function public.claim_due_callbacks',
  );
  const eraseContactBody = sliceBetween(
    migration013,
    'create or replace function public.erase_contact',
    'revoke all on function public.erase_contact',
  );

  const orsDoNotCall = /do_not_call\s*=\s*coalesce\(c\.do_not_call,\s*false\)\s*or\s*v_do_not_call/.test(
    migration011,
  );
  const cancelsOpenOutboundFollowups =
    /if\s+v_do_not_call\s+then[\s\S]{0,600}update\s+public\.followups[\s\S]{0,400}status\s*=\s*'cancelled'/i.test(
      migration011,
    );
  const hasContactDoNotCallRefusal = /raise\s+exception\s+'contact_do_not_call'/.test(
    createFollowupBody,
  );
  const hasDoNotCallCancel =
    /last_error_code\s*=\s*'do_not_call'/.test(migration016);
  const claimNowChecksDncAndBlocked =
    /do_not_call/.test(claimNowBody) &&
    /blocked/.test(claimNowBody) &&
    /contact_not_callable/.test(claimNowBody);
  const claimDueChecksDnc =
    /coalesce\(c\.do_not_call,\s*false\)/.test(claimDueBody) &&
    /last_error_code\s*=\s*'do_not_call'/.test(claimDueBody);

  const sqlDoNotCallGuards =
    orsDoNotCall &&
    cancelsOpenOutboundFollowups &&
    hasContactDoNotCallRefusal &&
    hasDoNotCallCancel &&
    claimNowChecksDncAndBlocked &&
    claimDueChecksDnc;

  const hasCallbackOpenAt =
    /create\s+or\s+replace\s+function\s+public\.callback_open_at\s*\(/i.test(
      migration016,
    );
  const createFollowupRejectsDnc = hasContactDoNotCallRefusal;
  const claimNowRejectsDncBlocked = claimNowChecksDncAndBlocked;
  const claimDueChecksCallbackHours = /public\.callback_open_at\s*\(/.test(
    claimDueBody,
  );

  const sqlCallbackHoursGuard =
    hasCallbackOpenAt &&
    createFollowupRejectsDnc &&
    claimNowRejectsDncBlocked &&
    claimDueChecksCallbackHours;

  const eraseUpdatesTicketsAnonymised =
    /update\s+public\.tickets[\s\S]{0,400}contact_id\s*=\s*null[\s\S]{0,200}source_call_id\s*=\s*null[\s\S]{0,200}summary\s*=\s*'Contact erased'/.test(
      eraseContactBody,
    );
  const sqlEraseContract =
    /create\s+or\s+replace\s+function\s+public\.erase_contact\s*\(/i.test(
      migration013,
    ) &&
    /'contact_erase'/.test(eraseContactBody) &&
    /delete\s+from\s+public\.contacts/.test(eraseContactBody) &&
    /delete\s+from\s+public\.calls/.test(eraseContactBody) &&
    /delete\s+from\s+public\.contact_notes/.test(eraseContactBody) &&
    /delete\s+from\s+public\.followups/.test(eraseContactBody) &&
    eraseUpdatesTicketsAnonymised;

  const flaggedBaselineDocumented =
    runbookPhase2.includes('No AI disclosure') &&
    runbookPhase2.includes('No recording disclosure') &&
    runbookPhase2.includes('Nagaraj');

  const localChecks = {
    hook_off_prompt_disclosure: hookOffPromptDisclosure,
    template_disclosure: templateDisclosure,
    staging_config_default_disclosure: stagingConfigDefaultDisclosure,
    launch_version_is_hook_off: launchVersionIsHookOff,
    never_request_card_otp_password: neverRequestCardOtpPassword,
    privacy_masking_exports: privacyMaskingExports,
    sql_do_not_call_guards: sqlDoNotCallGuards,
    sql_callback_hours_guard: sqlCallbackHoursGuard,
    sql_erase_contract: sqlEraseContract,
    flagged_baseline_documented: flaggedBaselineDocumented,
  };

  const forbiddenLiteralsFound = countForbiddenLiterals(
    CHECKED_FILES.map((relativePath) => readText(resolvedRoot, relativePath)),
  );

  const allLocalChecksPass = LOCAL_CHECK_NAMES.every(
    (name) => localChecks[name] === true,
  );

  return {
    ok: allLocalChecksPass && forbiddenLiteralsFound === 0,
    local_contract_checks: localChecks,
    hosted_walkthrough: HOSTED_WALKTHROUGH,
    launch_disclosure_gate: LAUNCH_DISCLOSURE_GATE,
    forbidden_literals_found: forbiddenLiteralsFound,
  };
}

function parseArgs(argv) {
  let asJson = false;
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      asJson = true;
    } else if (arg === '--root') {
      const value = argv[i + 1];
      if (value) {
        root = path.resolve(value);
        i += 1;
      }
    }
  }
  return { asJson, root };
}

function printHuman(result) {
  const lines = [];
  lines.push('Phase 9 local SEC-05 DPDP contract check');
  lines.push(`ok: ${result.ok}`);
  lines.push('local_contract_checks:');
  for (const name of LOCAL_CHECK_NAMES) {
    lines.push(`  ${name}: ${result.local_contract_checks[name]}`);
  }
  lines.push(`hosted_walkthrough: ${result.hosted_walkthrough}`);
  lines.push(`launch_disclosure_gate: ${result.launch_disclosure_gate}`);
  lines.push(`forbidden_literals_found: ${result.forbidden_literals_found}`);
  process.stdout.write(lines.join('\n') + '\n');
}

function main() {
  const { asJson, root } = parseArgs(process.argv.slice(2));
  const result = runDpdpCheck({ root });
  if (asJson) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } else {
    printHuman(result);
  }
  process.exitCode = result.ok ? 0 : 1;
}

const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const modulePath = fileURLToPath(import.meta.url);
if (entryPath && entryPath.toLowerCase() === modulePath.toLowerCase()) {
  main();
}
