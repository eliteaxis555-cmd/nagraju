/**
 * Minimal Gmail SMTP-over-TLS sender for Edge Functions.
 *
 * Supabase Edge Functions block outbound ports 25 and 587, so this connects to
 * smtp.gmail.com on port 465 (implicit TLS) and authenticates with a Google App
 * Password. No third-party email API is used.
 *
 * Secrets, the app password, the recipient and the email body are never logged
 * or returned in errors. Results are honest: not_configured means no network
 * call was made; sent means Gmail accepted the message; failed covers connection,
 * authentication, protocol and timeout errors.
 */

export const GMAIL_SMTP_HOST = 'smtp.gmail.com';
export const GMAIL_SMTP_PORT = 465;
export const GMAIL_SMTP_TIMEOUT_MS = 15000;

export interface GmailSmtpConnection {
  read(buffer: Uint8Array): Promise<number | null>;
  write(data: Uint8Array): Promise<number>;
  close(): void;
}

export type GmailSmtpConnectTls = (options: {
  hostname: string;
  port: number;
}) => Promise<GmailSmtpConnection>;

export interface GmailSmtpInput {
  to?: unknown;
  subject?: unknown;
  text?: unknown;
}

export type GmailSmtpSendResult =
  | { ok: true; status: 'sent' }
  | { ok: true; status: 'not_configured' }
  | { ok: false; status: 'failed' };

export interface GmailSmtpSender {
  available: boolean;
  send(input: GmailSmtpInput): Promise<GmailSmtpSendResult>;
}

interface SmtpReply {
  code: number;
  text: string;
}

function trimString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function hasHeaderBreaks(value: string): boolean {
  return /[\r\n]/.test(value);
}

function normaliseHeader(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function encodeBase64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('smtp_timeout')), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function defaultConnectTls(options: { hostname: string; port: number }): Promise<GmailSmtpConnection> {
  const runtime = (globalThis as { Deno?: { connectTls?: GmailSmtpConnectTls } }).Deno;
  if (!runtime || typeof runtime.connectTls !== 'function') {
    return Promise.reject(new Error('tls_unavailable'));
  }
  return runtime.connectTls(options);
}

