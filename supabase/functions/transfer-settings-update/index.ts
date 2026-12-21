/**
 * Phase 7 transfer-settings-update Edge Function (FOLLOW-01, FOLLOW-02, UI-06).
 *
 * Route: POST /functions/v1/transfer-settings-update
 *
 * Deploy with Supabase JWT verification disabled (--no-verify-jwt). The
 * platform does not verify the caller token; authentication is handler-side:
 * the Authorization header must carry a Bearer user access token, verified
 * through Supabase Auth getUser plus an active profile and admin/manager-only
 * role check inside the shared auth helper before any RPC call. Agent and
 * viewer accounts are denied and the actor is always the verified profile id,
 * never a request field.
 *
 * The browser sends the user access token plus the publishable apikey from
 * invokeDashboardFunction. Edge secret/env names used (values are read from
 * the runtime environment and never logged, echoed, interpolated or placed in
 * responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *
 * Thin wiring only: request auth, validation, role gating and response
 * shaping live in the tested ../_shared/transfer-handlers.ts module.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';
import { createSupabaseTransferStore } from '../_shared/transfer-store-supabase.ts';
import { createTransferSettingsUpdateHandler } from '../_shared/transfer-handlers.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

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
  const handler = createTransferSettingsUpdateHandler({
    auth: createSupabaseDashboardAuth(client),
    store: createSupabaseTransferStore(client),
  });
  Deno.serve((req) => handler(req));
}
