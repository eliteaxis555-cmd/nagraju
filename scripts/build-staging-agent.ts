/**
 * Staging agent knowledge generator (Phase 2, Plan 02-01).
 *
 * Reads a staging data snapshot (JSON exported from the Supabase SQL Editor
 * query in supabase/staging/export-staging-data.sql, or the seed-parity
 * example snapshot) and writes three deterministic artifacts under
 * supabase/agent/staging/generated/:
 *
 *   - knowledge-block-v1.md   the confirmed-only text pasted into the agent
 *   - knowledge-preview.md    every included and excluded row with its reason
 *   - knowledge-manifest.json catalog_version, counts, warnings, file names
 *
 * The pure helper composeKnowledgeOutputs() returns the three file contents so
 * tests can assert byte-for-byte regeneration parity. The CLI has a guarded
 * main so importing this module in tests never runs the generator.
 *
 * Run:
 *   node scripts/build-staging-agent.ts
 *   node scripts/build-staging-agent.ts --data supabase/staging/staging-data.json
 *   node scripts/build-staging-agent.ts --data <path> --out-dir <path>
 *
 * No environment variables are read, no network is called and no npm
 * dependencies are used.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildKnowledgeBlock } from '../supabase/functions/_shared/knowledge-block.ts';
import type {
  KnowledgeBlockResult,
  KnowledgeDataset,
} from '../supabase/functions/_shared/knowledge-block.ts';

export const DEFAULT_DATA_PATH = 'supabase/staging/staging-data.example.json';
export const DEFAULT_OUT_DIR = 'supabase/agent/staging/generated';
export const BLOCK_FILE = 'knowledge-block-v1.md';
export const PREVIEW_FILE = 'knowledge-preview.md';
export const MANIFEST_FILE = 'knowledge-manifest.json';

export interface KnowledgeOutputs {
  block: string;
  preview: string;
  manifest: string;
  result: KnowledgeBlockResult;
}

export interface CliArgs {
  data: string;
  outDir: string;
}

function normalizeSourcePath(sourcePath: string): string {
  return String(sourcePath).replace(/\\/g, '/');
}

/**
 * Pure helper: build the three generated file contents for a dataset. Pass the
 * snapshot path as sourcePath so the manifest records exactly where the data
 * came from (the parity test regenerates from the manifest's knowledge_source).
 */
export function composeKnowledgeOutputs(
  dataset: KnowledgeDataset,
  sourcePath: string = DEFAULT_DATA_PATH,
): KnowledgeOutputs {
  const result = buildKnowledgeBlock(dataset);
  const includedBranches = result.included.filter((entry) => entry.type === 'branch').length;
  const includedCatalog = result.included.filter((entry) => entry.type === 'catalog').length;
  const excludedBranches = result.excluded.filter((entry) => entry.type === 'branch').length;
  const excludedCatalog = result.excluded.filter((entry) => entry.type === 'catalog').length;
  const manifestObject = {
    knowledge_source: normalizeSourcePath(sourcePath),
    catalog_version: result.catalog_version,
    confirmed_only: result.confirmed_only,
    generated_files: [BLOCK_FILE, PREVIEW_FILE, MANIFEST_FILE],
    counts: {
      included_total: result.included.length,
      included_branches: includedBranches,
      included_catalog: includedCatalog,
      excluded_total: result.excluded.length,
      excluded_branches: excludedBranches,
      excluded_catalog: excludedCatalog,
      warnings: result.warnings.length,
    },
    included: result.included,
    excluded: result.excluded,
    warnings: result.warnings,
  };
  return {
    block: result.text,
    preview: result.preview,
    manifest: `${JSON.stringify(manifestObject, null, 2)}\n`,
    result,
  };
}

export function parseCliArgs(argv: string[]): CliArgs {
  let data = DEFAULT_DATA_PATH;
  let outDir = DEFAULT_OUT_DIR;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--data') {
      const value = argv[i + 1];
      if (!value) throw new Error('Missing value for --data');
      data = value;
      i += 1;
    } else if (arg.startsWith('--data=')) {
      data = arg.slice('--data='.length);
      if (!data) throw new Error('Missing value for --data');
    } else if (arg === '--out-dir') {
      const value = argv[i + 1];
      if (!value) throw new Error('Missing value for --out-dir');
      outDir = value;
      i += 1;
    } else if (arg.startsWith('--out-dir=')) {
      outDir = arg.slice('--out-dir='.length);
      if (!outDir) throw new Error('Missing value for --out-dir');
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { data, outDir };
}

function main(argv: string[]): number {
  let args: CliArgs;
  try {
    args = parseCliArgs(argv);
  } catch (error) {
    process.stderr.write(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }

  const dataPath = path.resolve(args.data);
  let raw: string;
  try {
    raw = readFileSync(dataPath, 'utf8');
  } catch {
    process.stderr.write(`Error: snapshot file not found or unreadable: ${args.data}\n`);
    return 1;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    process.stderr.write(`Error: invalid JSON in snapshot file: ${args.data}\n`);
    return 1;
  }

  const dataset = parsed as Partial<KnowledgeDataset> | null;
  if (
    !dataset ||
    typeof dataset !== 'object' ||
    !Array.isArray(dataset.branches) ||
    !Array.isArray(dataset.catalog_items)
  ) {
    process.stderr.write(
      'Error: snapshot must be a JSON object with "branches" and "catalog_items" arrays\n',
    );
    return 1;
  }

  const outputs = composeKnowledgeOutputs(dataset as KnowledgeDataset, args.data);
  const outDir = path.resolve(args.outDir);
  try {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(path.join(outDir, BLOCK_FILE), outputs.block, 'utf8');
    writeFileSync(path.join(outDir, PREVIEW_FILE), outputs.preview, 'utf8');
    writeFileSync(path.join(outDir, MANIFEST_FILE), outputs.manifest, 'utf8');
  } catch (error) {
    process.stderr.write(
      `Error: could not write generated files to ${args.outDir}: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 1;
  }

  const { result } = outputs;
  const includedBranches = result.included.filter((entry) => entry.type === 'branch').length;
  const includedCatalog = result.included.filter((entry) => entry.type === 'catalog').length;
  const warnings = result.warnings.length > 0 ? result.warnings.join(', ') : 'none';
  process.stdout.write(
    `Generated knowledge block from ${normalizeSourcePath(args.data)}: ${includedBranches} branch row(s) included, ${includedCatalog} catalog row(s) included, ${result.excluded.length} entry(ies) excluded. Warnings: ${warnings}\n`,
  );
  return 0;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const modulePath = fileURLToPath(import.meta.url);
if (invokedPath && invokedPath === path.resolve(modulePath)) {
  const exitCode = main(process.argv.slice(2));
  if (exitCode !== 0) process.exitCode = exitCode;
}
