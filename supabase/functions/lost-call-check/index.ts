/**
 * Phase 8 hourly lost-call-check Edge Function (PIPE-14, PRIV-04, T-8-19,
 * T-8-20, T-8-22).
 *
 * Route: POST /functions/v1/lost-call-check
 *
 * Cron-only endpoint authenticated by a constant-time compare of the
 * x-cron-secret header against the Edge secret CRON_SECRET. Deploy with
 * Supabase JWT verification disabled (--no-verify-jwt); no Supabase JWT is
 * read or checked here. OPTIONS and every non-POST method return 405 with
 * Allow: POST (no CORS preflight).
 *
 * On a valid POST the handler checks the Vobiz CDR credentials and
 * settings.business_number; when either is missing it makes zero provider
 * calls and returns {ok:true, missed_created:0, missed_calls_created:0,
 * provider_configured:false}. Otherwise it reads up to 5 pages (limit 100)
 * of inbound Vobiz call records for the last 2 hours, filters destinations
 * to the configured business number, normalises E.164 callers and start
 * times, calls RPC phase8_lost_call_ingest('vobiz_cdr', rows) and returns
 * counts only (missed_created equals followups_created). Provider failures
 * map to fixed 502 provider_error.
 *
 * Edge secret names used (values are read from the runtime environment and
 * never logged, echoed, interpolated or placed in responses):
 *   - SUPABASE_URL (required)
 *   - SUPABASE_SERVICE_ROLE_KEY (required)
 *   - CRON_SECRET (required)
 *   - VOBIZ_AUTH_ID (optional; blank allowed - honest provider_configured:false)
 *   - VOBIZ_AUTH_TOKEN (optional; blank allowed - honest provider_configured:false)
 *
 * Thin wiring only: auth, pagination, normalisation and count shaping live in
 * the tested ../_shared/lost-call-handler.ts, ../_shared/lost-call-rules.ts
 * and ../_shared/vobiz-cdr.ts modules.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseLostCallStore } from '../_shared/lost-call-store-supabase.ts';
import { createLostCallCheckHandler } from '../_shared/lost-call-handler.ts';
import { createVobizCdrClient } from '../_shared/vobiz-cdr.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const cronSecret = Deno.env.get('CRON_SECRET');
const vobizAuthId = Deno.env.get('VOBIZ_AUTH_ID') ?? '';
const vobizAuthToken = Deno.env.get('VOBIZ_AUTH_TOKEN') ?? '';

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
  const store = createSupabaseLostCallStore(client);
  const vobiz = createVobizCdrClient({
    authId: vobizAuthId,
    authToken: vobizAuthToken,
  });
  const handler = createLostCallCheckHandler({
    cronSecret,
    store,
    vobiz,
    now: () => new Date().toISOString(),
  });
  Deno.serve((req) => handler(req));
}
