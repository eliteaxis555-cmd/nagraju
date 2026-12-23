/**
 * auth-otp Edge Function
 *
 * Route: POST /functions/v1/auth-otp  (deploy with JWT verification disabled)
 *
 * Self-service authentication flows for the dashboard:
 *   1. Sign up:
 *      - { action: 'request', email, password }
 *        rejects an existing account, creates a 6-digit code (10 minute expiry,
 *        60 second resend gap), stores only a SHA-256 hash in
 *        public.signup_email_otps and emails the code through Gmail SMTP
 *        (port 465) using the workspace Gmail account and Google App Password.
 *      - { action: 'verify', email, password, code }
 *        checks expiry, hash and attempt count, then creates the Supabase Auth
 *        user and an active 'manager' profile. The browser signs in with
 *        email + password afterwards.
 *   2. Forgot password:
 *      - { action: 'request_reset', email }
 *        if an account exists, sends a 6-digit reset code to that email. The
 *        response is the same whether or not the account exists.
 *      - { action: 'verify_reset', email, code, password }
 *        checks the code, then updates the account password with the Auth
 *        admin API. The browser returns to sign in with the new password.
 *
 * Secrets used (values are never logged or returned):
 *   - SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (platform-provided)
 *   - GMAIL_USER, GMAIL_APP_PASSWORD, optional GMAIL_FROM_NAME
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createGmailSmtpSender } from '../_shared/gmail-smtp.ts';

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_GAP_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const MAX_BODY_BYTES = 16384;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_PATTERN = /^\d{6}$/;

const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      ...CORS_HEADERS,
    },
  });
}

function preflightResponse(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

function normaliseEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function isValidEmail(email: string): boolean {
  return email.length > 0 && email.length <= 254 && EMAIL_PATTERN.test(email);
}

function isValidPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 8 && value.length <= 72;
}

async function readJsonBody(req: Request): Promise<Record<string, unknown> | null> {
  let raw = '';
  try {
    raw = await req.text();
  } catch {
    return null;
  }
  if (raw.length === 0 || raw.length > MAX_BODY_BYTES) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  return parsed as Record<string, unknown>;
}

function generateOtp(): string {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return String(values[0] % 1000000).padStart(6, '0');
}

async function hashOtp(email: string, code: string): Promise<string> {
  const bytes = new TextEncoder().encode(email + ':' + code);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function buildSignupEmail(code: string): { subject: string; text: string } {
  return {
    subject: 'Your Nataraj Electricals verification code',
    text: [
      'Hello,',
      '',
      'Your verification code for Nataraj Electricals is: ' + code,
      '',
      'This code is valid for 10 minutes. Do not share it with anyone.',
      'If you did not request this code, you can ignore this email.',
      '',
      'Nataraj Electricals',
    ].join('\n'),
  };
}

function buildResetEmail(code: string): { subject: string; text: string } {
  return {
    subject: 'Reset your Nataraj Electricals password',
    text: [
      'Hello,',
      '',
      'Your password reset code for Nataraj Electricals is: ' + code,
      '',
      'This code is valid for 10 minutes. Do not share it with anyone.',
      'If you did not request a password reset, you can ignore this email.',
      '',
      'Nataraj Electricals',
    ].join('\n'),
  };
}

function errorCode(error: unknown): string {
  if (error && typeof error === 'object') {
    const record = error as { code?: unknown; message?: unknown };
    if (typeof record.code === 'string') return record.code;
    if (typeof record.message === 'string') return record.message;
  }
  return '';
}

type AdminClient = ReturnType<typeof createClient>;
type Mailer = ReturnType<typeof createGmailSmtpSender>;

interface AuthUserLookup {
  found: boolean;
  userId: string | null;
  failed: boolean;
}

async function findAuthUserByEmail(client: AdminClient, email: string): Promise<AuthUserLookup> {
  const perPage = 1000;
  try {
    for (let page = 1; page <= 20; page += 1) {
      const { data, error } = await client.auth.admin.listUsers({ page, perPage });
      if (error) return { found: false, userId: null, failed: true };
      const users = data?.users ?? [];
      for (const user of users) {
        if (typeof user.email === 'string' && user.email.toLowerCase() === email) {
          return { found: true, userId: user.id, failed: false };
        }
      }
      if (users.length < perPage) return { found: false, userId: null, failed: false };
    }
    return { found: false, userId: null, failed: true };
  } catch {
    return { found: false, userId: null, failed: true };
  }
}

async function recentlyIssuedOtp(client: AdminClient, email: string, now: number): Promise<{ limited: boolean; failed: boolean }> {
  try {
    const { data: previous, error } = await client
      .from('signup_email_otps')
      .select('created_at')
      .eq('email', email)
      .maybeSingle();
    if (error) return { limited: false, failed: true };
    const previousCreatedMs =
      previous && typeof previous.created_at === 'string'
        ? Date.parse(previous.created_at)
        : Number.NaN;
    return {
      limited: Number.isFinite(previousCreatedMs) && now - previousCreatedMs < OTP_RESEND_GAP_MS,
      failed: false,
    };
  } catch {
    return { limited: false, failed: true };
  }
}

async function issueOtp(
  client: AdminClient,
  mailer: Mailer,
  email: string,
  buildEmail: (code: string) => { subject: string; text: string },
): Promise<Response> {
  if (!mailer.available) {
    return jsonResponse({ ok: false, error: 'email_not_configured' }, 500);
  }
  try {
    const now = Date.now();
    const recent = await recentlyIssuedOtp(client, email, now);
    if (recent.failed) return jsonResponse({ ok: false, error: 'signup_failed' }, 500);
    if (recent.limited) return jsonResponse({ ok: false, error: 'rate_limited' }, 429);

    const code = generateOtp();
    const mail = buildEmail(code);
    const codeHash = await hashOtp(email, code);
    const { error: upsertError } = await client.from('signup_email_otps').upsert(
      {
        email,
        code_hash: codeHash,
        attempts: 0,
        expires_at: new Date(now + OTP_TTL_MS).toISOString(),
        created_at: new Date(now).toISOString(),
      },
      { onConflict: 'email' },
    );
    if (upsertError) return jsonResponse({ ok: false, error: 'signup_failed' }, 500);

    const sent = await mailer.send({ to: email, subject: mail.subject, text: mail.text });
    if (!sent.ok) {
      try {
        await client.from('signup_email_otps').delete().eq('email', email);
      } catch {
        // Best-effort cleanup; the code was never delivered.
      }
      return jsonResponse(
        { ok: false, error: sent.status === 'not_configured' ? 'email_not_configured' : 'email_failed' },
        sent.status === 'not_configured' ? 500 : 502,
      );
    }
    return jsonResponse({ ok: true, status: 'otp_sent' }, 200);
  } catch {
    return jsonResponse({ ok: false, error: 'signup_failed' }, 500);
  }
}

type OtpConsumeFailure = 'otp_expired' | 'too_many_attempts' | 'invalid_otp' | 'server_error';

async function consumeOtp(
  client: AdminClient,
  email: string,
  code: string,
): Promise<{ ok: true } | { ok: false; error: OtpConsumeFailure }> {
  try {
    const { data: row, error: rowError } = await client
      .from('signup_email_otps')
      .select('email, code_hash, attempts, expires_at')
      .eq('email', email)
      .maybeSingle();
    if (rowError) return { ok: false, error: 'server_error' };
    if (!row) return { ok: false, error: 'otp_expired' };

    const expiresMs = Date.parse(String(row.expires_at ?? ''));
    if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
      await client.from('signup_email_otps').delete().eq('email', email);
      return { ok: false, error: 'otp_expired' };
    }

    const attempts = Number(row.attempts) || 0;
    if (attempts >= OTP_MAX_ATTEMPTS) {
      await client.from('signup_email_otps').delete().eq('email', email);
      return { ok: false, error: 'too_many_attempts' };
    }

    const expectedHash = await hashOtp(email, code);
    if (expectedHash !== row.code_hash) {
      const nextAttempts = attempts + 1;
      if (nextAttempts >= OTP_MAX_ATTEMPTS) {
        await client.from('signup_email_otps').delete().eq('email', email);
        return { ok: false, error: 'too_many_attempts' };
      }
      const { error: attemptError } = await client
        .from('signup_email_otps')
        .update({ attempts: nextAttempts })
        .eq('email', email);
      if (attemptError) return { ok: false, error: 'server_error' };
      return { ok: false, error: 'invalid_otp' };
    }

    const { data: consumed, error: consumeError } = await client
      .from('signup_email_otps')
      .delete()
      .eq('email', email)
      .eq('code_hash', row.code_hash)
      .select('email');
    if (consumeError) return { ok: false, error: 'server_error' };
    if (!Array.isArray(consumed) || consumed.length === 0) {
      return { ok: false, error: 'otp_expired' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'server_error' };
  }
}

function otpFailureResponse(error: OtpConsumeFailure): Response {
  if (error === 'server_error') return jsonResponse({ ok: false, error: 'signup_failed' }, 500);
  if (error === 'too_many_attempts') {
    return jsonResponse({ ok: false, error: 'too_many_attempts' }, 429);
  }
  return jsonResponse({ ok: false, error }, 400);
}

async function handleSignupRequest(
  body: Record<string, unknown>,
  client: AdminClient,
  mailer: Mailer,
): Promise<Response> {
  const email = normaliseEmail(body.email);
  const password = body.password;
  if (!isValidEmail(email) || !isValidPassword(password)) {
    return jsonResponse({ ok: false, error: 'invalid_request' }, 400);
  }

  const existing = await findAuthUserByEmail(client, email);
  if (existing.failed) return jsonResponse({ ok: false, error: 'signup_failed' }, 502);
  if (existing.found) return jsonResponse({ ok: false, error: 'email_exists' }, 409);

  return issueOtp(client, mailer, email, buildSignupEmail);
}

async function handleSignupVerify(
  body: Record<string, unknown>,
  client: AdminClient,
): Promise<Response> {
  const email = normaliseEmail(body.email);
  const password = body.password;
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!isValidEmail(email) || !isValidPassword(password) || !CODE_PATTERN.test(code)) {
    return jsonResponse({ ok: false, error: 'invalid_request' }, 400);
  }

  const existing = await findAuthUserByEmail(client, email);
  if (existing.failed) return jsonResponse({ ok: false, error: 'signup_failed' }, 502);
  if (existing.found) {
    try {
      await client.from('signup_email_otps').delete().eq('email', email);
    } catch {
      // Best-effort cleanup only.
    }
    return jsonResponse({ ok: false, error: 'email_exists' }, 409);
  }

  const consumed = await consumeOtp(client, email, code);
  if (!consumed.ok) return otpFailureResponse(consumed.error);

  try {
    const created = await client.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    const userId = created.data?.user?.id;
    if (created.error || typeof userId !== 'string' || userId.length === 0) {
      const detail = errorCode(created.error).toLowerCase();
      if (
        detail.includes('already') ||
        detail.includes('registered') ||
        detail.includes('exists')
      ) {
        return jsonResponse({ ok: false, error: 'email_exists' }, 409);
      }
      return jsonResponse({ ok: false, error: 'signup_failed' }, 502);
    }

    const { error: profileError } = await client.from('profiles').insert({
      id: userId,
      role: 'manager',
      active: true,
    });
    if (profileError) {
      try {
        await client.auth.admin.deleteUser(userId);
      } catch {
        // Best-effort rollback; the signup still reports failure honestly.
      }
      return jsonResponse({ ok: false, error: 'signup_failed' }, 500);
    }

    return jsonResponse({ ok: true, status: 'account_created' }, 200);
  } catch {
    return jsonResponse({ ok: false, error: 'signup_failed' }, 500);
  }
}

async function handleResetRequest(
  body: Record<string, unknown>,
  client: AdminClient,
  mailer: Mailer,
): Promise<Response> {
  const email = normaliseEmail(body.email);
  if (!isValidEmail(email)) {
    return jsonResponse({ ok: false, error: 'invalid_request' }, 400);
  }

  const existing = await findAuthUserByEmail(client, email);
  if (existing.failed) return jsonResponse({ ok: false, error: 'signup_failed' }, 502);
  if (!existing.found) {
    // Do not reveal whether an email has an account.
    return jsonResponse({ ok: true, status: 'otp_sent' }, 200);
  }

  return issueOtp(client, mailer, email, buildResetEmail);
}

async function handleResetVerify(
  body: Record<string, unknown>,
  client: AdminClient,
): Promise<Response> {
  const email = normaliseEmail(body.email);
  const password = body.password;
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!isValidEmail(email) || !isValidPassword(password) || !CODE_PATTERN.test(code)) {
    return jsonResponse({ ok: false, error: 'invalid_request' }, 400);
  }

  const existing = await findAuthUserByEmail(client, email);
  if (existing.failed) return jsonResponse({ ok: false, error: 'signup_failed' }, 502);
  if (!existing.found || !existing.userId) {
    return jsonResponse({ ok: false, error: 'otp_expired' }, 400);
  }

  const consumed = await consumeOtp(client, email, code);
  if (!consumed.ok) return otpFailureResponse(consumed.error);

  try {
    const { error } = await client.auth.admin.updateUserById(existing.userId, { password });
    if (error) return jsonResponse({ ok: false, error: 'reset_failed' }, 500);
    return jsonResponse({ ok: true, status: 'password_reset' }, 200);
  } catch {
    return jsonResponse({ ok: false, error: 'reset_failed' }, 500);
  }
}

const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const gmailUser = Deno.env.get('GMAIL_USER') ?? '';
const gmailAppPassword = Deno.env.get('GMAIL_APP_PASSWORD') ?? '';
const gmailFromName = Deno.env.get('GMAIL_FROM_NAME') ?? 'Nataraj Electricals';

const configured = supabaseUrl.trim().length > 0 && serviceRoleKey.trim().length > 0;

if (!configured) {
  Deno.serve((req) => {
    if (req.method === 'OPTIONS') return preflightResponse();
    return jsonResponse({ ok: false, error: 'server_misconfigured' }, 500);
  });
} else {
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const mailer = createGmailSmtpSender({
    user: gmailUser,
    appPassword: gmailAppPassword,
    fromName: gmailFromName,
  });

  Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return preflightResponse();
    if (req.method !== 'POST') {
      return new Response(JSON.stringify({ ok: false, error: 'method_not_allowed' }), {
        status: 405,
        headers: {
          'content-type': 'application/json',
          allow: 'POST, OPTIONS',
          ...CORS_HEADERS,
        },
      });
    }

    const body = await readJsonBody(req);
    if (!body) return jsonResponse({ ok: false, error: 'invalid_request' }, 400);

    const action = typeof body.action === 'string' ? body.action : '';
    if (action === 'request') return handleSignupRequest(body, client, mailer);
    if (action === 'verify') return handleSignupVerify(body, client);
    if (action === 'request_reset') return handleResetRequest(body, client, mailer);
    if (action === 'verify_reset') return handleResetVerify(body, client);
    return jsonResponse({ ok: false, error: 'invalid_request' }, 400);
  });
}
