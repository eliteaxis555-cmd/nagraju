/**
 * Phase 6 Sarvam deployment port helpers (KNOW-04, OPS-02, UI-10,
 * T-6-33..T-6-35).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports, no
 * environment reads, no direct fetch, no logging and no table access. Every
 * provider call goes through the shared `sarvamRequest` transport in
 * `./sarvam.ts` (15 second timeout, bounded retries on 429/5xx, X-API-Key
 * header, relative https://apps.sarvam.ai paths only). There is no
 * create-deployment call and no agent authoring API here: the single
 * deployment identity is configured in settings and only status read, version
 * update and pause/resume actions are exposed.
 *
 * Safety contract (T-6-34, T-6-35):
 *   - path/body/parse helpers mirror the verified Phase 2 staging-probe
 *     helpers (scripts/staging-probe.ts) and are parity-tested;
 *   - `updateVersion` uses the shared PATCH route with `idempotent: true` so
 *     the same update is safe to retry; status actions use the documented PUT
 *     `.../status` route; reads use GET on the deployment path;
 *   - the API key is supplied by the caller, sent only as the X-API-Key header
 *     by `sarvamRequest`, and is never logged, returned or placed in an error;
 *   - responses are reduced to the allowlisted DeploymentSummary shape
 *     (deployment_id/status/app_version/name) and every transport failure maps
 *     to the fixed `provider_error` code with no raw body, URL or key text;
 *   - invalid call inputs return `invalid_request` before any fetch.
 */

import { sarvamRequest } from './sarvam.ts';
import type { SarvamFetchLike } from './sarvam.ts';

export type DeploymentStatusAction = 'pause' | 'resume';

export interface DeploymentSummary {
  deployment_id: string | null;
  status: string | null;
  app_version: number | null;
  name: string | null;
}

export interface DeploymentTargetInput {
  org?: unknown;
  workspace?: unknown;
  deploymentId?: unknown;
}

export interface DeploymentTarget {
  org: string;
  workspace: string;
  deploymentId: string;
}

export type DeploymentPortResult =
  | { ok: true; summary: DeploymentSummary | null }
  | { ok: false; error: 'provider_error' | 'invalid_request' };

export interface SarvamDeploymentPortConfig {
  apiKey: string;
  fetchImpl?: SarvamFetchLike;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

export interface SarvamDeploymentPort {
  getDeployment(input: DeploymentTargetInput | DeploymentTarget): Promise<DeploymentPortResult>;
  updateVersion(
    input: DeploymentTargetInput | DeploymentTarget,
    appVersion: number,
  ): Promise<DeploymentPortResult>;
  setStatus(
    input: DeploymentTargetInput | DeploymentTarget,
    action: DeploymentStatusAction,
  ): Promise<DeploymentPortResult>;
}

function requireNonEmptyString(label: string, value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error('Missing required field: ' + label);
  }
  return value.trim();
}

function requirePositiveInteger(label: string, value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value <= 0
  ) {
    throw new Error('Invalid or missing field: ' + label + ' (positive integer required)');
  }
  return value;
}

function isPositiveInteger(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= Number.MAX_SAFE_INTEGER
  );
}

function normaliseTarget(input: unknown): DeploymentTarget | null {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return null;
  const obj = input as Record<string, unknown>;
  const org = typeof obj.org === 'string' ? obj.org.trim() : '';
  const workspace = typeof obj.workspace === 'string' ? obj.workspace.trim() : '';
  const deploymentId = typeof obj.deploymentId === 'string' ? obj.deploymentId.trim() : '';
  if (org === '' || workspace === '' || deploymentId === '') return null;
  return { org, workspace, deploymentId };
}

/** Build the guarded active-deployment version update body (S2/S13). */
export function buildUpdateVersionBody(appVersion: number): { app_version: number } {
  return { app_version: requirePositiveInteger('app_version', appVersion) };
}

/** Build the pause/resume status action body (S3). */
export function buildStatusActionBody(
  action: DeploymentStatusAction,
): { action: DeploymentStatusAction } {
  if (action !== 'pause' && action !== 'resume') {
    throw new Error('Unknown status action: ' + String(action));
  }
  return { action };
}

/** Deployment collection path, or one deployment path when an id is given. */
export function deploymentPath(org: string, workspace: string, deploymentId?: string): string {
  const safeOrg = requireNonEmptyString('org', org);
  const safeWorkspace = requireNonEmptyString('workspace', workspace);
  const base =
    '/api/app-authoring/v1/orgs/' +
    encodeURIComponent(safeOrg) +
    '/workspaces/' +
    encodeURIComponent(safeWorkspace) +
    '/deployments';
  if (deploymentId === undefined || deploymentId === null) return base;
  const safeId = requireNonEmptyString('deploymentId', deploymentId);
  return base + '/' + encodeURIComponent(safeId);
}

