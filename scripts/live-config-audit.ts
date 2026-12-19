/**
 * Operator CLI for the LIVE-03 agent live-config audit (Phase 4, Plan 04-03).
 *
 * The operator supplies a non-secret exported hosted agent configuration
 * snapshot (for example produced from the Sarvam MCP/console session) or one
 * of the labelled local expected-contract snapshots, plus a profile. The CLI
 * reads the file only in the guarded main, runs the pure audit module and
 * prints one safe JSON verdict line: profile, ok, violations and summary.
 *
 * Safety (T-4-14):
 *   - prints only the audit verdict; never the config content, URLs, secrets
 *     or PII;
 *   - missing or invalid files/arguments exit 1 with a message naming only
 *     the flag or path;
 *   - reads no environment variables, makes no network call and needs no npm
 *     dependencies.
 *
 * Run with: node scripts/live-config-audit.ts --config=<path> --profile=launch_hook_off|hook_probe
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditAgentLiveConfig } from '../supabase/functions/_shared/agent-config-audit.ts';

export interface AuditCliArgs {
  config: string;
  profile: 'launch_hook_off' | 'hook_probe';
}

const VALUE_FLAGS = new Set(['config', 'profile']);

/**
 * Parse long CLI flags. Missing values, invalid profiles and unknown flags
 * throw errors naming only the flag, never any value or file content.
 */
export function parseAuditArgs(argv: string[]): AuditCliArgs {
  let config: string | undefined;
  let profile: string | undefined;
  const list = Array.isArray(argv) ? argv : [];
  for (const arg of list) {
    if (typeof arg !== 'string' || !arg.startsWith('--')) {
      throw new Error('Unknown flag: expected --flag=value');
    }
    const eq = arg.indexOf('=');
    const name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    const value = eq === -1 ? undefined : arg.slice(eq + 1);
    if (!VALUE_FLAGS.has(name)) {
      throw new Error(`Unknown flag: --${name}`);
    }
    if (value === undefined || value.trim() === '') {
      throw new Error(`Missing required value for --${name}`);
    }
    const trimmed = value.trim();
    if (name === 'config') config = trimmed;
    else profile = trimmed;
  }
  if (config === undefined) throw new Error('Missing required flag: --config');
  if (profile === undefined) throw new Error('Missing required flag: --profile');
  if (profile !== 'launch_hook_off' && profile !== 'hook_probe') {
    throw new Error('Invalid value for --profile');
  }
  return { config, profile };
}

async function main(argv: string[]): Promise<number> {
  let args: AuditCliArgs;
  try {
    args = parseAuditArgs(argv);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'invalid_arguments';
    process.stderr.write(`Error: ${message}\n`);
    return 1;
  }

  let text: string;
  try {
    text = readFileSync(args.config, 'utf8');
  } catch {
    process.stderr.write(`Error: could not read config file: ${args.config}\n`);
    return 1;
  }

  let snapshot: unknown;
  try {
    snapshot = JSON.parse(text);
  } catch {
    process.stderr.write(`Error: config file is not valid JSON: ${args.config}\n`);
    return 1;
  }

  const result = auditAgentLiveConfig(snapshot, args.profile);
  console.log(
    JSON.stringify({
      profile: args.profile,
      ok: result.ok,
      violations: result.violations,
      summary: result.summary,
    }),
  );
  return result.ok ? 0 : 1;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const modulePath = fileURLToPath(import.meta.url);
if (invokedPath && invokedPath === path.resolve(modulePath)) {
  main(process.argv.slice(2))
    .then((code) => {
      if (code !== 0) process.exitCode = code;
    })
    .catch(() => {
      process.stderr.write('Error: unexpected failure\n');
      process.exitCode = 1;
    });
}
