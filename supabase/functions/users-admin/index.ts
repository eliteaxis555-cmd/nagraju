/**
 * Phase 6 users-admin Edge Function (UI-13).
 *
 * Route: POST /functions/v1/users-admin
 *
 * Deploy with Supabase JWT verification disabled (--no-verify-jwt). The
 * platform does not verify the caller token; authentication is handler-side:
 * the Authorization header must carry a Bearer user access token, verified
 * through Supabase Auth getUser plus an active profile/role check inside the
 * shared auth helper before any RPC, Auth admin API or database call. Only
 * admin accounts are allowed; the actor is always the verified profile id,
 * never a request field.
 *
 * Supabase Auth admin API calls (list/create/delete users) run only
 * server-side with the service-role client inside the shared users store
 * adapter; the browser never calls the Auth admin API directly. Passwords are
 * passed only to the server-side Auth admin create call and are never
 * returned, logged, stored in audit or echoed in responses.
 *
 * The browser sends the user access token plus the publishable apikey from
 * invokeDashboardFunction. Edge secret names used (values are read from the
 * runtime environment and never logged, echoed, interpolated or placed in
 * responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *
 * Thin wiring only: request auth, validation, role gating, user/profile
 * sequencing and response shaping live in the tested
 * ../_shared/users-handlers.ts and ../_shared/users-store-supabase.ts modules.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';
import { createSupabaseAdminStore } from '../_shared/admin-store-supabase.ts';
import { createSupabaseUsersStore } from '../_shared/users-store-supabase.ts';
import { createUsersAdminHandler } from '../_shared/users-handlers.ts';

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
  const handler = createUsersAdminHandler({
    auth: createSupabaseDashboardAuth(client),
    store: createSupabaseAdminStore(client),
    usersStore: createSupabaseUsersStore(client),
  });
  Deno.serve((req) => handler(req));
}
