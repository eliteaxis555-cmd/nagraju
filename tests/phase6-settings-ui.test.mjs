// Zero-dependency tests for the Phase 6 Settings screen (UI-13).
// Run with: node --test tests/phase6-settings-ui.test.mjs
//
// Task 1: static contract and pure-helper assertions for src/app/settings/page.jsx
// role gate, RLS settings read, eight validated section forms and
// settings-update saves. Task 2 appends admin-only users & roles coverage.
// Synthetic values only; no network, database, env-file or dependency reads.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DAY_LABELS,
  SCORING_BAND_KEYS,
  SCORING_SEED_BANDS,
  SCORING_SEED_WEIGHTS,
  SCORING_WEIGHT_KEYS,
  SLA_PRIORITY_KEYS,
  settingsFormFromRow,
  validateSettingsForm,
} from '../src/lib/editors.mjs';
import { canManage } from '../src/lib/admin-capabilities.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');
const pagePath = 'src/app/settings/page.jsx';
const pageSource = () => read(pagePath);

const SETTINGS_COLUMNS = [
  'languages',
  'callback_auto_enabled',
  'callback_start',
  'callback_end',
  'callback_days',
  'callback_max_attempts',
  'callback_gap_minutes',
  'callback_max_days_ahead',
  'callback_default_time',
  'sla_hours',
  'merge_tickets_hours',
  'missed_call_task',
  'scoring',
  'audio_mode',
  'audio_archive_cap_mb',
  'digest_enabled',
  'digest_time',
  'alert_email',
  'alert_whatsapp',
  'low_balance_amount',
  'negative_grace',
  'mask_pii',
];

const SECTION_CONTRACTS = [
  {
    key: 'languages',
    title: 'Languages',
    saveLabel: 'Save Languages',
    note: 'The agent cannot go live until languages are named and speech tested in each.',
  },
  {
    key: 'callback',
    title: 'Callback rules',
    saveLabel: 'Save Callback rules',
    note: 'Automatic callbacks are delivered in Phase 7',
  },
  {
    key: 'sla',
    title: 'Due times',
    saveLabel: 'Save Due times',
    note: 'Due times are set only when configured.',
  },
  {
    key: 'merge',
    title: 'Merging window',
    saveLabel: 'Save Merging window',
    note: 'Leave blank to turn off ticket merging.',
  },
  {
    key: 'scoring',
    title: 'Scoring weights & bands',
    saveLabel: 'Save Scoring weights & bands',
    note: 'Scores run from 0 to 100.',
  },
  {
    key: 'audio',
    title: 'Audio',
    saveLabel: 'Save Audio',
    note: 'Audio archive and eviction jobs are delivered in Phase 8.',
  },
  {
    key: 'notifications',
    title: 'Notifications',
    saveLabel: 'Save Notifications',
    note: 'wired in Phase 8',
  },
  {
    key: 'pii',
    title: 'PII masking',
    saveLabel: 'Save PII masking',
    note: 'Transcripts are masked before saving; audio is not masked.',
  },
];

// ---------------------------------------------------------------------------
// Task 1 - Settings role gate, RLS read and eight validated section forms
// ---------------------------------------------------------------------------

