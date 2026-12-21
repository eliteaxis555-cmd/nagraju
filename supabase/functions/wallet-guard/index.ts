/**
 * Phase 8 wallet-guard Edge Function (JOB-04, WALLET-03, T-8-25, T-8-27,
 * T-8-28).
 *
 * Route: POST /functions/v1/wallet-guard
 *
 * Cron-only endpoint authenticated by a constant-time compare of the
 * x-cron-secret header against the Edge secret CRON_SECRET. Deploy with
 * Supabase JWT verification disabled (--no-verify-jwt); no Supabase JWT is
 * read or checked here. Non-POST methods (including CORS preflight) return
 * 405 with Allow: POST and no CORS headers.
 *
 * On a valid POST the handler calls RPC phase8_wallet_guard_cycle(p_now),
 * which derives the credit alert level from wallet_summary, inserts at most
 * one deduped pending wallet_alert notification per level and 6-hour UTC
 * bucket, and never stops calls or mutates settings/wallet rows. The
 * response carries only { ok, level, alerts_created }. A blank/missing
 * required env returns constant JSON 500 { ok:false,
 * error:'server_misconfigured' }.
 *
 * Edge secret/env names used (values are read from the runtime environment
 * and never logged, echoed, interpolated or placed in responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - CRON_SECRET
 *
 * Thin wiring only: auth, cycle dispatch, allowlisted counts and safe
 * errors live in the tested ../_shared/guard-jobs-handlers.ts and
 * ../_shared/guard-store-supabase.ts modules.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseGuardStore } from '../_shared/guard-store-supabase.ts';
import { createGuardJobHandler } from '../_shared/guard-jobs-handlers.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const cronSecret = Deno.env.get('CRON_SECRET');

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
  const store = createSupabaseGuardStore(client);
  const handler = createGuardJobHandler({
    job: 'wallet-guard',
    auth: { cronSecret },
    store,
    now: () => new Date().toISOString(),
  });
  Deno.serve((req) => handler(req));
}
