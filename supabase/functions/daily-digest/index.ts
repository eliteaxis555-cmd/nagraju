/**
 * Phase 8 daily-digest Edge Function (JOB-07, PRIV-04, SEC-03, T-8-37..T-8-41).
 *
 * Route: POST /functions/v1/daily-digest
 *
 * Cron-only endpoint authenticated by a constant-time compare of the
 * x-cron-secret header against the Edge secret CRON_SECRET. Deploy with
 * Supabase JWT verification disabled (--no-verify-jwt); no Supabase JWT is
 * read or checked here. Non-POST methods (including CORS preflight) return
 * 405 with Allow: POST and no CORS headers.
 *
 * On a valid POST the handler reads allowlisted settings digest_enabled,
 * digest_time and alert_email. When the digest is disabled or the time is not
 * set it returns HTTP 200 {ok:true, sent:false, delivery_status:
 * 'not_configured', skipped:true} with zero provider calls and zero
 * notification writes. Otherwise it computes yesterday's IST date, calls RPC
 * phase8_digest_summary, sends a counts-only summary through the HTTPS Resend
 * sender only when alert_email and the sender are configured, and records
 * provider_accepted/not_configured/failed through RPC
 * phase8_record_digest_delivery. WhatsApp is never attempted and inbox
 * delivery is never claimed. A blank/missing required env returns constant
 * JSON 500 {ok:false, error:'server_misconfigured'}.
 *
 * Edge secret/env names used (values are read from the runtime environment
 * and never logged, echoed, interpolated or placed in responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - CRON_SECRET
 *   - RESEND_API_KEY (optional; blank means email sender not configured)
 *   - RESEND_FROM_EMAIL (optional; blank means email sender not configured)
 *
 * Thin wiring only: auth, gating, IST yesterday date, summary email text,
 * honest delivery statuses and safe errors live in the tested
 * ../_shared/digest-handler.ts, ../_shared/digest-store-supabase.ts and
 * ../_shared/resend-email.ts modules.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseDigestStore } from '../_shared/digest-store-supabase.ts';
import { createDailyDigestHandler } from '../_shared/digest-handler.ts';
import { createResendEmailSender } from '../_shared/resend-email.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const cronSecret = Deno.env.get('CRON_SECRET');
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
  const store = createSupabaseDigestStore(client);
  const emailSender = createResendEmailSender({
    apiKey: resendApiKey,
    fromEmail: resendFromEmail,
  });
  const handler = createDailyDigestHandler({
    auth: { cronSecret },
    store,
    emailSender,
    now: () => Date.now(),
  });
  Deno.serve((req) => handler(req));
}
