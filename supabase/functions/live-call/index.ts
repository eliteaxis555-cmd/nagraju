/**
 * Live-call Edge Function (Phase 4, LIVE-01, LIVE-04, LIVE-05, LIVE-06,
 * OPS-05).
 *
 * Routes on this one function:
 *   POST /functions/v1/live-call/tool-create-ticket  (create_ticket tool)
 *   POST /functions/v1/live-call/caller-context      (start-hook shell)
 *   GET|HEAD /functions/v1/live-call/warm            (auth-free constant keep-warm ping)
 *
 * Deploy with Supabase JWT verification disabled (--no-verify-jwt): Sarvam
 * sends no Supabase JWT, so the live routes authenticate with the
 * x-tool-secret header checked inside the shared handlers before any database
 * access. /warm is an auth-free constant response used only by the keep-warm
 * ping and touches no data.
 *
 * Edge secret names used (values are read from the runtime environment and
 * never logged, echoed, interpolated or placed in responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - TOOL_SECRET
 *   - TICKET_TOOL_MODE (optional, 'on' default or 'lite')
 *   - START_HOOK_MODE (optional, 'off' default, 'lite' or 'full')
 *
 * START_HOOK_MODE is the endpoint switch mirroring settings.start_hook_mode:
 * off and lite read no database (instant safe defaults); full does one
 * caller_context_bundle RPC. The launch agent remains hook-off and attaching
 * the hook to the agent is a committed agent-version change (LIVE-07).
 *
 * Thin wiring only: request auth, argument normalisation, timeout, fallback
 * wording and response shaping live in the tested ../_shared modules.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createTicketToolHandler } from '../_shared/live-tool-handler.ts';
import { createCallerContextHandler } from '../_shared/live-hook-handler.ts';
import { createSupabaseLiveStore } from '../_shared/live-store-supabase.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const toolSecret = Deno.env.get('TOOL_SECRET');
const ticketToolModeRaw = Deno.env.get('TICKET_TOOL_MODE');
const startHookModeRaw = Deno.env.get('START_HOOK_MODE');

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function misconfiguredResponse(): Response {
  return jsonResponse(500, { ok: false, error: 'server_misconfigured' });
}

const trimmedMode = typeof ticketToolModeRaw === 'string' ? ticketToolModeRaw.trim() : '';
const ticketToolMode = trimmedMode === '' ? 'on' : trimmedMode;
const modeValid = ticketToolMode === 'on' || ticketToolMode === 'lite';

const trimmedHookMode =
  typeof startHookModeRaw === 'string' ? startHookModeRaw.trim().toLowerCase() : '';
const startHookMode = trimmedHookMode === '' ? 'off' : trimmedHookMode;
const hookModeValid =
  startHookMode === 'off' || startHookMode === 'lite' || startHookMode === 'full';

if (
  typeof supabaseUrl !== 'string' ||
  supabaseUrl.trim().length === 0 ||
  typeof serviceRoleKey !== 'string' ||
  serviceRoleKey.trim().length === 0 ||
  typeof toolSecret !== 'string' ||
  toolSecret.trim().length === 0 ||
  !modeValid ||
  !hookModeValid
) {
  Deno.serve(() => misconfiguredResponse());
} else {
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const store = createSupabaseLiveStore(client);
  const toolHandler = createTicketToolHandler({
    store,
    toolSecret,
    mode: ticketToolMode === 'lite' ? 'lite' : 'on',
  });
  const hookMode: 'off' | 'lite' | 'full' =
    startHookMode === 'lite' || startHookMode === 'full' ? startHookMode : 'off';
  const hookHandler = createCallerContextHandler({
    store,
    toolSecret,
    mode: hookMode,
  });

  Deno.serve((req) => {
    const pathname = new URL(req.url).pathname;
    if (pathname.endsWith('/warm') && (req.method === 'GET' || req.method === 'HEAD')) {
      return jsonResponse(200, { ok: true, warm: true });
    }
    if (pathname.endsWith('/tool-create-ticket')) {
      return toolHandler(req);
    }
    if (pathname.endsWith('/caller-context')) {
      return hookHandler(req);
    }
    return jsonResponse(404, { ok: false, error: 'not_found' });
  });
}
