// Zero-dependency static contract tests for the Phase 6 Agent screen
// (UI-10, KNOW-04, OPS-02). Run with:
//   node --test tests/phase6-agent-ui.test.mjs
//
// Only reads source files and imports the pure helper modules. No network,
// database, environment files, installed packages or JSX runtime are used.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AGENT_OUTPUT_VARIABLE_NAMES,
  buildAgentModesBody,
  buildReleaseBody,
  buildRollbackBody,
  currentCallCountLabel,
  validateReleaseForm,
  versionsForRollback,
} from '../src/lib/agent.mjs';
import { outOfDateState, isStagingTested } from '../src/lib/knowledge.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');
const pagePath = 'src/app/agent/page.jsx';
const page = read(pagePath);

function assertIncludes(source, needles, label = 'page') {
  for (const needle of needles) {
    assert.ok(source.includes(needle), `${label} should include ${needle}`);
  }
}

// ---------------------------------------------------------------------------
// Static client route + allowed imports + no new dependencies
// ---------------------------------------------------------------------------

test('Agent page is a static-use-client route with only react, next/link and local helper imports', () => {
  assert.ok(existsSync(path.join(root, pagePath)));
  assert.ok(page.startsWith("'use client';"));
  assert.ok(page.includes('export default function AgentPage()'));

  const imports = [...page.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1]);
  assert.deepEqual([...new Set(imports)].sort(), [
    '../../lib/admin-capabilities.mjs',
    '../../lib/agent.mjs',
    '../../lib/edge-client.mjs',
    '../../lib/ist.mjs',
    '../../lib/knowledge.mjs',
    '../../lib/session-context.jsx',
    'next/link',
    'react',
  ]);
  assert.ok(!page.includes('@supabase/supabase-js'));
  assert.ok(!page.includes('next/image'));
  assert.ok(!page.includes('next/navigation'));
  assert.ok(!page.includes('use server'));
  assert.ok(!page.includes('cookies('));
  assert.ok(!page.includes('headers('));
  assert.ok(!page.includes('Suspense'));
  assert.ok(!page.includes('useSearchParams'));
  assert.ok(!page.includes('generateStaticParams'));
  assert.ok(!/\bfetch\s*\(/.test(page));
  assert.ok(!page.includes('export const revalidate'));
});

// ---------------------------------------------------------------------------
// RLS reads and role-gated manager tables
// ---------------------------------------------------------------------------

test('Agent page reads allowlisted settings/agents/agent_versions columns and limits under RLS', () => {
  assertIncludes(page, [
    "from('settings')",
    '.select(',
    "'deployment_id, deployment_status, deployment_app_version, deployment_synced_at, active_version_patch_verified, catalog_version, published_catalog_version, start_hook_mode, ticket_tool_mode, sarvam_org_id, sarvam_workspace_id'",
    ".eq('id', 1)",
    '.maybeSingle()',
    "from('agents')",
    "select('id, sarvam_app_id, name, app_version')",
    ".order('sarvam_app_id', { ascending: true })",
    '.limit(10)',
    "from('agent_versions')",
    "select('app_version, catalog_version, hook_mode, note, changed_by, created_at')",
    ".order('created_at', { ascending: false })",
    '.limit(50)',
    'Promise.all([',
  ]);
  assert.ok(page.includes("useDashboardSession"));
  assert.ok(page.includes('useCallback'));
  assert.ok(page.includes('useEffect'));
  assert.ok(page.includes('useRef'));
  assert.ok(page.includes('useState'));
});

test('Manager-only knowledge_publications and audit_log queries are capability-gated and agent/viewer never run them', () => {
  assert.match(
    page,
    /canManage\(profile\?\.role, 'manageRelease'\)\s*\?\s*client\s*\.from\('knowledge_publications'\)/,
  );
  assert.match(
    page,
    /canManage\(profile\?\.role, 'manageRelease'\)\s*\?\s*client\s*\.from\('audit_log'\)/,
  );
  assert.ok(
    page.includes(
      "select(\n              'id, catalog_version, applied_agent_version, applied_app_id, applied_at, staging_tested_at, note, created_at',\n            )",
    ),
  );
  assert.ok(page.includes('.limit(10)'));
  const publicationsBlockStart = page.indexOf("from('knowledge_publications')");
  const publicationsBlockEnd = page.indexOf("from('audit_log')");
  assert.ok(publicationsBlockStart >= 0 && publicationsBlockEnd > publicationsBlockStart);
  const publicationsBlock = page.slice(publicationsBlockStart, publicationsBlockEnd);
  assert.ok(publicationsBlock.includes(".order('created_at', { ascending: false })"));
  assert.ok(!publicationsBlock.includes('.limit(10)'));
  assert.ok(
    page.includes('Load all publication rows so staging-tested status for an older target'),
  );
  assert.ok(
    page.includes("select('action, entity_id, before, after, created_at')"),
  );
  assert.ok(page.includes(".like('action', 'deployment_%')"));
  assert.ok(page.includes(".order('created_at', { ascending: false })"));
  assert.ok(page.includes('.limit(30)'));
  assert.equal((page.match(/Promise\.resolve\(\{ data: \[\], error: null \}\)/g) || []).length, 2);
  assert.ok(page.includes('knowledge_publications'));
  assert.ok(page.includes('audit_log'));
});