test('Settings page is a client route gated to admin/manager with zero pre-auth data calls', () => {
  const source = pageSource();
  assert.ok(source.startsWith("'use client';"));
  for (const needle of [
    'useDashboardSession',
    'useCallback',
    'useEffect',
    'useRef',
    'useState',
    "from '../../lib/session-context.jsx'",
    "from '../../lib/edge-client.mjs'",
    "from '../../lib/admin-capabilities.mjs'",
    "canManage(profile?.role, 'viewSettings')",
    "canManage(profile?.role, 'manageSettings')",
  ]) {
    assert.ok(source.includes(needle), `page should include ${needle}`);
  }

  // Non-authorised roles render a plain notice before any data-loading view.
  assert.ok(source.includes("if (!canViewSettings || !canEditSettings) {"));
  assert.ok(
    source.includes(
      'You are not authorised to view Settings. Settings are available to admins and managers',
    ),
  );
  assert.ok(source.includes('Settings are available to admins and managers'));
  assert.ok(source.includes('only.'));

  // Loading is gated inside the callback and the effect for admin/manager only.
  assert.match(
    source,
    /const loadSettings = useCallback\(async \(\) => \{\s*if \(!client \|\| status !== 'active' \|\| !canManage\(profile\?\.role, 'viewSettings'\)\) return;/,
  );
  assert.match(
    source,
    /if \(status === 'active' && client && canManage\(profile\?\.role, 'viewSettings'\)\) \{\s*loadSettings\(\);/,
  );
  assert.ok(
    source.indexOf("if (!client || status !== 'active' || !canManage(profile?.role, 'viewSettings')) return;") <
      source.indexOf("from('settings')"),
    'role guard must precede the Supabase read',
  );
  assert.equal((source.match(/\.from\('settings'\)/g) || []).length, 1);
  assert.ok(!source.includes('Suspense'));
  assert.ok(!source.includes('useSearchParams'));
  assert.ok(!source.includes('searchParams'));

  // Capability matrix mirrors the route gate.
  assert.equal(canManage('admin', 'viewSettings'), true);
  assert.equal(canManage('manager', 'viewSettings'), true);
  assert.equal(canManage('admin', 'manageSettings'), true);
  assert.equal(canManage('manager', 'manageSettings'), true);
  for (const role of ['agent', 'viewer', 'owner', '', null, undefined]) {
    assert.equal(canManage(role, 'viewSettings'), false);
    assert.equal(canManage(role, 'manageSettings'), false);
  }
});

test('Settings page reads only allowlisted settings columns under RLS with loading, error Retry and IST', () => {
  const source = pageSource();
  const selectMatch = source.match(
    /\.from\('settings'\)\s*\.select\(\s*'([^']+)',\s*\)/,
  );
  assert.ok(selectMatch, 'settings select call should be present');
  const columns = selectMatch[1]
    .split(',')
    .map((column) => column.trim())
    .filter((column) => column !== '');
  assert.deepEqual(columns, SETTINGS_COLUMNS);
  assert.ok(source.includes(".eq('id', 1)"));
  assert.ok(source.includes('.maybeSingle()'));

  // Initial form state is null until the row arrives; nothing is fabricated.
  assert.ok(source.includes('const [form, setForm] = useState(null);'));
  assert.ok(source.includes('setForm(settingsFormFromRow(row));'));
  assert.ok(source.includes('loadedRef.current = true;'));
  assert.ok(source.includes('"Could not load settings. Try again."') || source.includes("'Could not load settings. Try again.'"));

  for (const needle of [
    'Loading settings…',
    'role="status"',
    'aria-live="polite"',
    'role="alert"',
    'Retry',
    'onClick={() => loadSettings()}',
    'Times shown in IST',
    'Could not load settings. Try again.',
  ]) {
    assert.ok(source.includes(needle), `page should include ${needle}`);
  }
  assert.match(
    source,
    /className="notice notice-error" role="alert"[\s\S]{0,260}onClick=\{\(\) => loadSettings\(\)\}/,
  );
  assert.ok(source.includes('canViewSettings'));
  assert.ok(source.includes('canEditSettings'));
});

test('all eight validated settings sections render headings, notes, Save buttons and handles', () => {
  const source = pageSource();
  const text = source.replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  assert.equal(SECTION_CONTRACTS.length, 8);
  for (const section of SECTION_CONTRACTS) {
    assert.ok(
      source.includes(`id="settings-${section.key}"`),
      `section ${section.key} anchor id missing`,
    );
    assert.ok(
      source.includes(`aria-labelledby="settings-${section.key}-heading"`),
      `section ${section.key} aria-labelledby missing`,
    );
    assert.ok(
      text.includes(`<h2 id="settings-${section.key}-heading">${section.title}</h2>`),
      `section ${section.key} heading missing`,
    );
    assert.ok(text.includes(section.note), `section ${section.key} note missing: ${section.note}`);
    assert.ok(
      source.includes(`onSubmit={(event) => handleSaveSection('${section.key}', event)}`),
      `section ${section.key} submit handler missing`,
    );
    assert.ok(
      source.includes(`'${section.saveLabel}'`),
      `section ${section.key} Save button missing`,
    );
    assert.ok(
      source.includes(`savingSection === '${section.key}' ? 'Saving…' : '${section.saveLabel}'`),
      `section ${section.key} saving label missing`,
    );
    assert.ok(
      source.includes(`href="#settings-${section.key}"`),
      `section index link for ${section.key} missing`,
    );
    assert.ok(
      source.includes(`sectionErrors.${section.key}`),
      `section ${section.key} error slot missing`,
    );
    assert.ok(
      source.includes(`sectionNotices.${section.key}`),
      `section ${section.key} notice slot missing`,
    );
  }
  // Section index is an accessible nav.
  assert.ok(source.includes('<nav className="card stack" aria-label="Settings sections">'));
  assert.ok(source.includes('<form') && source.includes('noValidate'));
});

test('Settings page imports and uses editors.mjs form helpers and validators per section', () => {
  const source = pageSource();
  assert.ok(source.includes("from '../../lib/editors.mjs'"));
  for (const symbol of [
    'DAY_LABELS',
    'SCORING_BAND_KEYS',
    'SCORING_BAND_LABELS',
    'SCORING_SEED_BANDS',
    'SCORING_SEED_WEIGHTS',
    'SCORING_WEIGHT_KEYS',
    'SCORING_WEIGHT_LABELS',
    'SLA_PRIORITY_KEYS',
    'SLA_PRIORITY_LABELS',
    'settingsFormFromRow',
    'validateSettingsForm',
  ]) {
    assert.ok(source.includes(symbol), `page should import/use ${symbol}`);
  }
  assert.ok(source.includes('const value = validateSettingsForm(section, form);'));
  assert.ok(source.includes('if (!value || value.ok !== true)'));
  assert.ok(source.includes("const message =\n        value && typeof value.error === 'string' ? value.error : 'Check the form and try again.';") || source.includes("typeof value.error === 'string'"));
});

test('each section Save validates, invokes settings-update with {patch} once, disables while saving and reloads via RLS', () => {
  const source = pageSource();
  assert.ok(source.includes('const handleSaveSection = async (section, event) => {'));
  assert.ok(source.includes('event.preventDefault();'));
  assert.ok(source.includes('if (savingSection) return;'));
  assert.ok(source.includes("if (!client || !canManage(profile?.role, 'manageSettings')) return;"));
  assert.ok(source.includes('const value = validateSettingsForm(section, form);'));
  assert.ok(source.includes('setSavingSection(section);'));
  assert.ok(source.includes("setSavingSection('');"));
  assert.ok(source.includes('const result = await invokeDashboardFunction(client, \'settings-update\', {'));
  assert.match(
    source,
    /invokeDashboardFunction\(client, 'settings-update', \{\s*patch: value\.patch,\s*\}\)/,
  );
  assert.equal((source.match(/'settings-update'/g) || []).length, 1);
  assert.equal(
    (source.match(/invokeDashboardFunction\(client, 'settings-update'/g) || []).length,
    1,
  );
  assert.ok(
    source.indexOf('validateSettingsForm(section, form)') <
      source.indexOf("invokeDashboardFunction(client, 'settings-update'"),
  );
  // Design §24: the eight section Save buttons stay disabled until that section changes
  // (and while saving); the reset-to-seed button remains disabled only while saving.
  assert.equal(
    (
      source.match(
        /disabled=\{savingSection !== '' \|\| !sectionDirty\['(languages|callback|sla|merge|scoring|audio|notifications|pii)'\]\}/g,
      ) || []
    ).length,
    8,
  );
  assert.equal((source.match(/disabled=\{savingSection !== ''\}/g) || []).length, 1);
  assert.ok(source.includes('await loadSettings();'));
  assert.ok(source.includes('setSectionNotices((current) => ({'));
  assert.ok(source.includes("`${SECTION_NAMES[section] || 'Settings'} saved.`"));
  assert.ok(source.includes('setSectionErrors((current) => ({'));

  // Inline role=alert errors and role=status notices for each section.
  for (const section of SECTION_CONTRACTS) {
    assert.ok(
      source.includes(
        `<p className="notice notice-error" role="alert">\n                  {sectionErrors.${section.key}}`,
      ),
      `error alert for ${section.key}`,
    );
    assert.ok(
      source.includes(
        `<p className="notice notice-ok" role="status">\n                  {sectionNotices.${section.key}}`,
      ),
      `status notice for ${section.key}`,
    );
  }

  // Validation failure shows error and returns before any invoke.
  assert.match(
    source,
    /if \(!value \|\| value\.ok !== true\) \{[\s\S]{0,400}setSectionErrors[\s\S]{0,200}return;\s*\}\s*setSavingSection\(section\);/,
  );

  // Safe error mapping.
  for (const needle of [
    'SETTINGS_ERRORS',
    'forbidden',
    'invalid_request',
    'invalid_payload',
    'You do not have permission to save settings.',
    'Check the form and try again.',
    'Could not save settings. Try again.',
    'settingsErrorMessage(code)',
    "settingsErrorMessage('')",
  ]) {
    assert.ok(source.includes(needle), `page should include ${needle}`);
  }
  // Only the validator-produced patch is sent; server-managed keys never appear.
  for (const forbidden of [
    'transfer_enabled',
    'start_hook_mode',
    'ticket_tool_mode',
    'deployment_status',
    'deployment_app_version',
    'deployment_synced_at',
    'active_version_patch_verified',
    'catalog_version',
    'published_catalog_version',
    'patch: {',
  ]) {
    assert.ok(!source.includes(forbidden), `page must not include ${forbidden}`);
  }
});

test('Callback rules section covers auto default off, Phase 7 note, times, days, bounds and missed-call task', () => {
  const source = pageSource();
  for (const needle of [
    'Enable automatic callbacks',
    'Automatic callbacks are delivered in Phase 7',
    'callbacks stay\n                  manual tasks by default',
    'Enabling auto requires a start time, end time, at least\n                  one day, maximum attempts, gap minutes and maximum days ahead',
    'Callback start time',
    'Callback end time',
    'Default callback time',
    'Maximum attempts',
    'Gap between attempts (minutes)',
    'Maximum days ahead',
    'Callback days',
    'Create a missed-call task when a call is abandoned',
    'DAY_LABELS.map',
    'toggleCallbackDay',
    'id="settings-callback-start"',
    'id="settings-callback-end"',
    'id="settings-callback-default-time"',
    'id="settings-callback-max-attempts"',
    'id="settings-callback-gap-minutes"',
    'id="settings-callback-max-days-ahead"',
    'id="settings-missed-call-task"',
    'settings-callback-day-${dayIndex}',
    "updateField('callback_auto_enabled', event.target.checked)",
    "updateField('missed_call_task', event.target.checked)",
  ]) {
    assert.ok(source.includes(needle), `callback section should include ${needle}`);
  }
  assert.equal(DAY_LABELS.length, 7);
  assert.deepEqual(SLA_PRIORITY_KEYS, ['urgent', 'high', 'normal', 'low']);

  // Pure client validator mirrors callback completeness rules.
  const incomplete = validateSettingsForm(
    'callback',
    settingsFormFromRow({ callback_auto_enabled: true }),
  );
  assert.equal(incomplete.ok, false);
  assert.match(incomplete.error, /Callback auto requires/);

  const completeForm = settingsFormFromRow({
    callback_auto_enabled: true,
    callback_start: '09:00',
    callback_end: '18:00',
    callback_days: [1, 2, 3, 4, 5, 6],
    callback_max_attempts: 3,
    callback_gap_minutes: 15,
    callback_max_days_ahead: 7,
    callback_default_time: '10:30',
    missed_call_task: true,
  });
  const complete = validateSettingsForm('callback', completeForm);
  assert.equal(complete.ok, true);
  assert.equal(complete.patch.callback_auto_enabled, true);
  assert.equal(complete.patch.callback_start, '09:00');
  assert.equal(complete.patch.callback_end, '18:00');
  assert.deepEqual(complete.patch.callback_days, [1, 2, 3, 4, 5, 6]);
  assert.equal(complete.patch.callback_max_attempts, 3);
  assert.equal(complete.patch.callback_gap_minutes, 15);
  assert.equal(complete.patch.callback_max_days_ahead, 7);
  assert.equal(complete.patch.missed_call_task, true);
  assert.equal(complete.patch.callback_default_time, '10:30');

  const missingDay = validateSettingsForm(
    'callback',
    settingsFormFromRow({
      callback_auto_enabled: true,
      callback_start: '09:00',
      callback_end: '18:00',
      callback_max_attempts: 3,
      callback_gap_minutes: 15,
      callback_max_days_ahead: 7,
    }),
  );
  assert.equal(missingDay.ok, false);
  assert.match(missingDay.error, /at least one day/);
});

test('Due times and Merging window sections map priorities and allow blank unset values', () => {
  const source = pageSource();
  const text = source.replace(/\s+/g, ' ');
  for (const needle of [
    'SLA_PRIORITY_KEYS.map',
    'SLA_PRIORITY_LABELS[priority]',
    'settings-sla-${priority}',
  ]) {
    assert.ok(source.includes(needle), `sla section should include ${needle}`);
  }
  assert.ok(text.includes('Due times are set only when configured.'));
  assert.ok(text.includes('or leave a field blank for not set'));
  assert.ok(source.includes('Merging window (hours)'));
  assert.ok(source.includes('Leave blank to turn off ticket merging.'));
  assert.ok(source.includes('merge_tickets_hours'));
  assert.ok(source.includes('type="number"'));

  const allBlank = validateSettingsForm(
    'sla',
    settingsFormFromRow({ sla_hours: null }),
  );
  assert.equal(allBlank.ok, true);
  assert.equal(allBlank.patch.sla_hours, null);

  const partial = validateSettingsForm('sla', {
    sla_hours: { urgent: '2', high: '4', normal: '', low: null },
  });
  assert.equal(partial.ok, true);
  assert.equal(partial.patch.sla_hours.urgent, 2);
  assert.equal(partial.patch.sla_hours.high, 4);
  assert.equal(partial.patch.sla_hours.normal, null);
  assert.equal(partial.patch.sla_hours.low, null);

  const badSla = validateSettingsForm('sla', { sla_hours: { urgent: '0' } });
  assert.equal(badSla.ok, false);
  assert.match(badSla.error, /greater than 0/);

  const blankMerge = validateSettingsForm('merge', { merge_tickets_hours: '' });
  assert.equal(blankMerge.ok, true);
  assert.equal(blankMerge.patch.merge_tickets_hours, null);
  const validMerge = validateSettingsForm('merge', { merge_tickets_hours: '12' });
  assert.equal(validMerge.ok, true);
  assert.equal(validMerge.patch.merge_tickets_hours, 12);
  const badMerge = validateSettingsForm('merge', { merge_tickets_hours: '721' });
  assert.equal(badMerge.ok, false);
});

test('Scoring section renders ten weights and four bands, reset-to-seed helper, ordering and copy', () => {
  const source = pageSource();
  for (const needle of [
    'SCORING_WEIGHT_KEYS.map',
    'SCORING_WEIGHT_LABELS[key]',
    'settings-weight-${key}',
    'SCORING_BAND_KEYS.map',
    'SCORING_BAND_LABELS[key]',
    'settings-band-${key}',
    'const resetScoringToSeed = () => {',
    'weights[key] = String(SCORING_SEED_WEIGHTS[key]);',
    'bands[key] = String(SCORING_SEED_BANDS[key]);',
    'Reset scoring to seed values',
    'onClick={resetScoringToSeed}',
    'Scores run from 0 to 100.',
    'Spam and do-not-call calls are forced closed at 0.',
    'Bands\n                  must be ordered closed ≤ cold minimum ≤ warm minimum ≤ hot minimum.',
  ]) {
    assert.ok(source.includes(needle), `scoring section should include ${needle}`);
  }
  assert.equal(SCORING_WEIGHT_KEYS.length, 10);
  assert.equal(SCORING_BAND_KEYS.length, 4);

  // Seed values round-trip through the client validator.
  const seedForm = settingsFormFromRow({
    scoring: { weights: SCORING_SEED_WEIGHTS, bands: SCORING_SEED_BANDS },
  });
  const seedValidated = validateSettingsForm('scoring', seedForm);
  assert.equal(seedValidated.ok, true);
  assert.deepEqual(seedValidated.patch.scoring.weights, SCORING_SEED_WEIGHTS);
  assert.deepEqual(seedValidated.patch.scoring.bands, SCORING_SEED_BANDS);

  const badOrder = validateSettingsForm('scoring', {
    scoring: {
      weights: {},
      bands: { closed: 0, cold_min: 50, warm_min: 40, hot_min: 70 },
    },
  });
  assert.equal(badOrder.ok, false);
  assert.match(badOrder.error, /Bands must be ordered/);

  const badWeight = validateSettingsForm('scoring', {
    scoring: { weights: { house_construction: '101' }, bands: {} },
  });
  assert.equal(badWeight.ok, false);
  assert.match(badWeight.error, /between 0 and 100|from 0 to 100/);
});

test('Audio section offers three modes with free-plan warning, cap bounds and Phase 8 note', () => {
  const source = pageSource();
  for (const needle of [
    'AUDIO_MODES',
    'on_demand',
    'flagged_only',
    'all',
    'On demand (default)',
    'Flagged calls only',
    'All calls',
    'id="settings-audio-mode"',
    'id="settings-audio-cap"',
    "audio_mode === 'all'",
    'free-plan 1 GB storage',
    'Archiving every call can fill the free-plan 1 GB storage quickly.',
    'Audio archive and eviction jobs are delivered in\n                  Phase 8.',
    'Audio archive cap (MB)',
    'Whole number from 50 to 1024 MB.',
    'audio_archive_cap_mb',
  ]) {
    assert.ok(source.includes(needle), `audio section should include ${needle}`);
  }

  const valid = validateSettingsForm('audio', {
    audio_mode: 'on_demand',
    audio_archive_cap_mb: '600',
  });
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.patch, { audio_mode: 'on_demand', audio_archive_cap_mb: 600 });

  const badCap = validateSettingsForm('audio', {
    audio_mode: 'flagged_only',
    audio_archive_cap_mb: '49',
  });
  assert.equal(badCap.ok, false);
  assert.match(badCap.error, /50 to 1024/);

  const badMode = validateSettingsForm('audio', {
    audio_mode: 'sometimes',
    audio_archive_cap_mb: '600',
  });
  assert.equal(badMode.ok, false);
});

test('Notifications and PII masking sections cover fields, Phase 8 delivery note and masking note', () => {
  const source = pageSource();
  for (const needle of [
    'Enable daily digest',
    'Digest time',
    'Alert email',
    'Alert WhatsApp',
    'Low balance alert amount (INR)',
    'Negative balance grace (INR)',
    'id="settings-digest-enabled"',
    'id="settings-digest-time"',
    'id="settings-alert-email"',
    'id="settings-alert-whatsapp"',
    'id="settings-low-balance"',
    'id="settings-negative-grace"',
    'Resend email and daily digest',
    'wired in Phase 8',
    'nothing is sent from this screen',
    'Mask PII in transcripts (default on)',
    'Default on. When enabled, transcripts are masked before saving; audio is not\n                  masked.',
    'checked={form.mask_pii !== false}',
    'id="settings-mask-pii"',
  ]) {
    assert.ok(source.includes(needle), `notifications/pii section should include ${needle}`);
  }

  const notifications = validateSettingsForm(
    'notifications',
    settingsFormFromRow({ digest_enabled: true, digest_time: '08:00' }),
  );
  assert.equal(notifications.ok, true);
  assert.equal(notifications.patch.digest_enabled, true);
  assert.equal(notifications.patch.digest_time, '08:00');
  assert.equal(notifications.patch.alert_email, null);

  const badEmail = validateSettingsForm('notifications', {
    digest_enabled: false,
    alert_email: 'not-an-email',
  });
  assert.equal(badEmail.ok, false);
  assert.match(badEmail.error, /valid email/i);

  assert.equal(validateSettingsForm('pii', { mask_pii: true }).ok, true);
  assert.deepEqual(validateSettingsForm('pii', { mask_pii: true }).patch, { mask_pii: true });
  assert.deepEqual(validateSettingsForm('pii', { mask_pii: false }).patch, { mask_pii: false });
  assert.equal(validateSettingsForm('unknown', {}).ok, false);
});

test('Settings page stays free of direct writes, logging, storage, injection, env, secrets, image and new dependencies', () => {
  const source = pageSource();
  for (const writeCall of ['.insert(', '.update(', '.delete(', '.upsert(', '.rpc(']) {
    assert.ok(!source.includes(writeCall), `page must not call ${writeCall}`);
  }
  for (const banned of [
    'console.',
    'localStorage',
    'sessionStorage',
    'dangerouslySetInnerHTML',
    'process.env',
    '@supabase/supabase-js',
    'NEXT_PUBLIC_',
    'next/image',
    'Image',
    "'use server'",
    'cookies(',
    'headers(',
    'fetch(',
    'window.',
    'document.',
    'eval(',
    'new Function',
    'action=',
  ]) {
    assert.ok(!source.includes(banned), `page must not include ${banned}`);
  }
  assert.ok(!/service_role/i.test(source));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(source));
  assert.ok(!/\bimport\s+Image\b/.test(source));

  const imports = Array.from(source.matchAll(/from\s+'([^']+)'/g)).map((match) => match[1]);
  assert.deepEqual(
    imports.sort(),
    [
      '../../lib/admin-capabilities.mjs',
      '../../lib/edge-client.mjs',
      '../../lib/editors.mjs',
      '../../lib/ist.mjs',
      '../../lib/session-context.jsx',
      'react',
    ].sort(),
  );

  const pkg = JSON.parse(read('package.json'));
  assert.deepEqual(pkg.dependencies, {
    '@supabase/supabase-js': '2.120.1',
    next: '16.5.3',
    react: '19.3.1',
    'react-dom': '19.3.1',
  });
  assert.equal(pkg.devDependencies, undefined);
  assert.equal(pkg.optionalDependencies, undefined);
});

// ---------------------------------------------------------------------------
// Task 2 - Admin-only users & roles list/create/update with password hygiene
// ---------------------------------------------------------------------------

test('Users & roles section is admin-only and shows the manager notice with zero users-admin calls', () => {
  const source = pageSource();
  const text = source.replace(/&amp;/g, '&').replace(/\s+/g, ' ');

  assert.ok(source.includes("canManage(profile?.role, 'manageUsers')"));
  assert.ok(source.includes("const canManageUsers = canManage(profile?.role, 'manageUsers');"));
  assert.ok(source.includes('<h2 id="settings-users-heading">Users & roles</h2>'));
  assert.ok(
    text.includes(
      'Deactivated users lose access immediately through the session guard and row-level security.',
    ),
  );

  // Manager/non-admin branch renders only the plain admin-only notice.
  assert.match(
    source,
    /\) : \(\s*<p className="notice notice-warn">User management is admin-only\.<\/p>\s*\)\}/,
  );
  assert.ok(source.includes('{canManageUsers ? ('));

  // Data loading is doubly gated by the admin-only capability.
  assert.match(
    source,
    /const loadUsers = useCallback\(async \(\) => \{\s*if \(!client \|\| status !== 'active' \|\| !canManage\(profile\?\.role, 'manageUsers'\)\) return;/,
  );
  assert.match(
    source,
    /if \(status === 'active' && client && canManage\(profile\?\.role, 'manageUsers'\)\) \{\s*loadUsers\(\);/,
  );
  assert.match(
    source,
    /const handleCreateUser = async \(event\) => \{[\s\S]{0,220}if \(!client \|\| !canManage\(profile\?\.role, 'manageUsers'\)\) return;/,
  );
  assert.match(
    source,
    /const handleUpdateUser = async \(event, user\) => \{[\s\S]{0,260}if \(!client \|\| !canManage\(profile\?\.role, 'manageUsers'\)\) return;/,
  );

  // Capability matrix: only admin manages users.
  assert.equal(canManage('admin', 'manageUsers'), true);
  for (const role of ['manager', 'agent', 'viewer', 'owner', '', null, undefined]) {
    assert.equal(canManage(role, 'manageUsers'), false);
  }
});

test('admin users list invokes users-admin list once and renders the table with IST and loading/empty/error states', () => {
  const source = pageSource();
  const text = source.replace(/&amp;/g, '&').replace(/\s+/g, ' ');

  assert.ok(
    source.includes(
      "const result = await invokeDashboardFunction(client, 'users-admin', { action: 'list' });",
    ),
  );
  assert.equal((source.match(/invokeDashboardFunction\(/g) || []).length, 4);
  assert.equal((source.match(/'users-admin'/g) || []).length, 3);

  for (const needle of [
    '<th scope="col">Email</th>',
    '<th scope="col">Full name</th>',
    '<th scope="col">Role</th>',
    '<th scope="col">Active</th>',
    '<th scope="col">Created (IST)</th>',
    'formatIst(user.created_at)',
    'aria-label="Scrollable users table"',
    'Loading users…',
    'role="status"',
    'aria-live="polite"',
    'No users yet.',
    'Create the first staff account above.',
    'usersError',
    'onClick={() => loadUsers()}',
    'Retry',
    'role="alert"',
    'tabIndex={0}',
    'scope="col"',
  ]) {
    assert.ok(source.includes(needle), `users list should include ${needle}`);
  }
  assert.ok(text.includes('Created (IST)'));
  assert.match(
    source,
    /className="notice notice-error" role="alert"[\s\S]{0,220}onClick=\{\(\) => loadUsers\(\)\}/,
  );
  assert.ok(source.includes('Loading users…'));
});

test('create user form validates email/full name/role/password, sends the exact create body and clears the password', () => {
  const source = pageSource();
  const text = source.replace(/&amp;/g, '&').replace(/\s+/g, ' ');

  for (const needle of [
    'Create user',
    'id="new-user-email"',
    'id="new-user-full-name"',
    'id="new-user-role"',
    'id="new-user-password"',
    'type="password"',
    'autoComplete="off"',
    'new-user-password-hint',
    'function validateCreateUserInput(input)',
    'const EMAIL_PATTERN = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;',
    'email.length === 0 || email.length > 320 || !EMAIL_PATTERN.test(email)',
    'fullName.length < 1 || fullName.length > 200',
    '!USER_ROLES.includes(role)',
    'password.length < 8 || password.length > 72',
    'Enter a valid email address.',
    'Full name must be between 1 and 200 characters.',
    'Select a valid role.',
    'Initial password must be between 8 and 72 characters.',
    'USER_ROLES.map',
    'ROLE_LABELS[role]',
    "const [creating, setCreating] = useState(false);",
    'disabled={creating}',
    "creating ? 'Creating…' : 'Create user'",
    "setCreateError(check.error)",
    "setCreateError(usersErrorMessage(code))",
    'setUsersNotice(\'User created.\')',
    'await loadUsers();',
  ]) {
    assert.ok(source.includes(needle), `create user should include ${needle}`);
  }
  assert.ok(text.includes('Share this password out-of-band. It is never shown again, logged or stored.'));
  assert.match(
    source,
    /id="new-user-password"[\s\S]{0,260}type="password"[\s\S]{0,260}autoComplete="off"/,
  );
  assert.ok(source.includes("'admin', 'manager', 'agent', 'viewer'"));
  assert.ok(source.includes('value: { email, full_name: fullName, role, active: true, password }'));

  // Exact create invoke body with active: true and password only in the invoke body.
  assert.match(
    source,
    /invokeDashboardFunction\(client, 'users-admin', \{\s*action: 'create',\s*email: check\.value\.email,\s*full_name: check\.value\.full_name,\s*role: check\.value\.role,\s*active: true,\s*password: check\.value\.password,\s*\}\)/,
  );
  assert.equal((source.match(/action: 'create'/g) || []).length, 1);

  // Password starts empty, is cleared on success and always cleared after submit.
  assert.ok(source.includes('password: \'\','));
  assert.match(
    source,
    /setCreateForm\(\{ email: '', full_name: '', role: 'viewer', password: '' \}\);/,
  );
  assert.match(
    source,
    /finally \{\s*setCreateForm\(\(current\) => \(\{ \.\.\.current, password: '' \}\)\);\s*setCreating\(false\);/,
  );
  assert.ok((source.match(/password: ''/g) || []).length >= 3);
  assert.ok(!source.includes('defaultValue'));
  assert.match(
    source,
    /if \(result && result\.ok\) \{\s*setCreateForm\(\{ email: '', full_name: '', role: 'viewer', password: '' \}\);\s*setUsersNotice\('User created\.'\);\s*await loadUsers\(\);/,
  );
});

test('per-user update form sends only changed allowlisted keys and guards self role/active controls', () => {
  const source = pageSource();
  const text = source.replace(/&amp;/g, '&').replace(/\s+/g, ' ');

  assert.ok(source.includes('const handleUpdateUser = async (event, user) => {'));
  assert.ok(source.includes('if (draftFullName !== originalFullName.trim()) {'));
  assert.ok(source.includes("patch.full_name = draftFullName === '' ? null : draftFullName;"));
  assert.ok(source.includes('if (draft.role !== user.role) {'));
  assert.ok(source.includes('patch.role = draft.role;'));
  assert.ok(source.includes('if ((draft.active === true) !== (user.active === true)) {'));
  assert.ok(source.includes('patch.active = draft.active === true;'));
  assert.equal((source.match(/patch\.[a-z_]+ = /g) || []).length, 3);
  assert.ok(source.includes('if (Object.keys(patch).length === 0) {'));
  assert.ok(source.includes("'No changes to save.'"));
  assert.ok(source.includes("if ('role' in patch && !USER_ROLES.includes(patch.role))"));
  assert.ok(source.includes("if ('active' in patch && typeof patch.active !== 'boolean')"));
  assert.match(
    source,
    /invokeDashboardFunction\(client, 'users-admin', \{\s*action: 'update',\s*user_id: user\.id,\s*patch,\s*\}\)/,
  );
  assert.equal((source.match(/action: 'update'/g) || []).length, 1);

  // Per-user form fields and labels.
  for (const needle of [
    'Update users',
    'Save user',
    'user-full-name-${user.id}',
    'user-role-${user.id}',
    'user-active-${user.id}',
    'updateUserDraft',
    'handleUpdateUser(event, user)',
    'value={userDraft.role}',
    'checked={userDraft.active === true}',
    "const isSelf = user.id === profile?.id;",
    'disabled={isSelf}',
    'disabled={updatingUserId !== \'\'}',
    "updatingUserId === user.id ? 'Saving…' : 'Save user'",
    "if (isSelf && ('role' in patch || 'active' in patch))",
    "'Self-deactivation and demotion are refused.'",
    "setUsersNotice('User updated.')",
    'await loadUsers();',
  ]) {
    assert.ok(source.includes(needle), `update user should include ${needle}`);
  }
  assert.equal((source.match(/disabled=\{isSelf\}/g) || []).length, 2);
  assert.ok(
    text.includes(
      'Self-deactivation and demotion are refused; your role and active status cannot be changed.',
    ),
  );
  assert.match(
    source,
    /if \(result && result\.ok\) \{\s*setUsersNotice\('User updated\.'\);\s*await loadUsers\(\);/,
  );
  assert.match(
    source,
    /const isSelf = user\.id === profile\?\.id;\s*if \(isSelf && \('role' in patch \|\| 'active' in patch\)\) \{/,
  );
});

test('users errors map safely, success uses role=status and the password is never logged, stored, pre-filled or echoed', () => {
  const source = pageSource();
  for (const needle of [
    'email_exists',
    'last_admin_required',
    'self_change_forbidden',
    'user_not_found',
    'forbidden',
    'invalid_request',
    'invalid_payload',
    'auth_error',
    'A user with that email already exists.',
    'At least one active admin is required.',
    'Self-deactivation and demotion are refused.',
    'That user no longer exists.',
    'You do not have permission to manage users.',
    'Check the form and try again.',
    'Could not create the user in Supabase Auth. Try again.',
    'Could not update users. Try again.',
    'function usersErrorMessage(code)',
    'usersErrorMessage(code)',
    'USERS_ERRORS',
    'usersNotice',
    'notice-ok',
    'role="status"',
    'createError',
    'userErrors',
    'role="alert"',
    'notice-error',
  ]) {
    assert.ok(source.includes(needle), `users error/notice handling should include ${needle}`);
  }

  // Password hygiene: never in notices/errors, no storage, no logging, never prefilled.
  assert.ok(!/setUsersNotice\([^)]*password/i.test(source));
  assert.ok(!/setCreateError\([^)]*password/i.test(source));
  assert.ok(!/setUserErrors\([^)]*password/i.test(source));
  assert.ok(!/usersErrorMessage\([^)]*password/i.test(source));
  assert.ok(!/console\s*\./.test(source));
  assert.ok(!/localStorage/.test(source));
  assert.ok(!/sessionStorage/.test(source));
  assert.ok(!source.includes('defaultValue'));
  assert.ok(source.includes("password: ''"));
  assert.equal((source.match(/type="password"/g) || []).length, 1);

  // Only settings is read directly; users come from the admin-only Edge action.
  assert.equal((source.match(/\.from\('/g) || []).length, 1);
  assert.ok(source.includes(".from('settings')"));
  assert.ok(!source.includes("from('profiles')"));
  assert.ok(!source.includes("from('users')"));
  assert.equal((source.match(/'users-admin'/g) || []).length, 3);
});
