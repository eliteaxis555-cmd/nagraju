/**
 * Phase 8 weekly-export Edge Function (JOB-09, PRIV-04, SEC-03, T-8-37..T-8-41).
 *
 * Route: POST /functions/v1/weekly-export
 *
 * Cron-only endpoint authenticated by a constant-time compare of the
 * x-cron-secret header against the Edge secret CRON_SECRET. Deploy with
 * Supabase JWT verification disabled (--no-verify-jwt); no Supabase JWT is
 * read or checked here. Non-POST methods (including CORS preflight) return
 * 405 with Allow: POST and no CORS headers.
 *
 * On a valid POST the handler builds the deterministic backup export through
 * RPC phase8_build_backup_export (contacts, calls without transcripts,
 * tickets, follow-ups and wallet entries), uploads the JSON to the private
 * phase8-weekly-backups bucket, keeps the newest 4 copies, optionally sends
 * one off-project email copy with a bounded attachment and returns exactly
 * {ok, copies_kept, storage_copy, email_copy, trigger:'weekly'} where ok is
 * true only when the storage copy was created and the email copy was accepted
 * by the provider. A blank/missing required env returns constant JSON 500
 * {ok:false, error:'server_misconfigured'}.
 *
 * Edge secret/env names used (values are read from the runtime environment
 * and never logged, echoed, interpolated or placed in responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - CRON_SECRET
 *   - RESEND_API_KEY (optional; blank means email copy not configured)
 *   - RESEND_FROM_EMAIL (optional; blank means email copy not configured)
 *   - DEVELOPER_BACKUP_EMAIL (optional; blank means email copy not configured)
 *
 * Thin wiring only: auth, export/upload/prune/email orchestration, attachment
 * size guard and safe errors live in the tested
 * ../_shared/backup-export-handler.ts, ../_shared/backup-export-core.ts,
 * ../_shared/backup-store-supabase.ts and ../_shared/resend-email.ts modules.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseBackupStore } from '../_shared/backup-store-supabase.ts';
import { createWeeklyExportHandler } from '../_shared/backup-export-handler.ts';
import { createResendEmailSender } from '../_shared/resend-email.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const cronSecret = Deno.env.get('CRON_SECRET');
const resendApiKey = Deno.env.get('RESEND_API_KEY') ?? '';
const resendFromEmail = Deno.env.get('RESEND_FROM_EMAIL') ?? '';
const developerBackupEmail = Deno.env.get('DEVELOPER_BACKUP_EMAIL') ?? '';

function misconfiguredResponse(): Response {
  return new Response(JSON.stringify({ ok: false, error: 'server_misconfigured' }), {
    status: 500,
    headers: { 'content-type': 'application/json' },
  });
}

if (
  typeof supabaseUrl !== 'string' ||
  supabaseUrl.trim().length === 0 ||
  typeof serviceRoleKey !== 'string' ||
  serviceRoleKey.trim().length === 0 ||
  typeof cronSecret !== 'string' ||
  cronSecret.trim().length === 0
) {
  Deno.serve(() => misconfiguredResponse());
} else {
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const store = createSupabaseBackupStore(client);
  const emailSender = createResendEmailSender({
    apiKey: resendApiKey,
    fromEmail: resendFromEmail,
  });
  const handler = createWeeklyExportHandler({
    auth: { cronSecret },
    store,
    storage: store,
    emailSender,
    developerEmail: developerBackupEmail,
    now: () => Date.now(),
  });
  Deno.serve((req) => handler(req));
}