// ---------------------------------------------------------------------------
// Configured detection and honest deployment status display
// ---------------------------------------------------------------------------

test('Configured detection requires all three non-empty string IDs and never renders them raw', () => {
  assert.match(page, /function deploymentConfigured\(settings\)/);
  assertIncludes(page, [
    "typeof settings.sarvam_org_id === 'string'",
    "settings.sarvam_org_id.trim() !== ''",
    "typeof settings.sarvam_workspace_id === 'string'",
    "settings.sarvam_workspace_id.trim() !== ''",
    "typeof settings.deployment_id === 'string'",
    "settings.deployment_id.trim() !== ''",
    'const configured = deploymentConfigured(settings);',
  ]);
  assert.ok(!/\{\s*settings\.sarvam_org_id\s*\}/.test(page));
  assert.ok(!/\{\s*settings\.sarvam_workspace_id\s*\}/.test(page));
  assert.ok(!/\{\s*settings\.deployment_id\s*\}/.test(page));
  assert.ok(!/sarvam_org_id\s*}\s*</.test(page));
  assert.equal((page.match(/settings\.sarvam_org_id/g) || []).length, 2);
  assert.equal((page.match(/settings\.sarvam_workspace_id/g) || []).length, 2);
  assert.equal((page.match(/settings\.deployment_id/g) || []).length, 2);
  assert.ok(page.includes("'Not configured'"));
  assert.ok(page.includes('Deployment is not configured yet.'));
});

test('Deployment status card shows configured status/version/last-sync with honest fallbacks and call count explanation', () => {
  assertIncludes(page, [
    'deploymentStatusLabel(settings.deployment_status)',
    "'Not configured'",
    "'Unknown'",
    "'Not synced'",
    'settings.deployment_app_version',
    'formatIst(settings.deployment_synced_at)',
    'currentCallCountLabel(',
    "syncState ? syncState.currentCallCount : null",
    'Current call count',
    'Version in use',
    'Last sync',
    'Deployment status',
    'deployment_synced_at',
  ]);
  assert.match(
    page,
    /const versionInUseText =\s*configured &&\s*settings &&\s*settings\.deployment_app_version !== null &&\s*settings\.deployment_app_version !== undefined\s*\?\s*String\(settings\.deployment_app_version\)\s*:\s*'Unknown';/,
  );
  assert.match(
    page,
    /const lastSyncText =\s*configured &&\s*settings &&\s*settings\.deployment_synced_at !== null &&\s*settings\.deployment_synced_at !== undefined\s*\?\s*formatIst\(settings\.deployment_synced_at\)\s*:\s*'Not synced';/,
  );
  assert.match(page, /const deploymentStatusText = configured\s*\?\s*deploymentStatusLabel\(settings\.deployment_status\)\s*:\s*'Not configured';/);

  const expectedExplanation =
    'calls started in the last 15 minutes plus rows without end time; in-progress calls are recorded after they end';
  assert.ok(currentCallCountLabel(0).includes(expectedExplanation));
  assert.ok(currentCallCountLabel(null).includes(expectedExplanation));
  assert.equal(currentCallCountLabel(null), `Current call count unavailable - ${expectedExplanation}.`);
});

// ---------------------------------------------------------------------------
// Knowledge versions, publications, agent records and variables
// ---------------------------------------------------------------------------

