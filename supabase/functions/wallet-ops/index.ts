/**
 * Wallet operations Edge Function (client credit requests + admin review/reset).
 *
 * Route: POST /functions/v1/wallet-ops
 * Deploy with Supabase JWT verification disabled (--no-verify-jwt); auth is
 * enforced handler-side via Bearer user token + active profile role check.
 *
 * Actions:
 *   - create_request  (admin, manager)  -> pending topup_requests row (GST 18%)
 *   - approve_request (admin)           -> records wallet top-up once
 *   - reject_request  (admin)           -> marks request rejected
 *   - reset_credits   (admin)           -> adjustment entry bringing balance to 0
 *   - set_credits     (admin)           -> adjustment entry bringing balance to an exact amount
 *   - clear_history   (admin)           -> hides top-up history without changing balance
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, apikey, content-type',
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...CORS_HEADERS },
  });
}

function misconfiguredResponse(): Response {
  return jsonResponse(500, { ok: false, error: 'server_misconfigured' });
}

function safeErrorCode(error: unknown): string {
  let message = '';
  try {
    if (typeof error === 'string') message = error;
    else if (
      error &&
      typeof error === 'object' &&
      typeof (error as { message?: unknown }).message === 'string'
    ) {
      message = (error as { message: string }).message;
    }
  } catch {
    message = '';
  }
  for (const code of [
    'invalid_amount',
    'invalid_reference',
    'invalid_payload',
    'invalid_request',
    'invalid_action',
    'request_not_found',
    'request_already_reviewed',
    'forbidden_actor',
  ]) {
    if (message.includes(code)) return code === 'forbidden_actor' ? 'forbidden' : code;
  }
  return 'request_failed';
}

if (
  typeof supabaseUrl !== 'string' ||
  supabaseUrl.trim().length === 0 ||
  typeof serviceRoleKey !== 'string' ||
  serviceRoleKey.trim().length === 0
) {
  Deno.serve(() => misconfiguredResponse());
} else {
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  Deno.serve(async (req: Request) => {
    try {
      if (req.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (req.method !== 'POST') {
        return jsonResponse(405, { ok: false, error: 'method_not_allowed' });
      }

      const authHeader = req.headers.get('authorization') || '';
      if (!authHeader.startsWith('Bearer ')) {
        return jsonResponse(401, { ok: false, error: 'unauthorized' });
      }
      const token = authHeader.slice('Bearer '.length).trim();
      if (!token || /\s/.test(token)) {
        return jsonResponse(401, { ok: false, error: 'unauthorized' });
      }

      let userId = '';
      try {
        const userRes = await client.auth.getUser(token);
        const user = userRes && userRes.data ? userRes.data.user : null;
        if (user && typeof user.id === 'string') userId = user.id;
      } catch {
        userId = '';
      }
      if (!userId) return jsonResponse(401, { ok: false, error: 'unauthorized' });

      let profile: { id: string; role: string; active: boolean } | null = null;
      try {
        const profileRes = await client
          .from('profiles')
          .select('id, role, active')
          .eq('id', userId)
          .maybeSingle();
        const row = profileRes && !profileRes.error ? profileRes.data : null;
        if (row && typeof row.id === 'string' && typeof row.role === 'string') {
          profile = { id: row.id, role: row.role, active: row.active === true };
        }
      } catch {
        profile = null;
      }
      if (!profile || !profile.active || !['admin', 'manager'].includes(profile.role)) {
        return jsonResponse(403, { ok: false, error: 'forbidden' });
      }

      let body: Record<string, unknown>;
      try {
        const raw = await req.text();
        if (raw.length > 65536) return jsonResponse(413, { ok: false, error: 'payload_too_large' });
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return jsonResponse(400, { ok: false, error: 'invalid_json' });
        }
        body = parsed as Record<string, unknown>;
      } catch {
        return jsonResponse(400, { ok: false, error: 'invalid_json' });
      }

      const action = typeof body.action === 'string' ? body.action.trim() : '';

      if (action === 'create_request') {
        const rpc = await client.rpc('wallet_topup_request_create', {
          p_actor: profile.id,
          p_payload: {
            amount: body.amount,
            reference: body.reference,
            note: body.note ?? null,
          },
        });
        if (rpc.error) {
          const code = safeErrorCode(rpc.error);
          return jsonResponse(code === 'forbidden' ? 403 : 400, { ok: false, error: code });
        }
        const data = rpc.data;
        if (!data || typeof data !== 'object' || (data as { ok?: unknown }).ok !== true) {
          return jsonResponse(400, { ok: false, error: safeErrorCode(data) });
        }
        return jsonResponse(200, data);
      }

      if (action === 'approve_request' || action === 'reject_request') {
        if (profile.role !== 'admin') {
          return jsonResponse(403, { ok: false, error: 'forbidden' });
        }
        const rpc = await client.rpc('wallet_topup_request_review', {
          p_actor: profile.id,
          p_request_id: Number(body.request_id),
          p_action: action === 'approve_request' ? 'approve' : 'reject',
        });
        if (rpc.error) {
          const code = safeErrorCode(rpc.error);
          return jsonResponse(code === 'forbidden' ? 403 : 400, { ok: false, error: code });
        }
        const data = rpc.data;
        if (!data || typeof data !== 'object' || (data as { ok?: unknown }).ok !== true) {
          return jsonResponse(400, { ok: false, error: safeErrorCode(data) });
        }
        return jsonResponse(200, data);
      }

      if (action === 'reset_credits') {
        if (profile.role !== 'admin') {
          return jsonResponse(403, { ok: false, error: 'forbidden' });
        }
        const rpc = await client.rpc('wallet_reset', {
          p_actor: profile.id,
          p_payload: {
            reference: body.reference ?? 'Admin reset',
            note: body.note ?? null,
            idempotency_key: body.idempotency_key,
          },
        });
        if (rpc.error) {
          const code = safeErrorCode(rpc.error);
          return jsonResponse(code === 'forbidden' ? 403 : 400, { ok: false, error: code });
        }
        const data = rpc.data;
        if (!data || typeof data !== 'object' || (data as { ok?: unknown }).ok !== true) {
          return jsonResponse(400, { ok: false, error: safeErrorCode(data) });
        }
        return jsonResponse(200, data);
      }

      if (action === 'set_credits') {
        if (profile.role !== 'admin') {
          return jsonResponse(403, { ok: false, error: 'forbidden' });
        }
        const rpc = await client.rpc('wallet_set_balance', {
          p_actor: profile.id,
          p_payload: {
            balance: body.balance,
            reference: body.reference ?? 'Admin set credits',
            note: body.note ?? null,
            idempotency_key: body.idempotency_key,
          },
        });
        if (rpc.error) {
          const code = safeErrorCode(rpc.error);
          return jsonResponse(code === 'forbidden' ? 403 : 400, { ok: false, error: code });
        }
        const data = rpc.data;
        if (!data || typeof data !== 'object' || (data as { ok?: unknown }).ok !== true) {
          return jsonResponse(400, { ok: false, error: safeErrorCode(data) });
        }
        return jsonResponse(200, data);
      }

      if (action === 'clear_history') {
        if (profile.role !== 'admin') {
          return jsonResponse(403, { ok: false, error: 'forbidden' });
        }
        const rpc = await client.rpc('wallet_clear_topup_history', {
          p_actor: profile.id,
        });
        if (rpc.error) {
          const code = safeErrorCode(rpc.error);
          return jsonResponse(code === 'forbidden' ? 403 : 400, { ok: false, error: code });
        }
        const data = rpc.data;
        if (!data || typeof data !== 'object' || (data as { ok?: unknown }).ok !== true) {
          return jsonResponse(400, { ok: false, error: safeErrorCode(data) });
        }
        return jsonResponse(200, data);
      }

      return jsonResponse(400, { ok: false, error: 'invalid_action' });
    } catch {
      return jsonResponse(500, { ok: false, error: 'internal_error' });
    }
  });
}
