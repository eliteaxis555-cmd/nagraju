/**
 * Phase 6 agent-modes Edge Function (UI-10, LIVE-07).
 *
 * Route: POST /functions/v1/agent-modes
 *
 * Deploy with Supabase JWT verification disabled (--no-verify-jwt). The
 * platform does not verify the caller token; authentication is handler-side:
 * the Authorization header must carry a Bearer user access token, verified
 * through Supabase Auth getUser plus an active profile/role check inside the
 * shared auth helper before any RPC or database call. Only admin and manager
 * accounts are allowed; the actor is always the verified profile id, never a
 * request field. The saved start-hook/ticket-tool modes are recorded in
 * settings while the live-call endpoint reads its own mode Edge secrets, so
 * the operator aligns them (documented on the Agent screen).
 *
 * The browser sends the user access token plus the publishable apikey from
 * invokeDashboardFunction. Edge secret names used (values are read from the
 * runtime environment and never logged, echoed, interpolated or placed in
 * responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *
 * Thin wiring only: request auth, validation, role gating and response
 * shaping live in the tested ../_shared/settings-handlers.ts module.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';
import { createSupabaseAdminStore } from '../_shared/admin-store-supabase.ts';
import { createAgentModesHandler } from '../_shared/settings-handlers.ts';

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
  const handler = createAgentModesHandler({
    auth: createSupabaseDashboardAuth(client),
    store: createSupabaseAdminStore(client),
  });
  Deno.serve((req) => handler(req));
}
