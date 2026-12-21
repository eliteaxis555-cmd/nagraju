/**
 * Phase 8 hourly heartbeat Edge Function (JOB-02, JOB-10, TICKET-04,
 * PIPE-12, T-8-06, T-8-09, T-8-10).
 *
 * Route: POST /functions/v1/heartbeat
 * Cron-only endpoint authenticated by a constant-time compare of the
 * x-cron-secret header against the Edge secret CRON_SECRET. Deploy with
 * Supabase JWT verification disabled (--no-verify-jwt); no Supabase JWT is
 * read or checked here. OPTIONS and every non-POST method return 405 with
 * Allow: POST (no CORS preflight).
 *
 * On a valid POST the handler calls phase8_heartbeat_cycle(p_now) (which
 * claims job alerts and pings the database health check in one transaction),
 * drains pending notifications through the Resend HTTPS email sender, and
 * returns counts only. A blank/missing required env returns constant JSON
 * 500 { ok:false, error:'server_misconfigured' }.
 *
 * Edge secret names used (values are read from the runtime environment and
 * never logged, echoed or placed in responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - CRON_SECRET
 *   - RESEND_API_KEY (optional; blank allowed)
 *   - RESEND_FROM_EMAIL (optional; blank allowed)
 *
 * Thin wiring only: auth, cycle, outbox and safe responses live in the
 * tested ../_shared/heartbeat-handler.ts module.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseHeartbeatStore } from '../_shared/heartbeat-store-supabase.ts';
import { createHeartbeatHandler } from '../_shared/heartbeat-handler.ts';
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
  const store = createSupabaseHeartbeatStore(client);
  const emailSender = createResendEmailSender({
    apiKey: resendApiKey,
    fromEmail: resendFromEmail,
  });
  const handler = createHeartbeatHandler({
    cronSecret,
    store,
    emailSender,
    now: () => new Date().toISOString(),
  });
  Deno.serve((req) => handler(req));
}
