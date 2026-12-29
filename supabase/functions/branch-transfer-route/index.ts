/**
 * branch-transfer-route Edge Function.
 *
 * Route: POST /functions/v1/branch-transfer-route
 *
 * Called by the Sarvam voice agent tool `route_branch_transfer` before
 * `call_transfer`. Resolves the destination E.164 number for the requested
 * destination and returns it as `transfer_number`; the agent saves it into the
 * `branch_transfer_number` agent variable used by the dynamic
 * call_transfer_config destination.
 *
 *   - lighting / sanitary_plumbing / jaguar -> public.branches.phone_e164
 *   - manager -> fixed manager transfer number +919246310011 (never spoken)
 *
 * Auth: x-tool-secret header equals the project TOOL_SECRET.
 * Deploy with Supabase JWT verification disabled (--no-verify-jwt).
 *
 * Body: { "branch": "lighting" | "sanitary_plumbing" | "jaguar" | "manager" }
 * 200:  { ok: true, transfer_number: "+91...", reply: "..." }
 * 200:  { ok: false, reply: "..." }  (unknown destination or lookup failure)
 * 401:  wrong/missing secret
 */

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  let diff = ab.length ^ bb.length;
  const n = Math.max(ab.length, bb.length);
  for (let i = 0; i < n; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

const ALLOWED_DESTINATIONS = new Set(['lighting', 'sanitary_plumbing', 'jaguar', 'manager']);
const MANAGER_TRANSFER_NUMBER = '+919246310011';
const FALLBACK_REPLY =
  'The transfer line is not available right now. Give the caller that branch phone number digit by digit and take a callback ticket.';
const MANAGER_FALLBACK_REPLY =
  'The transfer line is not available right now. Apologize to the caller, do not mention any phone number, take the caller name and create a callback ticket.';

async function holdForSentence(): Promise<void> {
  // The voice platform speaks the agent's transfer sentence while this tool
  // call runs in parallel, and the next LLM turn calls call_transfer. Hold the
  // reply briefly so the caller hears the complete sentence before the transfer.
  await new Promise((resolve) => setTimeout(resolve, 4200));
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') {
    return json(405, { ok: false, error: 'method_not_allowed' });
  }
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const toolSecret = Deno.env.get('TOOL_SECRET');
  if (
    typeof supabaseUrl !== 'string' || supabaseUrl.trim().length === 0 ||
    typeof serviceKey !== 'string' || serviceKey.trim().length === 0 ||
    typeof toolSecret !== 'string' || toolSecret.trim().length === 0
  ) {
    return json(500, { ok: false, error: 'server_misconfigured' });
  }
  const provided = req.headers.get('x-tool-secret');
  if (!provided || !constantTimeEqual(provided, toolSecret)) {
    return json(401, { ok: false, error: 'unauthorized' });
  }
  let body: Record<string, unknown> = {};
  try {
    const parsed = await req.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    body = {};
  }
  const branch = typeof body.branch === 'string' ? body.branch.trim().toLowerCase() : '';
  if (!ALLOWED_DESTINATIONS.has(branch)) {
    return json(200, { ok: false, reply: FALLBACK_REPLY });
  }

  if (branch === 'manager') {
    await holdForSentence();
    return json(200, {
      ok: true,
      transfer_number: MANAGER_TRANSFER_NUMBER,
      reply: 'The manager transfer line is ready. Immediately call tool:call_transfer now. Do not speak any phone number and do not say anything else before calling it.',
    });
  }

  try {
    const base = supabaseUrl.replace(/\/$/, '');
    const q = '/rest/v1/branches?code=eq.' + encodeURIComponent(branch) + '&active=eq.true&select=code,phone_e164';
    const res = await fetch(base + q, {
      headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey },
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) throw new Error('lookup_failed');
    const rows = await res.json();
    const phone = Array.isArray(rows) && rows[0] && typeof rows[0].phone_e164 === 'string'
      ? rows[0].phone_e164.trim()
      : '';
    if (!/^\+91[6-9]\d{9}$/.test(phone)) throw new Error('no_phone');
    await holdForSentence();
    return json(200, {
      ok: true,
      transfer_number: phone,
      reply: 'The branch transfer line is ready. Immediately call tool:call_transfer now. Do not speak the phone number and do not say anything else before calling it.',
    });
  } catch {
    return json(200, { ok: false, reply: FALLBACK_REPLY });
  }
});