/** Deployment status action path (`.../deployments/{id}/status`). */
export function deploymentStatusPath(
  org: string,
  workspace: string,
  deploymentId: string,
): string {
  const safeId = requireNonEmptyString('deploymentId', deploymentId);
  return deploymentPath(org, workspace, safeId) + '/status';
}

/**
 * Reduce a deployment API response to the allowlisted summary fields only
 * (`deployment_id` from `deployment_id` or `id`, `status`, `app_version`,
 * `name`); every other field is ignored. Returns null for a missing,
 * non-object or empty response.
 */
export function parseDeploymentSummary(raw: unknown): DeploymentSummary | null {
  if (raw === null || raw === undefined || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const idCandidate = obj.deployment_id !== undefined ? obj.deployment_id : obj.id;
  let deploymentId: string | null = null;
  if (typeof idCandidate === 'string' && idCandidate.trim() !== '') {
    deploymentId = idCandidate.trim();
  } else if (typeof idCandidate === 'number' && Number.isFinite(idCandidate)) {
    deploymentId = String(idCandidate);
  }
  const status =
    typeof obj.status === 'string' && obj.status.trim() !== '' ? obj.status.trim() : null;
  const appVersionRaw = obj.app_version;
  let appVersion: number | null = null;
  if (typeof appVersionRaw === 'number' && Number.isFinite(appVersionRaw)) {
    appVersion = appVersionRaw;
  } else if (
    typeof appVersionRaw === 'string' &&
    appVersionRaw.trim() !== '' &&
    Number.isFinite(Number(appVersionRaw))
  ) {
    appVersion = Number(appVersionRaw);
  }
  const name = typeof obj.name === 'string' && obj.name.trim() !== '' ? obj.name.trim() : null;
  if (deploymentId === null && status === null && appVersion === null && name === null) {
    return null;
  }
  return {
    deployment_id: deploymentId,
    status,
    app_version: appVersion,
    name,
  };
}

function resultFromResponse(response: unknown): DeploymentPortResult {
  return { ok: true, summary: parseDeploymentSummary(response) ?? null };
}

/**
 * Create the deployment provider port backed by the shared `sarvamRequest`
 * transport. The API key and transport hooks are injected; nothing here reads
 * env vars, logs or touches the network directly.
 */
export function createSarvamDeploymentPort(
  config: SarvamDeploymentPortConfig,
): SarvamDeploymentPort {
  const safeConfig =
    config !== null && typeof config === 'object'
      ? config
      : ({} as SarvamDeploymentPortConfig);
  const apiKey = typeof safeConfig.apiKey === 'string' ? safeConfig.apiKey : '';
  const baseOptions = {
    fetchImpl: safeConfig.fetchImpl,
    sleep: safeConfig.sleep,
    timeoutMs: safeConfig.timeoutMs,
  };

  return {
    async getDeployment(input: DeploymentTargetInput | DeploymentTarget): Promise<DeploymentPortResult> {
      const target = normaliseTarget(input);
      if (target === null) return { ok: false, error: 'invalid_request' };
      try {
        const response = await sarvamRequest<unknown>(
          'GET',
          deploymentPath(target.org, target.workspace, target.deploymentId),
          null,
          apiKey,
          baseOptions,
        );
        return resultFromResponse(response);
      } catch {
        return { ok: false, error: 'provider_error' };
      }
    },

    async updateVersion(
      input: DeploymentTargetInput | DeploymentTarget,
      appVersion: number,
    ): Promise<DeploymentPortResult> {
      const target = normaliseTarget(input);
      if (target === null || !isPositiveInteger(appVersion)) {
        return { ok: false, error: 'invalid_request' };
      }
      try {
        const response = await sarvamRequest<unknown>(
          'PATCH',
          deploymentPath(target.org, target.workspace, target.deploymentId),
          buildUpdateVersionBody(appVersion),
          apiKey,
          {
            fetchImpl: baseOptions.fetchImpl,
            sleep: baseOptions.sleep,
            timeoutMs: baseOptions.timeoutMs,
            idempotent: true,
          },
        );
        return resultFromResponse(response);
      } catch {
        return { ok: false, error: 'provider_error' };
      }
    },

    async setStatus(
      input: DeploymentTargetInput | DeploymentTarget,
      action: DeploymentStatusAction,
    ): Promise<DeploymentPortResult> {
      const target = normaliseTarget(input);
      if (target === null || (action !== 'pause' && action !== 'resume')) {
        return { ok: false, error: 'invalid_request' };
      }
      try {
        const response = await sarvamRequest<unknown>(
          'PUT',
          deploymentStatusPath(target.org, target.workspace, target.deploymentId),
          buildStatusActionBody(action),
          apiKey,
          baseOptions,
        );
        return resultFromResponse(response);
      } catch {
        return { ok: false, error: 'provider_error' };
      }
    },
  };
}
