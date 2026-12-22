#!/usr/bin/env node
/**
 * Phase 9 API surface hardening audit (API-01, SEC-03, SEC-04).
 *
 * Zero-dependency ESM CLI using Node built-ins only. It reads local repository
 * files (function entries, imported shared modules, package.json, src/ and an
 * optional built out/ directory) and verifies:
 *   - the 52-function Phase 9 API surface across 11 groups;
 *   - the documented handler-side authentication model for every entry;
 *   - grounded idempotency evidence markers in each entry's source closure;
 *   - the exact pinned `npm:@supabase/supabase-js@2.120.1` import;
 *   - exact package pins with zero devDependencies and zero new packages;
 *   - the browser bundle secret sweep over src/ always and out/ when present;
 *   - the sole env reader src/lib/browser-config.mjs and the two allowed
 *     NEXT_PUBLIC_* names.
 *
 * Safety: no network calls, database access, hosted credentials, subprocess
 * or env file reads. Violation records carry codes and paths only, never matched
 * file contents or secret values.
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve, relative, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const DEFAULT_ROOT = resolve(dirname(SCRIPT_PATH), '..');

export const API_GROUPS = [
  'Admin',
  'Contacts',
  'Tickets',
  'Follow-ups',
  'Calls',
  'Live',
  'Deployment',
  'Wallet',
  'Reports',
  'Webhook',
  'Cron',
];

export const AUTH_MODELS = ['dashboard', 'cron', 'tool', 'webhook', 'public'];

export const EXPECTED_GROUP_COUNTS = {
  Admin: 10,
  Contacts: 5,
  Tickets: 1,
  'Follow-ups': 3,
  Calls: 3,
  Live: 2,
  Deployment: 4,
  Wallet: 2,
  Reports: 7,
  Webhook: 1,
  Cron: 14,
};

export const EXPECTED_AUTH_COUNTS = {
  dashboard: 36,
  cron: 13,
  tool: 1,
  webhook: 1,
  public: 1,
};

const EXPECTED_NAMES_BY_GROUP = {
  Admin: [
    'users-admin',
    'settings-update',
    'staff-update',
    'hours-update',
    'branches-update',
    'catalog-update',
    'catalog-import',
    'transfer-settings-update',
    'transfer-sync',
    'agent-modes',
  ],
  Contacts: [
    'contacts-update',
    'contact-block',
    'contact-notes',
    'contact-erase',
    'lead-score-override',
  ],
  Tickets: ['tickets-update'],
  'Follow-ups': ['followups-create', 'followups-update', 'followups-call'],
  Calls: ['call-review', 'recording-stream', 'lost-call-import'],
  Live: ['live-call', 'knowledge-publish'],
  Deployment: [
    'deployment-sync',
    'deployment-pause',
    'deployment-resume',
    'deployment-release',
  ],
  Wallet: ['wallet-summary', 'wallet-topup'],
  Reports: [
    'report-volume',
    'report-intents',
    'report-products',
    'report-outcomes',
    'report-unanswered',
    'report-capacity',
    'backup-export',
  ],
  Webhook: ['webhook-sarvam'],
  Cron: [
    'keep-warm',
    'dispatch-due',
    'retry-events',
    'reconcile',
    'lost-call-check',
    'wallet-guard',
    'ticket-sla',
    'capacity-watch',
    'daily-maintenance',
    'audio-archive',
    'daily-digest',
    'weekly-export',
    'heartbeat',
    'health',
  ],
};

const ALLOWED_PUBLIC_ENV_NAMES = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
];

const BROWSER_CONFIG_REL = 'lib/browser-config.mjs';

const ALLOWED_PACKAGE_KEYS = [
  'name',
  'private',
  'version',
  'scripts',
  'dependencies',
];

const EXPECTED_DEPENDENCIES = {
  next: '16.5.3',
  react: '19.3.1',
  'react-dom': '19.3.1',
  '@supabase/supabase-js': '2.120.1',
};

const PINNED_SUPABASE_IMPORT = 'npm:@supabase/supabase-js@2.120.1';
const PINNED_SUPABASE_VERSION = '@supabase/supabase-js@2.120.1';
const SUPABASE_IMPORT_ALLOWLIST = ['keep-warm'];

const BUNDLE_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.jsx',
  '.ts',
  '.tsx',
  '.json',
  '.html',
  '.css',
  '.txt',
]);

export const FORBIDDEN_BUNDLE_LITERALS = [
  'service_role',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SARVAM_API_KEY',
  'SARVAM_WEBHOOK_SIGNING_SECRET',
  'TOOL_SECRET',
  'CRON_SECRET',
  'RESEND_API_KEY',
  'RESEND_FROM_EMAIL',
  'DEVELOPER_BACKUP_EMAIL',
  'VOBIZ_AUTH_ID',
  'VOBIZ_AUTH_TOKEN',
  'phase8_cron_secret',
  'x-tool-secret',
  'x-cron-secret',
];

function literalCode(index) {
  return 'bundle_secret_literal_' + String(index + 1).padStart(2, '0');
}

const FORBIDDEN_PATTERNS = [
  { code: 'bundle_secret_pattern_sk', regex: /sk_[A-Za-z0-9]{10,}/ },
  { code: 'bundle_secret_pattern_whsec', regex: /whsec_[A-Za-z0-9]{10,}/ },
];

const PUBLIC_ENV_REGEX_SOURCE = 'NEXT_PUBLIC_[A-Z0-9_]+';

export const API_SURFACE_MANIFEST = [
  // ------------------------------------------------------------------ Admin
  {
    name: 'users-admin',
    group: 'Admin',
    auth: 'dashboard',
    roles: 'admin',
    idempotency:
      'State-guarded save_user_profile RPC returns changed=false on unchanged repeat and forbids self-change/last-admin; auth create rolls back profile on failure.',
    evidence: [
      { file: 'supabase/functions/_shared/users-handlers.ts', marker: 'saveUserProfile' },
      { file: 'supabase/functions/_shared/admin-store-supabase.ts', marker: "runRpc(client, 'save_user_profile'" },
    ],
  },
  {
    name: 'settings-update',
    group: 'Admin',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'State-guarded update_settings RPC: same-value patch is a no-op changed=false with no DML or audit row.',
    evidence: [
      { file: 'supabase/functions/_shared/settings-handlers.ts', marker: 'deps.store.updateSettings' },
      { file: 'supabase/functions/_shared/admin-store-supabase.ts', marker: "runRpc(client, 'update_settings'" },
    ],
  },
  {
    name: 'staff-update',
    group: 'Admin',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'save_staff_member RPC diffs allowlisted fields and returns changed=false on a no-op repeat.',
    evidence: [
      { file: 'supabase/functions/_shared/org-handlers.ts', marker: 'deps.store.saveStaffMember' },
      { file: 'supabase/functions/_shared/admin-store-supabase.ts', marker: "runRpc(client, 'save_staff_member'" },
    ],
  },
  {
    name: 'hours-update',
    group: 'Admin',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'Diff-based save_business_hours/save_holidays replace-set RPCs return changed=false and skip DML/trigger/catalog bump on same-value save.',
    evidence: [
      { file: 'supabase/functions/_shared/org-handlers.ts', marker: 'deps.store.saveBusinessHours' },
      { file: 'supabase/functions/_shared/admin-store-supabase.ts', marker: "runRpc(client, 'save_business_hours'" },
    ],
  },
  {
    name: 'branches-update',
    group: 'Admin',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'save_branch upsert keyed by id/code returns changed=false with no UPDATE or audit/catalog trigger on unchanged repeat.',
    evidence: [
      { file: 'supabase/functions/_shared/org-handlers.ts', marker: 'deps.store.saveBranch' },
      { file: 'supabase/functions/_shared/admin-store-supabase.ts', marker: "runRpc(client, 'save_branch'" },
    ],
  },
  {
    name: 'catalog-update',
    group: 'Admin',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'save_catalog_item RPC returns changed=false on unchanged repeat with no audit/catalog_changes row.',
    evidence: [
      { file: 'supabase/functions/_shared/catalog-handlers.ts', marker: 'deps.store.saveCatalogItem' },
      { file: 'supabase/functions/_shared/admin-store-supabase.ts', marker: "runRpc(client, 'save_catalog_item'" },
    ],
  },
  {
    name: 'catalog-import',
    group: 'Admin',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'import_catalog_items upserts by NULL-safe (category, brand, series) and counts unchanged rows without rewriting them.',
    evidence: [
      { file: 'supabase/functions/_shared/catalog-handlers.ts', marker: 'deps.store.importCatalogItems' },
      { file: 'supabase/functions/_shared/admin-store-supabase.ts', marker: "runRpc(client, 'import_catalog_items'" },
    ],
  },
  {
    name: 'transfer-settings-update',
    group: 'Admin',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'update_transfer_settings same-value patch is a no-op changed=false with no audit; audit stores changed field names only.',
    evidence: [
      { file: 'supabase/functions/_shared/transfer-handlers.ts', marker: 'deps.store.updateTransferSettings' },
      { file: 'supabase/functions/_shared/transfer-store-supabase.ts', marker: "client.rpc('update_transfer_settings'" },
    ],
  },
  {
    name: 'transfer-sync',
    group: 'Admin',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'apply_transfer_enrichment returns changed=false on identical values and reason=human_override; re-applying analytics is a no-op.',
    evidence: [
      { file: 'supabase/functions/_shared/transfer-sync-handler.ts', marker: 'data.changed === true' },
      { file: 'supabase/functions/_shared/transfer-sync-store-supabase.ts', marker: "'apply_transfer_enrichment'" },
    ],
  },
  {
    name: 'agent-modes',
    group: 'Admin',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'update_agent_modes RPC no-op changed=false with no audit row when modes are unchanged.',
    evidence: [
      { file: 'supabase/functions/_shared/settings-handlers.ts', marker: 'deps.store.updateAgentModes' },
      { file: 'supabase/functions/_shared/admin-store-supabase.ts', marker: "runRpc(client, 'update_agent_modes'" },
    ],
  },

  // --------------------------------------------------------------- Contacts
  {
    name: 'contacts-update',
    group: 'Contacts',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'update_contact RPC returns changed=false with no audit row on unchanged repeat; allowlisted patch only.',
    evidence: [
      { file: 'supabase/functions/_shared/contacts-handlers.ts', marker: 'deps.store.updateContact' },
      { file: 'supabase/functions/_shared/dashboard-store-supabase.ts', marker: "runRpc(client, 'update_contact'" },
    ],
  },
  {
    name: 'contact-block',
    group: 'Contacts',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'set_contact_block state-guarded RPC returns changed=false when already in the requested block state.',
    evidence: [
      { file: 'supabase/functions/_shared/contacts-handlers.ts', marker: 'deps.store.setContactBlock' },
      { file: 'supabase/functions/_shared/dashboard-store-supabase.ts', marker: "runRpc(client, 'set_contact_block'" },
    ],
  },
  {
    name: 'contact-notes',
    group: 'Contacts',
    auth: 'dashboard',
    roles: 'admin, manager, agent',
    idempotency:
      'State-guarded append-only add_contact_note RPC validates actor and contact before one transactional note + audit insert; repeats append distinct notes by design.',
    evidence: [
      { file: 'supabase/functions/_shared/contacts-handlers.ts', marker: 'deps.store.addContactNote' },
      { file: 'supabase/functions/_shared/dashboard-store-supabase.ts', marker: "runRpc(client, 'add_contact_note'" },
    ],
  },
  {
    name: 'contact-erase',
    group: 'Contacts',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'State-guarded erase_contact RPC runs one transactional delete/anonymise; repeat finds no contact and raises contact_not_found with no second audit.',
    evidence: [
      { file: 'supabase/functions/_shared/contacts-handlers.ts', marker: 'deps.store.eraseContact' },
      { file: 'supabase/functions/_shared/dashboard-store-supabase.ts', marker: "runRpc(client, 'erase_contact'" },
    ],
  },
  {
    name: 'lead-score-override',
    group: 'Contacts',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'override_lead_score RPC is idempotent: same lock state returns changed=false with no second audit row.',
    evidence: [
      { file: 'supabase/functions/_shared/contacts-handlers.ts', marker: 'deps.store.overrideLeadScore' },
      { file: 'supabase/functions/_shared/dashboard-store-supabase.ts', marker: "runRpc(client, 'override_lead_score'" },
    ],
  },

  // ---------------------------------------------------------------- Tickets
  {
    name: 'tickets-update',
    group: 'Tickets',
    auth: 'dashboard',
    roles: 'admin, manager, agent (assigned-only for agents)',
    idempotency:
      'update_ticket state-guarded RPC: same-status/unchanged repeats write no ticket_event or audit row; forward-only transitions enforced.',
    evidence: [
      { file: 'supabase/functions/_shared/tickets-handler.ts', marker: 'deps.store.updateTicket' },
      { file: 'supabase/functions/_shared/dashboard-store-supabase.ts', marker: "runRpc(client, 'update_ticket'" },
    ],
  },

  // ------------------------------------------------------------- Follow-ups
  {
    name: 'followups-create',
    group: 'Follow-ups',
    auth: 'dashboard',
    roles: 'admin, manager, agent',
    idempotency:
      'create_followup RPC supersedes older open callbacks (one_open_callback partial unique index) and returns changed/superseded counts.',
    evidence: [
      { file: 'supabase/functions/_shared/followups-handlers.ts', marker: 'superseded_count' },
      { file: 'supabase/functions/_shared/followups-store-supabase.ts', marker: "runRpc(client, 'create_followup'" },
    ],
  },
  {
    name: 'followups-update',
    group: 'Follow-ups',
    auth: 'dashboard',
    roles: 'admin, manager, agent',
    idempotency:
      'update_followup state-guarded RPC returns changed=false with no audit on no-op; invalid states rejected.',
    evidence: [
      { file: 'supabase/functions/_shared/followups-handlers.ts', marker: 'changed: data.changed === true' },
      { file: 'supabase/functions/_shared/followups-store-supabase.ts', marker: "runRpc(client, 'update_followup'" },
    ],
  },
  {
    name: 'followups-call',
    group: 'Follow-ups',
    auth: 'dashboard',
    roles: 'admin, manager, agent',
    idempotency:
      'claim_followup_call_now atomic claim RPC rejects repeat claims of a dialing/settled follow-up; one claim per call attempt.',
    evidence: [
      { file: 'supabase/functions/_shared/followups-handlers.ts', marker: 'claimCallNow' },
      { file: 'supabase/functions/_shared/followups-store-supabase.ts', marker: "runRpc(client, 'claim_followup_call_now'" },
    ],
  },

  // ------------------------------------------------------------------ Calls
  {
    name: 'call-review',
    group: 'Calls',
    auth: 'dashboard',
    roles: 'admin, manager, agent',
    idempotency:
      'review_call RPC merges human_override and returns changed=false on idempotent repeat with no second audit row.',
    evidence: [
      { file: 'supabase/functions/_shared/call-review-handler.ts', marker: 'deps.store.reviewCall' },
      { file: 'supabase/functions/_shared/dashboard-store-supabase.ts', marker: "runRpc(client, 'review_call'" },
    ],
  },
  {
    name: 'recording-stream',
    group: 'Calls',
    auth: 'dashboard',
    roles: 'admin, manager, agent (GET only)',
    idempotency:
      'Read-only GET audio stream: one upstream request per call, no database writes and no stored audio/persistence.',
    evidence: [
      { file: 'supabase/functions/_shared/recording-stream-handler.ts', marker: 'sarvamStreamRequest' },
      { file: 'supabase/functions/_shared/recording-stream-handler.ts', marker: 'createRecordingStreamHandler' },
    ],
  },
  {
    name: 'lost-call-import',
    group: 'Calls',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'phase8_lost_call_ingest ingests csv_upload rows deduped by phase8_missed_call_sources (source, source_key); duplicate keys skipped.',
    evidence: [
      { file: 'supabase/functions/_shared/lost-call-store-supabase.ts', marker: "client.rpc('phase8_lost_call_ingest'" },
      { file: 'supabase/functions/_shared/lost-call-rules.ts', marker: 'duplicates_skipped' },
    ],
  },

  // ------------------------------------------------------------------- Live
  {
    name: 'live-call',
    group: 'Live',
    auth: 'tool',
    roles: 'x-tool-secret tool routes; /warm auth-free GET/HEAD',
    idempotency:
      'create_ticket idempotent on tool_requests (interaction_id, tool, args_digest) via apply_ticket_tool returning duplicate=true; caller-context off/lite reads no DB.',
    evidence: [
      { file: 'supabase/functions/_shared/live-store-supabase.ts', marker: "client.rpc('apply_ticket_tool'" },
      { file: 'supabase/functions/_shared/live-tool-handler.ts', marker: 'result.duplicate === true' },
    ],
  },
  {
    name: 'knowledge-publish',
    group: 'Live',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'publish_knowledge_block returns changed=false with no duplicate publication when catalog_version and knowledge_text are identical; staging-test mark is changed=false for identical note.',
    evidence: [
      { file: 'supabase/functions/_shared/knowledge-publish-handler.ts', marker: 'changed: data.changed === true' },
      { file: 'supabase/functions/_shared/admin-store-supabase.ts', marker: "runRpc(client, 'publish_knowledge_block'" },
    ],
  },

  // ------------------------------------------------------------- Deployment
  {
    name: 'deployment-sync',
    group: 'Deployment',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'Read-only provider status sync recorded as an idempotent sync step through apply_deployment_step; no deployment mutation beyond observed status.',
    evidence: [
      { file: 'supabase/functions/_shared/deployment-handlers.ts', marker: 'createDeploymentSyncHandler' },
      { file: 'supabase/functions/_shared/admin-store-supabase.ts', marker: "runRpc(client, 'apply_deployment_step'" },
    ],
  },
  {
    name: 'deployment-pause',
    group: 'Deployment',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'Guarded pause step logs through apply_deployment_step and only updates recorded deployment state on provider success.',
    evidence: [
      { file: 'supabase/functions/_shared/deployment-handlers.ts', marker: 'createDeploymentPauseHandler' },
      { file: 'supabase/functions/_shared/admin-store-supabase.ts', marker: "runRpc(client, 'apply_deployment_step'" },
    ],
  },
  {
    name: 'deployment-resume',
    group: 'Deployment',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'Guarded resume step logs through apply_deployment_step and only updates recorded deployment state on provider success.',
    evidence: [
      { file: 'supabase/functions/_shared/deployment-handlers.ts', marker: 'createDeploymentResumeHandler' },
      { file: 'supabase/functions/_shared/admin-store-supabase.ts', marker: "runRpc(client, 'apply_deployment_step'" },
    ],
  },
  {
    name: 'deployment-release',
    group: 'Deployment',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'Guarded release/rollback requires confirm, recorded staging test and distinct target version (already_on_version refusal); every step logged via apply_deployment_step.',
    evidence: [
      { file: 'supabase/functions/_shared/deployment-handlers.ts', marker: 'already_on_version' },
      { file: 'supabase/functions/_shared/admin-store-supabase.ts', marker: "runRpc(client, 'apply_deployment_step'" },
    ],
  },

  // ----------------------------------------------------------------- Wallet
  {
    name: 'wallet-summary',
    group: 'Wallet',
    auth: 'dashboard',
    roles: 'admin, manager, agent, viewer',
    idempotency:
      'Read-only wallet_summary RPC computes balance/alerts without writes.',
    evidence: [
      { file: 'supabase/functions/_shared/wallet-handlers.ts', marker: 'createWalletSummaryHandler' },
      { file: 'supabase/functions/_shared/wallet-store-supabase.ts', marker: "client.rpc('wallet_summary'" },
    ],
  },
  {
    name: 'wallet-topup',
    group: 'Wallet',
    auth: 'dashboard',
    roles: 'admin',
    idempotency:
      'wallet_entries.idempotency_key unique partial index; wallet_topup returns the existing entry on duplicate key with no second insert/audit.',
    evidence: [
      { file: 'supabase/functions/_shared/wallet-handlers.ts', marker: 'idempotency_key' },
      { file: 'supabase/functions/_shared/wallet-store-supabase.ts', marker: "client.rpc('wallet_topup'" },
    ],
  },

  // ---------------------------------------------------------------- Reports
  {
    name: 'report-volume',
    group: 'Reports',
    auth: 'dashboard',
    roles: 'admin, manager, agent, viewer',
    idempotency:
      'Read-only report_volume aggregate RPC; deterministic query over date range with no writes.',
    evidence: [
      { file: 'supabase/functions/_shared/report-handlers.ts', marker: 'createReportHandler' },
      { file: 'supabase/functions/_shared/report-rules.ts', marker: "'report-volume': 'report_volume'" },
    ],
  },
  {
    name: 'report-intents',
    group: 'Reports',
    auth: 'dashboard',
    roles: 'admin, manager, agent, viewer',
    idempotency:
      'Read-only report_intents aggregate RPC; deterministic query over date range with no writes.',
    evidence: [
      { file: 'supabase/functions/_shared/report-handlers.ts', marker: 'createReportHandler' },
      { file: 'supabase/functions/_shared/report-rules.ts', marker: "'report-intents': 'report_intents'" },
    ],
  },
  {
    name: 'report-products',
    group: 'Reports',
    auth: 'dashboard',
    roles: 'admin, manager, agent, viewer (viewer omits outside_estimates)',
    idempotency:
      'Read-only report_products aggregate RPC; deterministic query over date range with no writes.',
    evidence: [
      { file: 'supabase/functions/_shared/report-handlers.ts', marker: 'createReportHandler' },
      { file: 'supabase/functions/_shared/report-rules.ts', marker: "'report-products': 'report_products'" },
    ],
  },
  {
    name: 'report-outcomes',
    group: 'Reports',
    auth: 'dashboard',
    roles: 'admin, manager, agent, viewer (agent omits cost)',
    idempotency:
      'Read-only report_outcomes aggregate RPC; deterministic query over date range with no writes.',
    evidence: [
      { file: 'supabase/functions/_shared/report-handlers.ts', marker: 'createReportHandler' },
      { file: 'supabase/functions/_shared/report-rules.ts', marker: "'report-outcomes': 'report_outcomes'" },
    ],
  },
  {
    name: 'report-unanswered',
    group: 'Reports',
    auth: 'dashboard',
    roles: 'admin, manager, agent, viewer',
    idempotency:
      'Read-only report_unanswered aggregate RPC; deterministic query over date range with no writes.',
    evidence: [
      { file: 'supabase/functions/_shared/report-handlers.ts', marker: 'createReportHandler' },
      { file: 'supabase/functions/_shared/report-rules.ts', marker: "'report-unanswered': 'report_unanswered'" },
    ],
  },
  {
    name: 'report-capacity',
    group: 'Reports',
    auth: 'dashboard',
    roles: 'admin, manager, viewer (agent denied)',
    idempotency:
      'Read-only report_capacity aggregate RPC; deterministic query over date range with no writes.',
    evidence: [
      { file: 'supabase/functions/_shared/report-handlers.ts', marker: 'createReportHandler' },
      { file: 'supabase/functions/_shared/report-rules.ts', marker: "'report-capacity': 'report_capacity'" },
    ],
  },
  {
    name: 'backup-export',
    group: 'Reports',
    auth: 'dashboard',
    roles: 'admin, manager',
    idempotency:
      'Deterministic phase8_build_backup_export content; upload and prune keep newest MAX_BACKUP_COPIES (4) with no prune on upload failure.',
    evidence: [
      { file: 'supabase/functions/_shared/backup-export-handler.ts', marker: 'createManualBackupHandler' },
      { file: 'supabase/functions/_shared/backup-export-core.ts', marker: 'MAX_BACKUP_COPIES' },
    ],
  },

  // ---------------------------------------------------------------- Webhook
  {
    name: 'webhook-sarvam',
    group: 'Webhook',
    auth: 'webhook',
    roles: 'Sarvam-Signature HMAC-SHA256 + 5-minute Sarvam-Timestamp',
    idempotency:
      'webhook_events unique (source, interaction_id) makes duplicate deliveries return 200 immediately; apply_inbound_result is monotonic and exactly-once per event.',
    evidence: [
      { file: 'supabase/functions/_shared/webhook-processor.ts', marker: 'inserted.duplicate === true' },
      { file: 'supabase/functions/_shared/webhook-store-supabase.ts', marker: "res.error.code === '23505'" },
    ],
  },

  // ------------------------------------------------------------------- Cron
  {
    name: 'keep-warm',
    group: 'Cron',
    auth: 'cron',
    roles: 'x-cron-secret vs CRON_SECRET; no supabase-js import',
    idempotency:
      'Read-only single GET ping to live-call /warm with timeout; no writes or job state.',
    evidence: [
      { file: 'supabase/functions/_shared/keep-warm.ts', marker: 'createKeepWarmHandler' },
      { file: 'supabase/functions/keep-warm/index.ts', marker: '/functions/v1/live-call/warm' },
    ],
  },
  {
    name: 'dispatch-due',
    group: 'Cron',
    auth: 'cron',
    roles: 'x-cron-secret vs CRON_SECRET; no Supabase JWT',
    idempotency:
      'claim_due_callbacks atomic skip-locked claim plus commit_callback_plan changed guard; only rows changed by this invocation count.',
    evidence: [
      { file: 'supabase/functions/_shared/callback-dispatch-handler.ts', marker: 'store.claimDueCallbacks' },
      { file: 'supabase/functions/_shared/callback-dispatch-store-supabase.ts', marker: "'claim_due_callbacks'" },
    ],
  },
  {
    name: 'retry-events',
    group: 'Cron',
    auth: 'cron',
    roles: 'x-cron-secret vs CRON_SECRET; no Supabase JWT',
    idempotency:
      'Failed/stale webhook events reprocessed through the same duplicate-guarded webhook_events/apply_inbound_result path, capped at MAX_EVENT_TRIES (5).',
    evidence: [
      { file: 'supabase/functions/_shared/webhook-processor.ts', marker: 'MAX_EVENT_TRIES' },
      { file: 'supabase/functions/_shared/webhook-store-supabase.ts', marker: 'apply_inbound_result' },
    ],
  },
  {
    name: 'reconcile',
    group: 'Cron',
    auth: 'cron',
    roles: 'x-cron-secret vs CRON_SECRET; no Supabase JWT',
    idempotency:
      'Skips interaction ids already present in calls; phase8_apply_reconciled_result applies via apply_inbound_result with event marker; job dispatch sync/claim idempotent.',
    evidence: [
      { file: 'supabase/functions/_shared/reconcile-handler.ts', marker: 'createReconcileHandler' },
      { file: 'supabase/functions/_shared/reconcile-store-supabase.ts', marker: 'phase8_apply_reconciled_result' },
    ],
  },
  {
    name: 'lost-call-check',
    group: 'Cron',
    auth: 'cron',
    roles: 'x-cron-secret vs CRON_SECRET; no Supabase JWT',
    idempotency:
      'phase8_lost_call_ingest dedupes missed-call sources by phase8_missed_call_sources (source, source_key) PK; duplicate keys skipped.',
    evidence: [
      { file: 'supabase/functions/_shared/lost-call-store-supabase.ts', marker: "client.rpc('phase8_lost_call_ingest'" },
      { file: 'supabase/functions/_shared/lost-call-rules.ts', marker: 'duplicates_skipped' },
    ],
  },
  {
    name: 'wallet-guard',
    group: 'Cron',
    auth: 'cron',
    roles: 'x-cron-secret vs CRON_SECRET; no Supabase JWT',
    idempotency:
      'phase8_wallet_guard_cycle raises deduped alerts per job/IST window; gated no-op when thresholds unset.',
    evidence: [
      { file: 'supabase/functions/_shared/guard-store-supabase.ts', marker: 'phase8_wallet_guard_cycle' },
      { file: 'supabase/functions/_shared/guard-jobs-handlers.ts', marker: 'createGuardJobHandler' },
    ],
  },
  {
    name: 'ticket-sla',
    group: 'Cron',
    auth: 'cron',
    roles: 'x-cron-secret vs CRON_SECRET; no Supabase JWT',
    idempotency:
      'phase8_ticket_sla_cycle escalates each due ticket once and dedupes alerts; SQL gate closed unless due times set.',
    evidence: [
      { file: 'supabase/functions/_shared/guard-store-supabase.ts', marker: 'phase8_ticket_sla_cycle' },
      { file: 'supabase/functions/_shared/guard-jobs-handlers.ts', marker: 'createGuardJobHandler' },
    ],
  },
  {
    name: 'capacity-watch',
    group: 'Cron',
    auth: 'cron',
    roles: 'x-cron-secret vs CRON_SECRET; no Supabase JWT',
    idempotency:
      'phase8_capacity_watch_cycle measures fixed 15-minute window and raises deduped capacity alerts; unconfigured no-op.',
    evidence: [
      { file: 'supabase/functions/_shared/guard-store-supabase.ts', marker: 'phase8_capacity_watch_cycle' },
      { file: 'supabase/functions/_shared/guard-jobs-handlers.ts', marker: 'createGuardJobHandler' },
    ],
  },
  {
    name: 'daily-maintenance',
    group: 'Cron',
    auth: 'cron',
    roles: 'x-cron-secret vs CRON_SECRET; no Supabase JWT',
    idempotency:
      'phase8_daily_maintenance deterministic purge/dedupe via job_runs and guarded windows; safe to rerun.',
    evidence: [
      { file: 'supabase/functions/_shared/retention-store-supabase.ts', marker: 'phase8_daily_maintenance' },
      { file: 'supabase/functions/_shared/retention-handlers.ts', marker: 'createDailyMaintenanceHandler' },
    ],
  },
  {
    name: 'audio-archive',
    group: 'Cron',
    auth: 'cron',
    roles: 'x-cron-secret vs CRON_SECRET; no Supabase JWT',
    idempotency:
      'phase8_audio_archive_state/pending/evict/clear/mark with changed flags; cap eviction recomputed per run, already-archived rows skipped.',
    evidence: [
      { file: 'supabase/functions/_shared/audio-archive-store-supabase.ts', marker: 'phase8_audio_archive_evict_candidates' },
      { file: 'supabase/functions/_shared/audio-archive-handler.ts', marker: 'createAudioArchiveHandler' },
    ],
  },
  {
    name: 'daily-digest',
    group: 'Cron',
    auth: 'cron',
    roles: 'x-cron-secret vs CRON_SECRET; no Supabase JWT',
    idempotency:
      'phase8_digest_summary computes yesterday IST counts; phase8_record_digest_delivery records one delivery status per day; disabled returns skipped with zero writes.',
    evidence: [
      { file: 'supabase/functions/_shared/digest-handler.ts', marker: 'createDailyDigestHandler' },
      { file: 'supabase/functions/_shared/digest-store-supabase.ts', marker: 'phase8_record_digest_delivery' },
    ],
  },
  {
    name: 'weekly-export',
    group: 'Cron',
    auth: 'cron',
    roles: 'x-cron-secret vs CRON_SECRET; no Supabase JWT',
    idempotency:
      'Deterministic phase8_build_backup_export content; upload/prune keeps newest MAX_BACKUP_COPIES (4) with no prune on failure.',
    evidence: [
      { file: 'supabase/functions/_shared/backup-export-handler.ts', marker: 'createWeeklyExportHandler' },
      { file: 'supabase/functions/_shared/backup-export-core.ts', marker: 'MAX_BACKUP_COPIES' },
    ],
  },
  {
    name: 'heartbeat',
    group: 'Cron',
    auth: 'cron',
    roles: 'x-cron-secret vs CRON_SECRET; no Supabase JWT',
    idempotency:
      'phase8_heartbeat_cycle claims job alerts and runs health ping in one transaction; notification claim/finish return changed booleans.',
    evidence: [
      { file: 'supabase/functions/_shared/heartbeat-handler.ts', marker: 'createHeartbeatHandler' },
      { file: 'supabase/functions/_shared/heartbeat-store-supabase.ts', marker: 'phase8_heartbeat_cycle' },
    ],
  },
  {
    name: 'health',
    group: 'Cron',
    auth: 'public',
    roles: 'GET/HEAD unauthenticated public uptime endpoint',
    idempotency:
      'Read-only GET/HEAD health check calling phase8_health_ping; no writes, cache-control no-store.',
    evidence: [
      { file: 'supabase/functions/_shared/heartbeat-handler.ts', marker: 'createHealthHandler' },
      { file: 'supabase/functions/_shared/heartbeat-handler.ts', marker: 'phase8_health_ping' },
    ],
  },
];

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function posixRelative(root, target) {
  return relative(root, target).split(sep).join('/');
}

function isInside(parent, child) {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..');
}

function makeViolation(code, extra = {}) {
  const v = { code };
  if (extra.function) v.function = extra.function;
  if (extra.file) v.file = extra.file;
  v.message = extra.message || 'Audit check failed';
  return v;
}

function dedupeViolations(violations) {
  const seen = new Set();
  const out = [];
  for (const v of violations) {
    const key = [v.code, v.function || '', v.file || '', v.message || ''].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out;
}

export function validateManifest(manifest = API_SURFACE_MANIFEST, options = {}) {
  const enforceSurface = options.enforceSurface !== false;
  const violations = [];
  if (!Array.isArray(manifest) || manifest.length === 0) {
    violations.push(makeViolation('manifest_empty', { message: 'Manifest is empty or not an array' }));
    return { ok: false, violations };
  }

  const names = new Set();
  const byGroup = {};
  const byAuth = {};
  for (const group of API_GROUPS) byGroup[group] = 0;
  for (const auth of AUTH_MODELS) byAuth[auth] = 0;

  for (const entry of manifest) {
    if (!isPlainObject(entry)) {
      violations.push(makeViolation('manifest_invalid_entry', { message: 'Manifest entry is not an object' }));
      continue;
    }
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    if (!name) {
      violations.push(makeViolation('manifest_missing_name', { message: 'Manifest entry has no name' }));
      continue;
    }
    if (names.has(name)) {
      violations.push(makeViolation('duplicate_function_name', { function: name, message: 'Duplicate function name in manifest' }));
    }
    names.add(name);

    if (!API_GROUPS.includes(entry.group)) {
      violations.push(makeViolation('unknown_group', { function: name, message: 'Manifest entry has an unknown group' }));
    } else {
      byGroup[entry.group] += 1;
    }
    if (!AUTH_MODELS.includes(entry.auth)) {
      violations.push(makeViolation('unknown_auth_model', { function: name, message: 'Manifest entry has an unknown auth model' }));
    } else {
      byAuth[entry.auth] += 1;
    }
    if (typeof entry.idempotency !== 'string' || entry.idempotency.trim().length === 0) {
      violations.push(makeViolation('missing_idempotency_contract', { function: name, message: 'Manifest entry is missing an idempotency contract' }));
    }
    if (!Array.isArray(entry.evidence) || entry.evidence.length === 0) {
      violations.push(makeViolation('missing_idempotency_evidence', { function: name, message: 'Manifest entry is missing idempotency evidence markers' }));
    } else {
      for (const item of entry.evidence) {
        if (
          !isPlainObject(item) ||
          typeof item.file !== 'string' ||
          item.file.trim().length === 0 ||
          typeof item.marker !== 'string' ||
          item.marker.length === 0
        ) {
          violations.push(makeViolation('invalid_idempotency_evidence', { function: name, message: 'Evidence item lacks a file or marker' }));
        }
      }
    }
  }

  if (enforceSurface) {
    if (manifest.length !== 52) {
      violations.push(makeViolation('surface_count_mismatch', { message: 'Manifest must contain exactly 52 functions' }));
    }
    for (const group of API_GROUPS) {
      if (byGroup[group] !== EXPECTED_GROUP_COUNTS[group]) {
        violations.push(makeViolation('group_count_mismatch', { message: 'Manifest group count does not match expected Phase 9 surface' }));
      }
    }
    for (const auth of AUTH_MODELS) {
      if (byAuth[auth] !== EXPECTED_AUTH_COUNTS[auth]) {
        violations.push(makeViolation('auth_count_mismatch', { message: 'Manifest auth-model count does not match expected Phase 9 surface' }));
      }
    }
    for (const group of API_GROUPS) {
      for (const expectedName of EXPECTED_NAMES_BY_GROUP[group]) {
        const entry = manifest.find((e) => isPlainObject(e) && e.name === expectedName);
        if (!entry) {
          violations.push(makeViolation('missing_function', { function: expectedName, message: 'Expected function is missing from manifest' }));
        } else if (entry.group !== group) {
          violations.push(makeViolation('wrong_group', { function: expectedName, message: 'Function is assigned to the wrong group' }));
        }
      }
    }
    const expectedSet = new Set(Object.values(EXPECTED_NAMES_BY_GROUP).flat());
    for (const name of names) {
      if (!expectedSet.has(name)) {
        violations.push(makeViolation('unknown_function', { function: name, message: 'Unexpected function in manifest' }));
      }
    }
  }

  return { ok: violations.length === 0, violations };
}

export function classifyViolations(violations) {
  const list = Array.isArray(violations) ? violations : [];
  const codes = [];
  const byFunction = {};
  const normalized = [];
  for (const raw of list) {
    if (typeof raw === 'string') {
      normalized.push({ code: raw, message: 'Audit check failed' });
      codes.push(raw);
      continue;
    }
    if (!isPlainObject(raw)) continue;
    const code = typeof raw.code === 'string' && raw.code.length > 0 ? raw.code : 'unknown_violation';
    const item = { code };
    if (typeof raw.function === 'string' && raw.function.length > 0) item.function = raw.function;
    if (typeof raw.file === 'string' && raw.file.length > 0) item.file = raw.file;
    item.message = typeof raw.message === 'string' ? raw.message : 'Audit check failed';
    normalized.push(item);
    codes.push(code);
    if (item.function) {
      if (!byFunction[item.function]) byFunction[item.function] = [];
      if (!byFunction[item.function].includes(code)) byFunction[item.function].push(code);
    }
  }
  const uniqueCodes = [...new Set(codes)].sort();
  return { ok: normalized.length === 0, count: normalized.length, codes: uniqueCodes, byFunction, violations: normalized };
}

export function validatePackagePins(text) {
  const violations = [];
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    violations.push(makeViolation('package_invalid_json', { message: 'package.json is not valid JSON' }));
    return { ok: false, violations };
  }
  if (!isPlainObject(parsed)) {
    violations.push(makeViolation('package_invalid_shape', { message: 'package.json root is not an object' }));
    return { ok: false, violations };
  }
  for (const key of Object.keys(parsed)) {
    if (!ALLOWED_PACKAGE_KEYS.includes(key)) {
      violations.push(makeViolation('package_extra_key', { message: 'package.json contains an unexpected top-level key' }));
    }
  }
  if (Object.prototype.hasOwnProperty.call(parsed, 'devDependencies')) {
    violations.push(makeViolation('package_dev_dependencies_forbidden', { message: 'package.json must not define devDependencies' }));
  }
  if (!isPlainObject(parsed.dependencies)) {
    violations.push(makeViolation('package_dependencies_missing', { message: 'package.json dependencies object is missing' }));
    return { ok: false, violations };
  }
  const depKeys = Object.keys(parsed.dependencies);
  for (const key of depKeys) {
    if (!Object.prototype.hasOwnProperty.call(EXPECTED_DEPENDENCIES, key)) {
      violations.push(makeViolation('package_extra_dependency', { message: 'package.json contains an unexpected dependency' }));
    }
  }
  for (const [name, version] of Object.entries(EXPECTED_DEPENDENCIES)) {
    if (!Object.prototype.hasOwnProperty.call(parsed.dependencies, name)) {
      violations.push(makeViolation('package_missing_dependency', { message: 'package.json is missing a pinned dependency' }));
    } else if (parsed.dependencies[name] !== version) {
      violations.push(makeViolation('package_wrong_version', { message: 'package.json dependency version does not match the pinned version' }));
    }
  }
  return { ok: violations.length === 0, violations };
}

export function collectBundleFiles(root) {
  const files = [];
  if (typeof root !== 'string' || root.length === 0 || !existsSync(root)) return files;
  let rootStats;
  try {
    rootStats = statSync(root);
  } catch {
    return files;
  }
  if (!rootStats.isDirectory()) return files;

  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        if (BUNDLE_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
          files.push(full);
        }
      }
    }
  };
  walk(root);
  return files;
}

export function scanBundleText(text) {
  const codes = new Set();
  const input = typeof text === 'string' ? text : '';
  for (let i = 0; i < FORBIDDEN_BUNDLE_LITERALS.length; i++) {
    if (input.includes(FORBIDDEN_BUNDLE_LITERALS[i])) {
      codes.add(literalCode(i));
    }
  }
  for (const pattern of FORBIDDEN_PATTERNS) {
    if (pattern.regex.test(input)) {
      codes.add(pattern.code);
    }
  }
  const envRegex = new RegExp(PUBLIC_ENV_REGEX_SOURCE, 'g');
  let match;
  while ((match = envRegex.exec(input)) !== null) {
    if (!ALLOWED_PUBLIC_ENV_NAMES.includes(match[0])) {
      codes.add('bundle_forbidden_public_env');
    }
  }
  return [...codes].sort();
}

export function checkSourceEnvReaders(srcRoot) {
  const violations = [];
  let filesScanned = 0;
  if (typeof srcRoot !== 'string' || srcRoot.length === 0 || !existsSync(srcRoot)) {
    violations.push(makeViolation('src_dir_missing', { file: 'src', message: 'Browser source directory is missing' }));
    return { ok: false, violations, filesScanned };
  }
  const files = collectBundleFiles(srcRoot);
  filesScanned = files.length;
  const browserConfigPath = resolve(srcRoot, BROWSER_CONFIG_REL);
  if (!existsSync(browserConfigPath)) {
    violations.push(makeViolation('browser_config_missing', { file: 'src/lib/browser-config.mjs', message: 'Sole browser env reader is missing' }));
  }
  const envReadRegex = /\b(?:process\.env|import\.meta\.env|Deno\.env)\b/;
  const directEnvNameRegex = /(?:process\.env|import\.meta\.env|Deno\.env)\.([A-Za-z0-9_]+)/g;
  const publicEnvRegex = new RegExp(PUBLIC_ENV_REGEX_SOURCE, 'g');

  for (const file of files) {
    const rel = posixRelative(srcRoot, file);
    let text;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      violations.push(makeViolation('src_file_unreadable', { file: 'src/' + rel, message: 'Source file could not be read' }));
      continue;
    }
    if (rel !== BROWSER_CONFIG_REL) {
      if (envReadRegex.test(text)) {
        violations.push(makeViolation('env_reader_outside_browser_config', { file: 'src/' + rel, message: 'Source file outside browser-config reads environment variables' }));
      }
    } else {
      let match;
      directEnvNameRegex.lastIndex = 0;
      while ((match = directEnvNameRegex.exec(text)) !== null) {
        if (!ALLOWED_PUBLIC_ENV_NAMES.includes(match[1])) {
          violations.push(makeViolation('env_reader_forbidden_name', { file: 'src/lib/browser-config.mjs', message: 'Browser env reader references a name outside the two allowed NEXT_PUBLIC_* names' }));
        }
      }
      publicEnvRegex.lastIndex = 0;
      while ((match = publicEnvRegex.exec(text)) !== null) {
        if (!ALLOWED_PUBLIC_ENV_NAMES.includes(match[0])) {
          violations.push(makeViolation('bundle_forbidden_public_env', { file: 'src/lib/browser-config.mjs', message: 'Browser env reader references an unapproved NEXT_PUBLIC_* name' }));
        }
      }
    }
  }
  return { ok: violations.length === 0, violations, filesScanned };
}

export function collectFunctionEntries(root) {
  const violations = [];
  const functionsRoot = resolve(root, 'supabase/functions');
  if (!existsSync(functionsRoot)) {
    violations.push(makeViolation('functions_dir_missing', { file: 'supabase/functions', message: 'Functions directory is missing' }));
    return { entries: [], violations };
  }
  let dirs;
  try {
    dirs = readdirSync(functionsRoot, { withFileTypes: true });
  } catch {
    violations.push(makeViolation('functions_dir_unreadable', { file: 'supabase/functions', message: 'Functions directory could not be listed' }));
    return { entries: [], violations };
  }
  const entries = [];
  const sorted = dirs
    .filter((d) => d.isDirectory() && !d.isSymbolicLink())
    .map((d) => d.name)
    .filter((name) => name !== '_shared')
    .sort();
  for (const name of sorted) {
    const entryPath = join(functionsRoot, name, 'index.ts');
    if (!existsSync(entryPath)) {
      violations.push(makeViolation('function_dir_missing_index', { function: name, file: 'supabase/functions/' + name, message: 'Function directory is missing index.ts' }));
      continue;
    }
    entries.push({ name, dir: join(functionsRoot, name), entryPath });
  }
  return { entries, violations };
}

function extractImportSpecifiers(text) {
  const specifiers = [];
  const patterns = [
    /from\s*['"]([^'"]+)['"]/g,
    /\bimport\s+['"]([^'"]+)['"]/g,
    /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const regex of patterns) {
    let m;
    while ((m = regex.exec(text)) !== null) {
      specifiers.push(m[1]);
    }
  }
  return [...new Set(specifiers)];
}

export function readImportedSources(root, entryPath, entryName) {
  const violations = [];
  const files = new Map();
  const functionsRoot = resolve(root, 'supabase/functions');
  const sharedRoot = join(functionsRoot, '_shared');
  const entryDir = dirname(entryPath);
  const name = entryName || entryDir.split(sep).pop();
  const queue = [entryPath];

  while (queue.length > 0) {
    const current = resolve(queue.shift());
    if (files.has(current)) continue;
    if (!isInside(entryDir, current) && !isInside(sharedRoot, current)) {
      violations.push(makeViolation('import_out_of_scope', { function: name, file: posixRelative(root, current), message: 'Function source resolves outside its directory and _shared' }));
      continue;
    }
    let text;
    try {
      text = readFileSync(current, 'utf8');
    } catch {
      violations.push(makeViolation('function_source_unreadable', { function: name, file: posixRelative(root, current), message: 'Function source file could not be read' }));
      continue;
    }
    files.set(current, text);
    for (const spec of extractImportSpecifiers(text)) {
      if (!spec.startsWith('.')) continue;
      let target = resolve(dirname(current), spec);
      if (!existsSync(target) && !extname(target)) {
        if (existsSync(target + '.ts')) target = target + '.ts';
      }
      if (!isInside(functionsRoot, target)) {
        violations.push(makeViolation('import_out_of_scope', { function: name, file: posixRelative(root, target), message: 'Relative import resolves outside supabase/functions' }));
        continue;
      }
      if (!isInside(entryDir, target) && !isInside(sharedRoot, target)) {
        violations.push(makeViolation('import_out_of_scope', { function: name, file: posixRelative(root, target), message: 'Relative import must stay in the function directory or _shared' }));
        continue;
      }
      if (!existsSync(target)) {
        violations.push(makeViolation('import_missing_file', { function: name, file: posixRelative(root, target), message: 'Imported local module does not exist' }));
        continue;
      }
      if (!files.has(target)) queue.push(target);
    }
  }
  return { files, violations };
}

function auditAuthAndEvidence(root, entry, closureFiles, closureText, entryText, violations) {
  const name = entry.name;
  const auth = entry.auth;

  if (auth === 'dashboard') {
    if (!closureText.includes('authenticateDashboardRequest')) {
      violations.push(makeViolation('missing_dashboard_auth_marker', { function: name, message: 'Dashboard entry closure lacks handler-side Bearer auth verification' }));
    }
    if (!closureText.includes('createSupabaseDashboardAuth')) {
      violations.push(makeViolation('missing_dashboard_auth_adapter', { function: name, message: 'Dashboard entry closure lacks the Supabase dashboard auth adapter' }));
    }
    if (!closureText.includes('preflightResponse')) {
      violations.push(makeViolation('missing_dashboard_options_marker', { function: name, message: 'Dashboard entry closure lacks OPTIONS preflight handling' }));
    }
    if (!closureText.includes('roles')) {
      violations.push(makeViolation('missing_dashboard_role_marker', { function: name, message: 'Dashboard entry closure lacks role allowlist checks' }));
    }
  } else if (auth === 'cron') {
    if (!closureText.includes('x-cron-secret') && !closureText.includes('CRON_SECRET') && !closureText.includes('createJobCronHandler')) {
      violations.push(makeViolation('missing_cron_auth_marker', { function: name, message: 'Cron entry closure lacks cron secret authentication markers' }));
    }
    if (!closureText.includes('constantTimeEqualString')) {
      violations.push(makeViolation('missing_cron_constant_time_compare', { function: name, message: 'Cron entry closure lacks constant-time secret comparison' }));
    }
    if (entryText.includes('createSupabaseDashboardAuth') || entryText.includes('authenticateDashboardRequest')) {
      violations.push(makeViolation('cron_entry_has_dashboard_jwt_auth', { function: name, message: 'Cron entry must not use dashboard Supabase JWT auth' }));
    }
  } else if (auth === 'tool') {
    if (!closureText.includes('x-tool-secret') || !closureText.includes('TOOL_SECRET')) {
      violations.push(makeViolation('missing_tool_auth_marker', { function: name, message: 'Tool entry closure lacks x-tool-secret/TOOL_SECRET authentication markers' }));
    }
    if (!entryText.includes('/warm')) {
      violations.push(makeViolation('missing_tool_warm_route', { function: name, message: 'live-call entry must keep the auth-free /warm route' }));
    }
  } else if (auth === 'webhook') {
    if (!closureText.includes('Sarvam-Signature') || !closureText.includes('Sarvam-Timestamp')) {
      violations.push(makeViolation('missing_webhook_signature_headers', { function: name, message: 'Webhook closure lacks Sarvam signature and timestamp header markers' }));
    }
    if (!closureText.includes('verifySarvamSignature')) {
      violations.push(makeViolation('missing_webhook_verify_marker', { function: name, message: 'Webhook closure lacks verifySarvamSignature' }));
    }
    if (!closureText.includes('SARVAM_WEBHOOK_SIGNING_SECRET')) {
      violations.push(makeViolation('missing_webhook_secret_marker', { function: name, message: 'Webhook entry lacks the signing secret name marker' }));
    }
  } else if (auth === 'public') {
    if (!/GET/.test(closureText) || !/HEAD/.test(closureText)) {
      violations.push(makeViolation('missing_public_get_head_marker', { function: name, message: 'Public health closure lacks GET/HEAD method handling' }));
    }
    if (!closureText.includes('phase8_health_ping')) {
      violations.push(makeViolation('missing_public_health_rpc_marker', { function: name, message: 'Public health closure lacks phase8_health_ping' }));
    }
    if (
      entryText.includes('createSupabaseDashboardAuth') ||
      entryText.includes('authenticateDashboardRequest') ||
      entryText.includes('x-tool-secret') ||
      entryText.includes('x-cron-secret')
    ) {
      violations.push(makeViolation('public_entry_has_auth_requirement', { function: name, message: 'Public health entry must not require dashboard, tool or cron auth' }));
    }
  }

  for (const item of entry.evidence || []) {
    if (!isPlainObject(item) || typeof item.file !== 'string' || typeof item.marker !== 'string') continue;
    const expectedPath = resolve(root, item.file);
    const sourceText = closureFiles.get(expectedPath);
    if (typeof sourceText !== 'string') {
      violations.push(makeViolation('evidence_file_not_in_closure', { function: name, file: item.file, message: 'Idempotency evidence file is not in the entry source closure' }));
      continue;
    }
    if (!sourceText.includes(item.marker)) {
      violations.push(makeViolation('missing_idempotency_evidence', { function: name, file: item.file, message: 'Declared idempotency evidence marker was not found in the source closure' }));
    }
  }
}

export function auditScope(options = {}) {
  const root = options.root ? resolve(options.root) : DEFAULT_ROOT;
  const srcRoot = options.srcRoot ? resolve(options.srcRoot) : join(root, 'src');
  const outDir = options.outDir ? resolve(options.outDir) : join(root, 'out');
  const packageJsonPath = options.packageJsonPath
    ? resolve(options.packageJsonPath)
    : join(root, 'package.json');
  const manifest = Array.isArray(options.manifest) ? options.manifest : API_SURFACE_MANIFEST;
  const enforceSurface =
    options.enforceSurface !== undefined
      ? options.enforceSurface
      : manifest === API_SURFACE_MANIFEST;

  const violations = [];

  const manifestResult = validateManifest(manifest, { enforceSurface });
  violations.push(...manifestResult.violations);

  const treeResult = collectFunctionEntries(root);
  violations.push(...treeResult.violations);
  const treeByName = new Map(treeResult.entries.map((e) => [e.name, e]));

  const manifestNames = new Set(manifest.filter(isPlainObject).map((e) => e.name));
  for (const entry of manifest) {
    if (!isPlainObject(entry) || typeof entry.name !== 'string') continue;
    if (!treeByName.has(entry.name)) {
      if (isPlainObject(entry) && entry.name) {
        // Missing function is already reported when enforcing the expected surface.
        if (!enforceSurface || !Object.values(EXPECTED_NAMES_BY_GROUP).flat().includes(entry.name)) {
          violations.push(makeViolation('missing_function', { function: entry.name, message: 'Manifest function directory is missing' }));
        }
      }
    }
  }
  for (const treeEntry of treeResult.entries) {
    if (!manifestNames.has(treeEntry.name)) {
      violations.push(makeViolation('unknown_function', { function: treeEntry.name, file: 'supabase/functions/' + treeEntry.name, message: 'Function directory is not in the Phase 9 manifest' }));
    }
  }

  for (const entry of manifest) {
    if (!isPlainObject(entry) || typeof entry.name !== 'string') continue;
    const treeEntry = treeByName.get(entry.name);
    if (!treeEntry) continue;

    const closure = readImportedSources(root, treeEntry.entryPath, entry.name);
    violations.push(...closure.violations);
    const closureText = [...closure.files.values()].join('\n');
    const entryText = closure.files.get(resolve(treeEntry.entryPath)) || '';

    const isAllowlistedNoImport = SUPABASE_IMPORT_ALLOWLIST.includes(entry.name);
    if (isAllowlistedNoImport) {
      if (entryText.includes('@supabase/supabase-js')) {
        violations.push(makeViolation('allowlisted_entry_unexpected_supabase_import', { function: entry.name, message: 'keep-warm is the explicit no-supabase-import allowlist entry' }));
      }
    } else if (!entryText.includes(PINNED_SUPABASE_IMPORT)) {
      violations.push(makeViolation('missing_pinned_supabase_import', { function: entry.name, message: 'Entry must import npm:@supabase/supabase-js@2.120.1' }));
    }

    const supabaseRegex = /@supabase\/supabase-js(?:@[A-Za-z0-9._-]+)?/g;
    for (const [filePath, text] of closure.files.entries()) {
      let m;
      supabaseRegex.lastIndex = 0;
      while ((m = supabaseRegex.exec(text)) !== null) {
        const match = m[0];
        const before = text.slice(Math.max(0, m.index - 4), m.index);
        if (match !== PINNED_SUPABASE_VERSION || before !== 'npm:') {
          violations.push(makeViolation('unpinned_supabase_import', { function: entry.name, file: posixRelative(root, filePath), message: 'Unpinned or pre-release @supabase/supabase-js import found' }));
        }
      }
    }

    auditAuthAndEvidence(root, entry, closure.files, closureText, entryText, violations);
  }

  let packagePinsOk = false;
  try {
    const pkgText = readFileSync(packageJsonPath, 'utf8');
    const pkgResult = validatePackagePins(pkgText);
    violations.push(...pkgResult.violations);
    packagePinsOk = pkgResult.ok;
  } catch {
    violations.push(makeViolation('package_read_error', { file: 'package.json', message: 'package.json could not be read' }));
    packagePinsOk = false;
  }

  const bundleCodes = new Set();
  const srcEnvResult = checkSourceEnvReaders(srcRoot);
  violations.push(...srcEnvResult.violations);
  for (const v of srcEnvResult.violations) bundleCodes.add(v.code);

  const addBundleViolations = (files, label) => {
    for (const file of files) {
      const rel = posixRelative(label === 'src' ? srcRoot : outDir, file);
      let text;
      try {
        text = readFileSync(file, 'utf8');
      } catch {
        violations.push(makeViolation('bundle_file_unreadable', { file: label + '/' + rel, message: 'Bundle file could not be read' }));
        bundleCodes.add('bundle_file_unreadable');
        continue;
      }
      const codes = scanBundleText(text);
      for (const code of codes) {
        bundleCodes.add(code);
        violations.push(makeViolation(code, { file: label + '/' + rel, message: 'Forbidden browser bundle secret literal, pattern or env name detected' }));
      }
    }
  };

  const srcFiles = existsSync(srcRoot) ? collectBundleFiles(srcRoot) : [];
  addBundleViolations(srcFiles, 'src');

  let outFilesScanned = 0;
  let outChecked = false;
  let outStatus = 'skipped_unverified';
  if (existsSync(outDir)) {
    let outIsDir = false;
    try {
      outIsDir = statSync(outDir).isDirectory();
    } catch {
      outIsDir = false;
    }
    if (outIsDir) {
      const outFiles = collectBundleFiles(outDir);
      outFilesScanned = outFiles.length;
      outChecked = true;
      outStatus = 'checked';
      addBundleViolations(outFiles, 'out');
    }
  }

  const counts = {
    total: manifest.length,
    by_group: {},
    by_auth: {},
  };
  for (const group of API_GROUPS) counts.by_group[group] = 0;
  for (const auth of AUTH_MODELS) counts.by_auth[auth] = 0;
  for (const entry of manifest) {
    if (!isPlainObject(entry)) continue;
    if (API_GROUPS.includes(entry.group)) counts.by_group[entry.group] += 1;
    if (AUTH_MODELS.includes(entry.auth)) counts.by_auth[entry.auth] += 1;
  }

  const normalizedViolations = dedupeViolations(violations);
  const functions = manifest
    .filter(isPlainObject)
    .map((entry) => ({
      name: entry.name,
      group: entry.group,
      auth: entry.auth,
      idempotency: entry.idempotency,
    }));

  return {
    ok: normalizedViolations.length === 0,
    counts,
    functions,
    violations: normalizedViolations,
    package_pins_ok: packagePinsOk,
    src_files_scanned: srcFiles.length,
    out_files_scanned: outFilesScanned,
    out_checked: outChecked,
    out_status: outStatus,
    bundle_violations: [...bundleCodes].sort(),
  };
}

function parseCliArgs(argv) {
  const options = { json: false };
  const errors = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') {
      options.json = true;
    } else if (arg === '--root' || arg === '--src-root' || arg === '--out-dir' || arg === '--package-json') {
      const value = argv[i + 1];
      if (typeof value !== 'string' || value.length === 0) {
        errors.push(arg);
      } else {
        options[arg === '--root' ? 'root' : arg === '--src-root' ? 'srcRoot' : arg === '--out-dir' ? 'outDir' : 'packageJsonPath'] = value;
        i += 1;
      }
    } else {
      errors.push(arg);
    }
  }
  return { options, errors };
}

function runCli() {
  const { options, errors } = parseCliArgs(process.argv.slice(2));
  if (errors.length > 0) {
    process.stdout.write(JSON.stringify({ ok: false, error: 'invalid_arguments', violations: [{ code: 'invalid_arguments', message: 'Unsupported CLI arguments' }] }) + '\n');
    process.exitCode = 1;
    return;
  }
  const result = auditScope(options);
  if (options.json) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } else {
    const summary = {
      ok: result.ok,
      total_functions: result.counts.total,
      by_group: result.counts.by_group,
      by_auth: result.counts.by_auth,
      package_pins_ok: result.package_pins_ok,
      src_files_scanned: result.src_files_scanned,
      out_files_scanned: result.out_files_scanned,
      out_checked: result.out_checked,
      out_status: result.out_status,
      bundle_violations: result.bundle_violations,
      violation_codes: classifyViolations(result.violations).codes,
    };
    process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
  }
  process.exitCode = result.ok ? 0 : 1;
}

const isMain =
  typeof process.argv[1] === 'string' &&
  resolve(process.argv[1]) === resolve(SCRIPT_PATH);

if (isMain) {
  runCli();
}
