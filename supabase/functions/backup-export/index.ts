/**
 * Phase 8 backup-export Edge Function (JOB-09, PRIV-04, SEC-03, T-8-37..T-8-41).
 *
 * Route: POST /functions/v1/backup-export
 *
 * Browser-facing manual backup endpoint for admin and manager profiles only.
 * Deploy with Supabase JWT verification disabled (--no-verify-jwt); the
 * platform does not verify the caller token. Authentication is handler-side:
 * the Authorization header must carry a Bearer user access token verified
 * through Supabase Auth plus an active admin/manager profile before any body
 * read or core/store call. Agent and viewer accounts receive 403 with zero
 * core/store calls. OPTIONS returns 204 CORS preflight before non-POST 405.
 * The JSON body is capped at 64 KiB and must be exactly {action:'manual'}.
 *
 * On success the handler runs the shared backup core with trigger manual,
 * records one job_runs row through RPC phase8_record_job_run('weekly-export',
 * nowIso, ok, {copies_kept, storage_copy, email_copy, trigger:'manual'}) and
 * returns exactly {ok:true, run_id, created_at, storage_copy, email_copy,
 * copies_kept} so the UI can show warnings from the statuses. Export contents,
 * attachment bytes, recipient, API key and PII never appear in responses or
 * logs. A blank/missing required env returns constant JSON 500
 * {ok:false, error:'server_misconfigured'} (204 CORS preflight for OPTIONS).
 *
 * Edge secret/env names used (values are read from the runtime environment
 * and never logged, echoed, interpolated or placed in responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - RESEND_API_KEY (optional; blank means email copy not configured)
 *   - RESEND_FROM_EMAIL (optional; blank means email copy not configured)
 *   - DEVELOPER_BACKUP_EMAIL (optional; blank means email copy not configured)
 *
 * Thin wiring only: auth, role check, strict body, core orchestration,
 * job_runs recording and safe errors live in the tested
 * ../_shared/backup-export-handler.ts, ../_shared/backup-export-core.ts,
 * ../_shared/backup-store-supabase.ts and ../_shared/resend-email.ts modules.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';
import { createSupabaseBackupStore } from '../_shared/backup-store-supabase.ts';
import { createManualBackupHandler } from '../_shared/backup-export-handler.ts';
import { createResendEmailSender } from '../_shared/resend-email.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const resendApiKey = Deno.env.get('RESEND_API_KEY') ?? '';
const resendFromEmail = Deno.env.get('RESEND_FROM_EMAIL') ?? '';
const developerBackupEmail = Deno.env.get('DEVELOPER_BACKUP_EMAIL') ?? '';

function misconfiguredResponse(req: Request): Response {
  const preflight = Boolean(req && req.method === 'OPTIONS');
  return new Response(
    preflight ? null : JSON.stringify({ ok: false, error: 'server_misconfigured' }),
    preflight
      ? {
          status: 204,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'POST, OPTIONS',
            'access-control-allow-headers': 'authorization, apikey, content-type',
          },
        }
      : {
          status: 500,
          headers: {
            'content-type': 'application/json',
            'access-control-allow-origin': '*',
          },
        },
  );
}

if (
  typeof supabaseUrl !== 'string' ||
  supabaseUrl.trim().length === 0 ||
  typeof serviceRoleKey !== 'string' ||
  serviceRoleKey.trim().length === 0
) {
  Deno.serve((req) => misconfiguredResponse(req));
} else {
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const store = createSupabaseBackupStore(client);
  const emailSender = createResendEmailSender({
    apiKey: resendApiKey,
    fromEmail: resendFromEmail,
  });
  const handler = createManualBackupHandler({
    auth: createSupabaseDashboardAuth(client),
    store,
    storage: store,
    emailSender,
    developerEmail: developerBackupEmail,
    now: () => Date.now(),
  });
  Deno.serve((req) => handler(req));
}
