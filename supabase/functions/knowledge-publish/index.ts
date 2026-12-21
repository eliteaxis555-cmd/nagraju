/**
 * Phase 6 knowledge-publish Edge Function (KNOW-02, KNOW-03, UI-07).
 *
 * Route: POST /functions/v1/knowledge-publish
 *
 * Actions: preview, publish, record_applied and mark_staging_tested over the
 * confirmed-only knowledge block generator. Applying knowledge is the
 * manual-assisted paste or MCP path only: no unattended authoring API is
 * called. A developer copies the generated block and applies it via paste or a
 * Sarvam MCP session, then records the applied app version and staging result
 * through this function.
 *
 * Deploy with Supabase JWT verification disabled (--no-verify-jwt). The
 * platform does not verify the caller token; authentication is handler-side:
 * the Authorization header must carry a Bearer user access token, verified
 * through Supabase Auth plus an active profile/role check inside the shared
 * auth helper before any database call. Only admin and manager profiles are
 * allowed; agent and viewer accounts are denied and the actor is always the
 * verified profile id, never a request field.
 *
 * The browser sends the user access token plus the publishable apikey from
 * invokeDashboardFunction. Edge secret names used (values are read from the
 * runtime environment and never logged, echoed, interpolated or placed in
 * responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *
 * Preview and publish also read transfer settings server-side from the
 * settings columns through the transfer store; disabled or incomplete transfer
 * settings render TRANSFER_OFF in the generated block.
 *
 * Thin wiring only: request auth, validation, role gating, preview/publish
 * generation and response shaping live in the tested
 * ../_shared/knowledge-publish-handler.ts module.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';
import { createSupabaseAdminStore } from '../_shared/admin-store-supabase.ts';
import { createSupabaseTransferStore } from '../_shared/transfer-store-supabase.ts';
import { createKnowledgePublishHandler } from '../_shared/knowledge-publish-handler.ts';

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
  const handler = createKnowledgePublishHandler({
    auth: createSupabaseDashboardAuth(client),
    store: createSupabaseAdminStore(client),
    transferStore: createSupabaseTransferStore(client),
  });
  Deno.serve((req) => handler(req));
}
