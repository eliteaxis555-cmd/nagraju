/**
 * Phase 7 dispatch-due Edge Function (FOLLOW-04, FOLLOW-06, FOLLOW-07,
 * FOLLOW-08).
 *
 * Route: POST /functions/v1/dispatch-due
 *
 * Cron/operator-only endpoint: authenticated by a constant-time compare of the
 * x-cron-secret header against the Edge secret CRON_SECRET. Deploy with
 * Supabase JWT verification disabled (--no-verify-jwt) so the plain header
 * auth works; no Supabase JWT is read or checked here. The endpoint is
 * callable now; Phase 8 owns pg_cron scheduling and job_runs; no cron.schedule
 * is created here.
 *
 * Automatic callbacks stay off unless the complete callback gate is open in
 * settings and the Sarvam outbound provider is configured. A blank/missing
 * SARVAM_API_KEY is allowed: the outbound port reports unavailable, the
 * handler still prepares and commits callback plans and returns
 * provider_configured false with zero claim/dial calls (never fabricated
 * dials or attempts). The handler does not require or parse a JSON body.
 *
 * Edge secret names used (values are read from the runtime environment and
 * never logged, echoed, interpolated or placed in responses):
 *   - SUPABASE_URL (required)
 *   - SUPABASE_SERVICE_ROLE_KEY (required)
 *   - CRON_SECRET (required)
 *   - SARVAM_API_KEY (optional, blank allowed)
 *
 * Thin wiring only: auth, gate/prepare/claim/dial/record logic and
 * counts-only responses live in the tested
 * ../_shared/callback-dispatch-handler.ts module.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseCallbackDispatchStore } from '../_shared/callback-dispatch-store-supabase.ts';
import { createDispatchDueHandler } from '../_shared/callback-dispatch-handler.ts';
import { createSarvamOutboundPort } from '../_shared/outbound-sarvam.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const cronSecret = Deno.env.get('CRON_SECRET');
const sarvamApiKey = Deno.env.get('SARVAM_API_KEY') ?? '';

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
  const store = createSupabaseCallbackDispatchStore(client);
  const outbound = createSarvamOutboundPort({ apiKey: sarvamApiKey });
  const handler = createDispatchDueHandler({
    store,
    outbound,
    cronSecret,
    now: () => Date.now(),
  });
  Deno.serve((req) => handler(req));
}