test('Knowledge versions card displays catalog/published versions, out-of-date state and /publish link', () => {
  assertIncludes(page, [
    'outOfDateState(',
    'settings ? settings.catalog_version ?? null : null',
    'settings ? settings.published_catalog_version ?? null : null',
    'knowledgeState.outOfDate',
    "knowledgeState.message || 'Agent knowledge is out of date'",
    'Published knowledge version',
    'Catalog version',
    'Publish to agent',
    'href="/publish"',
    'managePublish ?',
    'canManage(profile?.role, \'publishKnowledge\')',
    'Latest publication',
    'latestPublication.applied_agent_version',
    'isStagingTested(latestPublication)',
    'latestPublication.staging_tested_at',
    'No knowledge publications recorded yet.',
    'isStagingTested',
  ]);
  assert.ok(page.includes("'Agent knowledge is out of date'"));
  assert.match(page, /managePublish \? \([\s\S]{0,300}<Link className="btn btn-primary" href="\/publish">/);
});

test('Agent records, recorded agent_versions list and 26 output variable names are rendered', () => {
  assert.equal(AGENT_OUTPUT_VARIABLE_NAMES.length, 26);
  assert.ok(page.includes('AGENT_OUTPUT_VARIABLE_NAMES.map((name) =>'));
  assert.ok(page.includes('AGENT_OUTPUT_VARIABLE_NAMES.length'));
  assertIncludes(page, [
    'agent.sarvam_app_id',
    'agent.name',
    'agent.app_version',
    'entry.app_version',
    'entry.catalog_version',
    'entry.hook_mode',
    'entry.note',
    'formatIst(entry.created_at)',
    'No agent records yet.',
    'No agent versions recorded yet.',
    'Recorded agent versions',
    'Output variables',
  ]);
});

// ---------------------------------------------------------------------------
// Switches
// ---------------------------------------------------------------------------

test('Switches show current modes and admin/manager-only form with exact payload and LIVE-07 helper text', () => {
  assertIncludes(page, [
    'modeLabel(settings ? settings.start_hook_mode : \'\')',
    'modeLabel(settings ? settings.ticket_tool_mode : \'\')',
    'START_HOOK_MODES.map((mode) =>',
    'TICKET_TOOL_MODES.map((mode) =>',
    'buildAgentModesBody({ startHookMode, ticketToolMode })',
    "invokeDashboardFunction(client, 'agent-modes', body)",
    'disabled={savingModes || actionBusy !== \'\'}',
    'const manageModes = canManage(profile?.role, \'manageAgentModes\');',
    '{manageModes ? (',
    'Only admins and managers can change the switches; this view is read-only.',
    'savingModes ? \'Saving…\' : \'Save switches\'',
    'Lite and endpoint modes are recorded in settings',
    'START_HOOK_MODE',
    'TICKET_TOOL_MODE',
    'Edge secrets',
    'operator aligns',
    'next call',
    'committed agent version',
    'guarded release',
    'LIVE-07',
    'Agent mode switches saved in settings.',
  ]);
  assert.match(page, /if \(result && result\.ok\) \{[\s\S]{0,800}await load\(\);/);
  assert.ok(page.includes("if (!canManage(profile?.role, 'manageAgentModes'))"));
  assert.ok(!page.includes('localStorage'));
  assert.ok(!page.includes('sessionStorage'));
});

// ---------------------------------------------------------------------------
// Sync / Pause / Resume controls and error safety
// ---------------------------------------------------------------------------

test('Sync, Pause and Resume controls are manager-only, confirmed and invoke exact Edge payloads', () => {
  assertIncludes(page, [
    'const manageRelease = canManage(profile?.role, \'manageRelease\');',
    "invokeDashboardFunction(client, 'deployment-sync', {})",
    "invokeDashboardFunction(client, 'deployment-pause', {})",
    "invokeDashboardFunction(client, 'deployment-resume', {})",
    'Sync deployment status',
    'Refresh status',
    'I confirm I want to pause the live deployment',
    'I confirm I want to resume the live deployment',
    'pauseConfirm',
    'resumeConfirm',
    'setPauseConfirm(false)',
    'setResumeConfirm(false)',
    'disabled={actionBusy !== \'\' || !pauseConfirm || !configured}',
    'disabled={actionBusy !== \'\' || !resumeConfirm || !configured}',
    '{manageRelease ? (',
    'Only admins and managers can sync, pause or resume the deployment.',
    'Deployment pause succeeded.',
    'Deployment resume succeeded.',
    'Deployment status refreshed.',
  ]);
  assert.match(page, /if \(!pauseConfirm\)/);
  assert.match(page, /if \(!resumeConfirm\)/);
  assert.match(page, /setActionBusy\('pause'\)/);
  assert.match(page, /setActionBusy\('resume'\)/);
  assert.match(page, /setActionBusy\('sync'\)/);
  assert.match(page, /if \(result && result\.ok\) \{[\s\S]{0,1200}Observed status:/);
  assert.ok(page.includes('disabled={actionBusy !== \'\'}'));
  assert.ok(page.includes('onClick={() => runSync({ manual: true })}'));
});

test('Auto sync runs once on mount for managers and surfaces honest not-configured/provider errors', () => {
  assertIncludes(page, [
    'const autoSyncRef = useRef(\'\');',
    'if (autoSyncRef.current === key) return;',
    'autoSyncRef.current = key;',
    'runSync({ manual: false });',
    "if (!canManage(profile.role, 'manageRelease')) return;",
    "if (data.configured === false)",
    'Deployment is not configured yet; no provider status was fetched.',
    "deployment_not_configured: 'Deployment is not configured yet; no provider action was performed.'",
    "provider_error: 'The deployment provider did not confirm success. Nothing was marked as succeeded; try again.'",
    "forbidden: 'You do not have permission to perform this action.'",
    "'Could not complete the action. Try again.'",
    'setActionError(safeErrorMessage(resultErrorCode(result)));',
  ]);
  assert.match(page, /useEffect\(\(\) => \{[\s\S]{0,700}runSync\(\{ manual: false \}\);[\s\S]{0,120}\}, \[status, client, profile, runSync\]\);/);
  assert.match(page, /if \(result && result\.ok\) \{[\s\S]*?\} else \{\s*setActionError\(safeErrorMessage\(resultErrorCode\(result\)\)\);\s*await load\(\);\s*\}/);
  assert.ok(!page.includes('result.ok ||'));
  assert.ok(!page.includes('error.message'));
  assert.ok(!page.includes('String(error)'));
});

test('Safe error mappings include all release and action codes without leaking raw backend text', () => {
  assertIncludes(page, [
    'confirmation_required',
    'staging_test_required',
    'target_version_not_recorded',
    'already_on_version',
    'active_patch_not_verified',
    'deployment_not_configured',
    'provider_error',
    'forbidden',
    'invalid_request',
    'invalid_payload',
    'network_error',
    'missing_config',
    'internal_error',
    'function safeErrorMessage(code)',
    'function resultErrorCode(result)',
    "return 'Could not complete the action. Try again.';",
  ]);
  assert.ok(
    page.includes(
      "staging_test_required: 'This version must be recorded as staging tested before release or rollback.',",
    ),
  );
  assert.ok(!page.includes('JSON.stringify'));
  assert.ok(!page.includes('error.message'));
});

// ---------------------------------------------------------------------------
// Guarded release and rollback
// ---------------------------------------------------------------------------

test('Guarded Release derives target options, gates active_patch, confirmation and staging test, then posts exact body', () => {
  assertIncludes(page, [
    'function uniqueVersionOptions(versions)',
    'const releaseVersionOptions = uniqueVersionOptions(agentVersions);',
    'Version ${option.app_version} · catalog ${catalog} · ${hook} hook · ${created}',
    'const activePatchVerified = settings ? settings.active_version_patch_verified === true : false;',
    '{activePatchVerified ? (',
    '<option value="active_patch">Active PATCH (operator verified)</option>',
    "Active PATCH not verified — pause → update → resume only.",
    'procedural operator-only gate',
    'safe default is pause →',
    'useState(\'pause_resume\')',
    'const [releaseConfirm, setReleaseConfirm] = useState(false);',
    'I confirm this is a quiet hour and this version was tested on staging',
    'function stagingTestedForVersion(publications, targetVersion)',
    'return publications.some((p) => p.applied_agent_version === targetVersion && p.staging_tested_at != null);',
    'validateReleaseForm({',
    "action: 'release',",
    'targetVersion,',
    'strategy: releaseStrategy,',
    'confirm: releaseConfirm,',
    'activePatchVerified,',
    'stagingTested,',
    'currentAppVersion,',
    'const body = buildReleaseBody(validation.value);',
    "invokeDashboardFunction(client, 'deployment-release', body)",
    'setReleaseSaving(true)',
    'setReleaseSaving(false)',
    'disabled={releaseSaving || actionBusy !== \'\' || !configured}',
    'Release succeeded: version ${from} → ${to}. ${currentCallCountLabel(count)}',
    'data.from_app_version',
    'data.to_app_version',
    'data.current_call_count',
    'Latest staging-tested publication',
    'No staging-tested publication recorded yet.',
    'Staging tested for the selected target version: No — mark this version staging tested on Publish before release.',
  ]);
  assert.match(page, /const releaseStagingTested = stagingTestedForVersion\(publications, releaseTargetVersion\);/);
  assert.ok(!page.includes('staging_tested_at != null ||'));
  assert.ok(!page.includes('applied_agent_version === releaseTarget'));
});

test('Rollback uses versionsForRollback, same strategy/confirm gates and rollback release body', () => {
  assertIncludes(page, [
    'const rollbackVersions = versionsForRollback(agentVersions, currentAppVersion);',
    "{rollbackVersions.map((version) => (",
    'Rollback target version',
    'Rollback strategy',
    'const [rollbackStrategy, setRollbackStrategy] = useState(\'pause_resume\');',
    'const [rollbackConfirm, setRollbackConfirm] = useState(false);',
    'I confirm this is a quiet hour and this version was tested on staging',
    'validateReleaseForm({',
    "action: 'rollback',",
    'strategy: rollbackStrategy,',
    'confirm: rollbackConfirm,',
    'const body = buildRollbackBody(validation.value);',
    "invokeDashboardFunction(client, 'deployment-release', body)",
    'setRollbackSaving(true)',
    'setRollbackSaving(false)',
    'disabled={rollbackSaving || actionBusy !== \'\' || !configured}',
    'Rollback succeeded: version ${from} → ${to}. ${currentCallCountLabel(count)}',
    'No earlier recorded versions are available for rollback.',
    'const rollbackTargetVersion = parseVersion(rollbackTarget);',
    'const rollbackStagingTested = stagingTestedForVersion(publications, rollbackTargetVersion);',
    'Staging tested for the selected target version: No — mark this version staging tested on Publish before rollback.',
  ]);
  assert.match(page, /\{activePatchVerified \? \(\s*<option value="active_patch">Active PATCH \(operator verified\)<\/option>\s*\) : null\}/g);
  assert.equal((page.match(/<option value="active_patch">/g) || []).length, 2);
});

// ---------------------------------------------------------------------------
// Deployment log
// ---------------------------------------------------------------------------

test('Recent deployment log renders allowlisted audit rows safely in IST with an honest empty state', () => {
  assertIncludes(page, [
    'function readAuditRow(row)',
    'before.from_status',
    'before.from_app_version',
    'after.to_status',
    'after.observed_status',
    'after.to_app_version',
    'after.observed_app_version',
    'after.current_call_count',
    'after.error_code',
    'entityId: displayAuditValue(safeRow.entity_id)',
    'function deploymentStepLabel(step)',
    'function auditStatusLabel(status)',
    'Recent deployment log',
    'No deployment activity recorded yet.',
    'Deployment ID',
    'From status',
    'From version',
    'To status',
    'To version',
    'Call count',
    'Error code',
    'formatIst(view.createdAt)',
    'scope="col"',
    'auditRows.length === 0',
    '{auditRows.map((row, index) => {',
  ]);
  assert.ok(page.includes('entity_id'));
  assert.ok(!page.includes('user_id'));
  assert.ok(!page.includes('created_by'));
  assert.ok(!page.includes('JSON.stringify(row'));
});

// ---------------------------------------------------------------------------
// States, accessibility, hygiene and allowed Edge functions
// ---------------------------------------------------------------------------

test('Agent page has semantic headings, labelled controls, loading/error/status states and IST note', () => {
  assertIncludes(page, [
    '<h1>AI receptionist</h1>',
    'Times shown in IST',
    "Checking session…",
    'Loading agent screen…',
    'Could not load the agent screen. Try again.',
    'Retry',
    'role="status"',
    'role="alert"',
    'aria-live="polite"',
    'onClick={() => load()}',
    'aria-label="Agent output variables"',
    'aria-label="Scrollable agent records table"',
    'aria-label="Scrollable agent versions table"',
    'aria-label="Scrollable recent deployment log table"',
    'className="table-wrap"',
    'tabIndex={0}',
    'className="notice notice-ok"',
    'className="notice notice-error"',
    'className="notice notice-warn"',
  ]);
  for (const label of [
    'Deployment status',
    'Knowledge versions',
    'Switches',
    'Agent records and output variables',
    'Guarded release',
    'Rollback',
    'Recent deployment log',
  ]) {
    assert.ok(page.includes(`>${label}\n`) || page.includes(`>${label}</h2>`) || page.includes(label), `missing heading ${label}`);
  }
  for (const id of [
    'start-hook-mode',
    'ticket-tool-mode',
    'pause-confirm',
    'resume-confirm',
    'release-target',
    'release-strategy',
    'release-confirm',
    'rollback-target',
    'rollback-strategy',
    'rollback-confirm',
  ]) {
    assert.ok(page.includes(`id="${id}"`), `missing control id ${id}`);
    assert.ok(page.includes(`htmlFor="${id}"`), `missing label htmlFor ${id}`);
  }
});

test('Agent page allows only the five Edge functions and performs no direct writes, provider calls, logging, storage or env reads', () => {
  const names = [...page.matchAll(/invokeDashboardFunction\(client,\s*'([^']+)'/g)].map(
    (match) => match[1],
  );
  assert.deepEqual([...new Set(names)].sort(), [
    'agent-modes',
    'deployment-pause',
    'deployment-release',
    'deployment-resume',
    'deployment-sync',
  ]);
  for (const writeCall of ['.insert(', '.update(', '.delete(', '.upsert(', '.rpc(']) {
    assert.ok(!page.includes(writeCall), `page must not call ${writeCall}`);
  }
  for (const forbidden of [
    'console.',
    'localStorage',
    'sessionStorage',
    'dangerouslySetInnerHTML',
    'innerHTML',
    'process.env',
    'NEXT_PUBLIC_',
    '@supabase/supabase-js',
    'service_role',
    'window.',
    'window.confirm',
    'window.alert',
    'api.sarvam',
    'sarvam.ai',
    'Authorization',
    'Bearer ',
    'createClient',
  ]) {
    assert.ok(!page.includes(forbidden), `page must not include ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(page));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(page));
  assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(page));
  assert.ok(!/eval\s*\(/.test(page));
});

// ---------------------------------------------------------------------------
// Pure helper contract checks used by the page
// ---------------------------------------------------------------------------

test('Pure release/mode helpers enforce the exact body shapes and guards the page relies on', () => {
  const releaseInput = {
    action: 'release',
    targetVersion: 4,
    strategy: 'pause_resume',
    confirm: true,
    activePatchVerified: false,
    stagingTested: true,
    currentAppVersion: 3,
  };
  const releaseValid = validateReleaseForm(releaseInput);
  assert.equal(releaseValid.ok, true);
  assert.deepEqual(buildReleaseBody(releaseValid.value), {
    action: 'release',
    target_app_version: 4,
    strategy: 'pause_resume',
    confirm: true,
  });

  const rollbackInput = { ...releaseInput, action: 'rollback', targetVersion: 2 };
  const rollbackValid = validateReleaseForm(rollbackInput);
  assert.equal(rollbackValid.ok, true);
  assert.deepEqual(buildRollbackBody(rollbackValid.value), {
    action: 'rollback',
    target_app_version: 2,
    strategy: 'pause_resume',
    confirm: true,
  });

  assert.equal(validateReleaseForm({ ...releaseInput, stagingTested: false }).ok, false);
  const rollbackUntested = validateReleaseForm({ ...rollbackInput, stagingTested: false });
  assert.equal(rollbackUntested.ok, false);
  assert.ok(
    rollbackUntested.errors.includes(
      'Target version must be staging tested before release or rollback',
    ),
  );
  assert.equal(validateReleaseForm({ ...releaseInput, confirm: false }).ok, false);
  assert.equal(
    validateReleaseForm({ ...releaseInput, strategy: 'active_patch', activePatchVerified: false }).ok,
    false,
  );
  assert.equal(
    validateReleaseForm({ ...rollbackInput, targetVersion: 3, currentAppVersion: 3 }).ok,
    false,
  );

  assert.deepEqual(buildAgentModesBody({ startHookMode: 'full', ticketToolMode: 'lite' }), {
    start_hook_mode: 'full',
    ticket_tool_mode: 'lite',
  });
  assert.equal(buildAgentModesBody({ startHookMode: 'bogus', ticketToolMode: 'on' }), null);

  assert.deepEqual(
    versionsForRollback(
      [{ app_version: 5 }, { app_version: 4 }, { app_version: 4 }, { app_version: 2 }],
      5,
    ),
    [4, 2],
  );

  assert.equal(isStagingTested({ staging_tested_at: '2026-12-20T10:00:00Z' }), true);
  assert.equal(isStagingTested({ staging_tested_at: null }), false);
  const stale = outOfDateState(5, 4);
  assert.equal(stale.outOfDate, true);
  assert.equal(stale.message, 'Agent knowledge is out of date');
  assert.equal(outOfDateState(4, 4).outOfDate, false);
});
