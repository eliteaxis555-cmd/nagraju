// Zero-dependency client/server contract tests for the Phase 6 Settings
// Callback rules section (06-R-02).
// Run with: node --test tests/phase6-settings-contract.test.mjs
//
// Chains the browser helpers in src/lib/editors.mjs into the authoritative
// Edge validator in supabase/functions/_shared/editor-rules.ts. Synthetic
// values only; no network, database, env-file or dependency reads.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SCORING_SEED_BANDS,
  SCORING_SEED_WEIGHTS,
  settingsFormFromRow,
  validateSettingsForm,
} from '../src/lib/editors.mjs';
import { validateSettingsPatch } from '../supabase/functions/_shared/editor-rules.ts';

const SECTIONS = [
  'languages',
  'callback',
  'sla',
  'merge',
  'scoring',
  'audio',
  'notifications',
  'pii',
];

// Mirrors the seeded settings row (008_seed.sql + 002/005 column defaults):
// client-specific values are NULL/empty, scoring carries the seed proposal.
function seededSettingsRow() {
  return {
    languages: null,
    callback_auto_enabled: false,
    callback_start: null,
    callback_end: null,
    callback_days: null,
    callback_max_attempts: null,
    callback_gap_minutes: null,
    callback_max_days_ahead: null,
    callback_default_time: null,
    sla_hours: null,
    merge_tickets_hours: null,
    missed_call_task: false,
    scoring: { weights: SCORING_SEED_WEIGHTS, bands: SCORING_SEED_BANDS },
    audio_mode: 'on_demand',
    audio_archive_cap_mb: 600,
    digest_enabled: false,
    digest_time: null,
    alert_email: null,
    alert_whatsapp: null,
    low_balance_amount: null,
    negative_grace: null,
    mask_pii: true,
  };
}

test('all eight settings sections on the seeded nullable row pass both client and Edge validators', () => {
  const row = seededSettingsRow();
  const form = settingsFormFromRow(row);

  for (const section of SECTIONS) {
    const client = validateSettingsForm(section, form);
    assert.equal(client.ok, true, `${section} client validation failed: ${client.error || ''}`);
    const server = validateSettingsPatch(client.patch);
    assert.equal(
      server.ok,
      true,
      `${section} Edge validator rejected client patch ${JSON.stringify(client.patch)}: ${JSON.stringify(server)}`,
    );
  }

  const callback = validateSettingsForm('callback', form);
  assert.deepEqual(callback.patch, {
    callback_auto_enabled: false,
    callback_start: null,
    callback_end: null,
    callback_days: null,
    callback_default_time: null,
    missed_call_task: false,
  });
  assert.equal('callback_max_attempts' in callback.patch, false);
  assert.equal('callback_gap_minutes' in callback.patch, false);
  assert.equal('callback_max_days_ahead' in callback.patch, false);
});

test('blank callback integers are omitted from the patch while non-null integers are included and accepted', () => {
  const partialForm = settingsFormFromRow({
    ...seededSettingsRow(),
    callback_max_attempts: 3,
    callback_gap_minutes: null,
    callback_max_days_ahead: 7,
  });
  const partialClient = validateSettingsForm('callback', partialForm);
  assert.equal(partialClient.ok, true);
  assert.equal(partialClient.patch.callback_max_attempts, 3);
  assert.equal('callback_gap_minutes' in partialClient.patch, false);
  assert.equal(partialClient.patch.callback_max_days_ahead, 7);
  const partialServer = validateSettingsPatch(partialClient.patch);
  assert.equal(partialServer.ok, true);

  const completeForm = settingsFormFromRow({
    ...seededSettingsRow(),
    callback_auto_enabled: true,
    callback_start: '09:00:00',
    callback_end: '18:00:00',
    callback_days: [1, 2, 3, 4, 5, 6],
    callback_max_attempts: 3,
    callback_gap_minutes: 15,
    callback_max_days_ahead: 7,
    callback_default_time: '10:30:00',
    missed_call_task: true,
  });
  const completeClient = validateSettingsForm('callback', completeForm);
  assert.equal(completeClient.ok, true);
  assert.equal(completeClient.patch.callback_max_attempts, 3);
  assert.equal(completeClient.patch.callback_gap_minutes, 15);
  assert.equal(completeClient.patch.callback_max_days_ahead, 7);
  const completeServer = validateSettingsPatch(completeClient.patch);
  assert.equal(completeServer.ok, true);
});

test('callback auto=true still requires all three integer fields', () => {
  const completeForm = settingsFormFromRow({
    ...seededSettingsRow(),
    callback_auto_enabled: true,
    callback_start: '09:00:00',
    callback_end: '18:00:00',
    callback_days: [1, 2, 3, 4, 5, 6],
    callback_max_attempts: 3,
    callback_gap_minutes: 15,
    callback_max_days_ahead: 7,
    callback_default_time: '10:30:00',
    missed_call_task: true,
  });

  const cases = [
    { key: 'callback_max_attempts', error: /Callback auto requires maximum attempts/ },
    { key: 'callback_gap_minutes', error: /Callback auto requires a gap in minutes/ },
    { key: 'callback_max_days_ahead', error: /Callback auto requires maximum days ahead/ },
  ];
  for (const { key, error } of cases) {
    const blanked = { ...completeForm, [key]: '' };
    const client = validateSettingsForm('callback', blanked);
    assert.equal(client.ok, false, `${key} blank should fail`);
    assert.match(client.error, error);
  }
});
