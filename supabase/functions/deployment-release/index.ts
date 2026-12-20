/**
 * Phase 6 deployment-release Edge Function (KNOW-04, OPS-02, UI-10).
 *
 * Route: POST /functions/v1/deployment-release
 *
 * Admin/manager only. Guarded release and rollback of the configured single
 * Sarvam deployment. The request is validated by the shared release
 * validator and must carry confirm: true; release requires a recorded agent
 * version and a recorded staging test for the target version, rollback
 * rejects the known current version, and strategy active_patch is refused
 * unless the operator-recorded active_version_patch_verified setting is true.
 * The safe default is pause -> update -> resume; every step (including
 * failures and recovery resume attempts) is logged through the audited
 * deployment step log with the verified profile id as actor and no keys or
 * PII. An unconfigured deployment is refused with deployment_not_configured
 * before any provider call. Deploy with Supabase JWT verification disabled
 * (--no-verify-jwt). Authentication is handler-side: the Authorization header
 * must carry a Bearer user access token, verified through Supabase Auth
 * getUser plus an active profile/role check inside the shared auth helper
 * before any store or provider call. Agent and viewer accounts are denied
 * and the actor is always the verified profile id, never a request field.
 *
 * The browser sends the user access token plus the publishable apikey from
 * invokeDashboardFunction. Edge secret names used (values are read from the
 * runtime environment and never logged, echoed, interpolated or placed in
 * responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - SARVAM_API_KEY
 *
 * The Sarvam API key is server-side only. Guarded release/rollback default to
 * pause -> update -> resume; the active PATCH path is refused unless the
 * operator-recorded active_version_patch_verified setting is true
 * (procedural operator gate, not DB-enforced). No unattended agent authoring
 * call is made here and the agent identity is never changed.
 *
 * Thin wiring only: auth, validation, role gating, deployment guards, step
 * logging and response shaping live in the tested
 * ../_shared/deployment-handlers.ts and ../_shared/deployment-sarvam.ts
 * modules.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';
import { createSupabaseAdminStore } from '../_shared/admin-store-supabase.ts';
import { createSarvamDeploymentPort } from '../_shared/deployment-sarvam.ts';
import { createDeploymentReleaseHandler } from '../_shared/deployment-handlers.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const sarvamApiKey = Deno.env.get('SARVAM_API_KEY');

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
  serviceRoleKey.trim().length === 0 ||
  typeof sarvamApiKey !== 'string' ||
  sarvamApiKey.trim().length === 0
) {
  Deno.serve((req) => misconfiguredResponse(req));
} else {
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const sarvam = createSarvamDeploymentPort({ apiKey: sarvamApiKey });
  const handler = createDeploymentReleaseHandler({
    auth: createSupabaseDashboardAuth(client),
    store: createSupabaseAdminStore(client),
    sarvam,
  });
  Deno.serve((req) => handler(req));
}
