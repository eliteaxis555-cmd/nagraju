/**
 * Phase 8 reconcile Edge Function (PIPE-13, PIPE-15, PRIV-04).
 *
 * Route: POST /functions/v1/reconcile
 *
 * Cron-only endpoint authenticated by a constant-time compare of the
 * x-cron-secret header against the Edge secret CRON_SECRET. Deploy with
 * Supabase JWT verification disabled (--no-verify-jwt); no Supabase JWT is
 * read or checked here. OPTIONS and every non-POST method return 405 with
 * Allow: POST (no CORS preflight).
 *
 * On a valid POST the handler:
 *   - best-effort syncs job dispatches and claims job alerts;
 *   - drains pending notifications through the Resend HTTPS sender;
 *   - runs the quote-mismatch backfill RPC;
 *   - reads allowlisted Sarvam provider config (including the newest
 *     agents.sarvam_app_id ordered app_version desc nulls last);
 *   - when unconfigured (missing org/workspace/deployment/app id or blank
 *     SARVAM_API_KEY) makes zero Sarvam calls and returns
 *     {ok:true, backfilled:0, deliveries_retried:0, provider_configured:false};
 *   - otherwise lists Sarvam analytics interactions for the last 24 hours,
 *     backfills missing calls through phase8_apply_reconciled_result
 *     (which calls apply_inbound_result), lists failed webhook deliveries and
 *     retries at most 200 attempt ids, returning counts only.
 *
 * Edge secret names used (values are read from the runtime environment and
 * never logged, echoed, interpolated or placed in responses):
 *   - SUPABASE_URL (required)
 *   - SUPABASE_SERVICE_ROLE_KEY (required)
 *   - CRON_SECRET (required)
 *   - SARVAM_API_KEY (optional; blank allowed - honest provider_configured:false)
 *   - RESEND_API_KEY (optional; blank allowed)
 *   - RESEND_FROM_EMAIL (optional; blank allowed)
 *
 * Thin wiring only: auth, job bookkeeping, outbox, backfill and bounded
 * provider calls live in the tested ../_shared/reconcile-handler.ts module
 * and its ports.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseReconcileStore } from '../_shared/reconcile-store-supabase.ts';
import { createReconcileHandler } from '../_shared/reconcile-handler.ts';
import { createSarvamReconcilePort } from '../_shared/reconcile-sarvam.ts';
import { createResendEmailSender } from '../_shared/resend-email.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const cronSecret = Deno.env.get('CRON_SECRET');
const sarvamApiKey = Deno.env.get('SARVAM_API_KEY') ?? '';
const resendApiKey = Deno.env.get('RESEND_API_KEY') ?? '';
const resendFromEmail = Deno.env.get('RESEND_FROM_EMAIL') ?? '';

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
  const store = createSupabaseReconcileStore(client);
  const analytics = createSarvamReconcilePort({ apiKey: sarvamApiKey });
  const emailSender = createResendEmailSender({
    apiKey: resendApiKey,
    fromEmail: resendFromEmail,
  });
  const handler = createReconcileHandler({
    cronSecret,
    store,
    analytics,
    emailSender,
    now: () => new Date().toISOString(),
  });
  Deno.serve((req) => handler(req));
}
