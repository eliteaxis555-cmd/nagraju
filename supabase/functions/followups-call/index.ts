/**
 * Phase 7 followups-call Edge Function (FOLLOW-05, FOLLOW-07, FOLLOW-08).
 *
 * Route: POST /functions/v1/followups-call
 *
 * Deploy with Supabase JWT verification disabled (--no-verify-jwt). The
 * platform does not verify the caller token; authentication is handler-side:
 * the Authorization header must carry a Bearer user access token, verified
 * through Supabase Auth getUser plus an active profile and admin/manager/agent
 * role check inside the shared auth helper before any RPC or provider call.
 * Viewer accounts are denied and the actor is always the verified profile id,
 * never a request field.
 *
 * The browser sends the user access token plus the publishable apikey from
 * invokeDashboardFunction. Edge secret/env names used (values are read from
 * the runtime environment and never logged, echoed, interpolated or placed in
 * responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - SARVAM_API_KEY (optional: a blank key is allowed so record_result still
 *     works; call_now then returns an honest provider_not_configured error and
 *     no provider request is attempted)
 *
 * Thin wiring only: request auth, validation, role gating, call-now provider
 * orchestration and result capture live in the tested
 * ../_shared/followups-handlers.ts module.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';
import { createSupabaseFollowupsStore } from '../_shared/followups-store-supabase.ts';
import { createSarvamOutboundPort } from '../_shared/outbound-sarvam.ts';
import { createFollowupsCallHandler } from '../_shared/followups-handlers.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const sarvamApiKey = Deno.env.get('SARVAM_API_KEY') ?? '';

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
  const handler = createFollowupsCallHandler({
    auth: createSupabaseDashboardAuth(client),
    store: createSupabaseFollowupsStore(client),
    outbound: createSarvamOutboundPort({ apiKey: sarvamApiKey }),
    now: () => Date.now(),
  });
  Deno.serve((req) => handler(req));
}