function createReplyReader(connection: GmailSmtpConnection, timeoutMs: number) {
  const decoder = new TextDecoder();
  let buffer = '';

  async function readLine(): Promise<string> {
    while (true) {
      const newlineIndex = buffer.indexOf('\n');
      if (newlineIndex !== -1) {
        const line = buffer.slice(0, newlineIndex + 1);
        buffer = buffer.slice(newlineIndex + 1);
        return line.replace(/\r?\n$/, '');
      }
      const chunk = new Uint8Array(4096);
      const readCount = await withTimeout(connection.read(chunk), timeoutMs);
      if (readCount === null) {
        throw new Error('smtp_closed');
      }
      if (readCount > 0) {
        buffer += decoder.decode(chunk.subarray(0, readCount), { stream: true });
      } else {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }
  }

  async function readReply(): Promise<SmtpReply> {
    const lines: string[] = [];
    while (true) {
      const line = await readLine();
      lines.push(line);
      const match = /^(\d{3})([ -])/.exec(line);
      if (!match) {
        throw new Error('smtp_protocol');
      }
      if (match[2] === ' ') {
        return { code: Number(match[1]), text: lines.join('\n') };
      }
    }
  }

  return { readReply };
}

export function createGmailSmtpSender(deps: {
  user?: unknown;
  appPassword?: unknown;
  fromName?: unknown;
  connectTls?: GmailSmtpConnectTls;
  timeoutMs?: number;
}): GmailSmtpSender {
  const user = trimString(deps ? deps.user : '');
  // Google displays app passwords in groups of four separated by spaces.
  const appPassword = trimString(deps ? deps.appPassword : '').replace(/\s+/g, '');
  const rawFromName = trimString(deps ? deps.fromName : '');
  const fromName = normaliseHeader(rawFromName || 'Nataraj Electricals').replace(/[<>"]/g, '') || 'Nataraj Electricals';
  const connectTls =
    deps && typeof deps.connectTls === 'function' ? deps.connectTls : defaultConnectTls;
  const rawTimeout = deps ? deps.timeoutMs : undefined;
  const timeoutMs =
    typeof rawTimeout === 'number' && Number.isFinite(rawTimeout) && rawTimeout > 0
      ? rawTimeout
      : GMAIL_SMTP_TIMEOUT_MS;
  const available = user.length > 0 && appPassword.length > 0;

  const failed = (): GmailSmtpSendResult => ({ ok: false, status: 'failed' });

  return {
    available,
    async send(input: GmailSmtpInput): Promise<GmailSmtpSendResult> {
      if (!available) {
        return { ok: true, status: 'not_configured' };
      }
      if (!input || typeof input !== 'object') return failed();

      const to = trimString(input.to);
      const subject = typeof input.subject === 'string' ? input.subject : '';
      const text = typeof input.text === 'string' ? input.text : '';
      if (
        to.length === 0 ||
        !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(to) ||
        hasHeaderBreaks(to) ||
        subject.trim().length === 0 ||
        hasHeaderBreaks(subject) ||
        text.trim().length === 0
      ) {
        return failed();
      }

      const bodyText = text.replace(/\r?\n/g, '\r\n');
      const dotStuffedBody = bodyText
        .split('\r\n')
        .map((line) => (line.startsWith('.') ? '.' + line : line))
        .join('\r\n');
      const messageId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : Date.now().toString(36) + Math.random().toString(36).slice(2);
      const headers = [
        'From: ' + fromName + ' <' + user + '>',
        'To: <' + to + '>',
        'Subject: ' + normaliseHeader(subject),
        'Date: ' + new Date().toUTCString(),
        'Message-ID: <' + messageId + '@gmail.com>',
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: 8bit',
      ];
      const message = headers.join('\r\n') + '\r\n\r\n' + dotStuffedBody;
      const wireData = message.endsWith('\r\n') ? message + '.\r\n' : message + '\r\n.\r\n';

      let connection: GmailSmtpConnection | null = null;
      try {
        connection = await withTimeout(
          connectTls({ hostname: GMAIL_SMTP_HOST, port: GMAIL_SMTP_PORT }),
          timeoutMs,
        );
        const reader = createReplyReader(connection, timeoutMs);
        const encoder = new TextEncoder();

        const writeRaw = async (raw: string): Promise<void> => {
          const encoded = encoder.encode(raw);
          let offset = 0;
          while (offset < encoded.length) {
            const written = await withTimeout(
              connection!.write(encoded.subarray(offset)),
              timeoutMs,
            );
            if (!(written > 0)) throw new Error('smtp_write');
            offset += written;
          }
        };

        const command = async (line: string): Promise<SmtpReply> => {
          await writeRaw(line + '\r\n');
          return reader.readReply();
        };

        const greeting = await reader.readReply();
        if (greeting.code !== 220) return failed();

        const ehlo = await command('EHLO localhost');
        if (ehlo.code !== 250) return failed();

        const authStart = await command('AUTH LOGIN');
        if (authStart.code !== 334) return failed();
        const authUser = await command(encodeBase64(user));
        if (authUser.code !== 334) return failed();
        const authPassword = await command(encodeBase64(appPassword));
        if (authPassword.code !== 235) return failed();

        const mailFrom = await command('MAIL FROM:<' + user + '>');
        if (mailFrom.code !== 250) return failed();

        const recipient = await command('RCPT TO:<' + to + '>');
        if (recipient.code !== 250 && recipient.code !== 251) return failed();

        const dataStart = await command('DATA');
        if (dataStart.code !== 354) return failed();

        await writeRaw(wireData);
        const dataEnd = await reader.readReply();
        if (dataEnd.code !== 250) return failed();

        try {
          await command('QUIT');
        } catch {
          // The message was already accepted by Gmail; ignore QUIT failures.
        }

        return { ok: true, status: 'sent' };
      } catch {
        return failed();
      } finally {
        if (connection) {
          try {
            connection.close();
          } catch {
            // Best-effort close only.
          }
        }
      }
    },
  };
}
