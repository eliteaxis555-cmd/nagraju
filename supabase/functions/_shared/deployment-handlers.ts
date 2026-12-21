/**
 * Phase 6 deployment and guarded release HTTP handlers with injected auth,
 * store and Sarvam deployment ports (KNOW-04, OPS-02, UI-10,
 * T-6-30..T-6-35).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports, no
 * environment reads, no direct network access, no logging and no direct table
 * or RPC access. Only Web globals (Request, Response) are used so
 * `node --test` runs this module today and Deno runs it unchanged in the Edge
 * entries.
 *
 * Pipeline per handler (fixed order):
 *   - OPTIONS -> 204 CORS preflight via preflightResponse(['POST']) before the
 *     non-POST 405 check and before any auth, body, store or provider work;
 *   - non-POST -> 405 with Allow: POST;
 *   - authenticateDashboardRequest checks the Authorization Bearer token and
 *     active profile/role allowlist (admin/manager only; agent/viewer 403)
 *     before any body read, store read or provider call;
 *   - readJsonBody enforces the 64 KiB cap and a plain JSON object;
 *   - sync/pause/resume accept only an empty object body; release uses
 *     validateReleaseInput and requires confirm === true;
 *   - configured guard requires non-empty sarvam_org_id, sarvam_workspace_id
 *     and deployment_id settings strings before any provider call;
 *   - guarded release/rollback additionally requires the operator-recorded
 *     active_version_patch_verified flag for strategy active_patch (procedural
 *     operator gate only, default false; safe default is pause -> update ->
 *     resume), a recorded agent version and staging test for release and
 *     rollback, and rejects rollback to the known current version;
 *   - every provider call is logged through store.applyDeploymentStep with the
 *     verified profile id as actor, exact allowlisted step keys, current call
 *     count, and a fixed error code; provider failures map to 502
 *     provider_error with no raw body or key text and never claim success;
 *   - all store failures map through mapAdminStoreFailure; unexpected throws
 *     become a fixed 500 internal_error without echoing tokens or bodies.
 */

import type { DashboardAuthAdapter, DashboardProfile, DashboardRole } from './dashboard-auth.ts';
import {
  authenticateDashboardRequest,
  jsonResponse,
  methodNotAllowed,
  preflightResponse,
  readJsonBody,
} from './dashboard-auth.ts';
import type { DeploymentSummary } from './deployment-sarvam.ts';
import { isPlainObject, mapAdminStoreFailure, validateReleaseInput } from './editor-rules.ts';

export interface DeploymentTarget {
  org: string;
  workspace: string;
  deploymentId: string;
}

export type DeploymentPortResult =
  | { ok: true; summary: DeploymentSummary | null }
  | { ok: false; error: string };

export interface SarvamDeploymentPort {
  getDeployment(input: DeploymentTarget): Promise<DeploymentPortResult>;
  updateVersion(input: DeploymentTarget, appVersion: number): Promise<DeploymentPortResult>;
  setStatus(
    input: DeploymentTarget,
    action: 'pause' | 'resume',
  ): Promise<DeploymentPortResult>;
}

export interface DeploymentStore {
  getReleaseSettings(): Promise<
    { ok: true; settings: Record<string, unknown> } | { ok: false; error: string }
  >;
  getCurrentCallCount(
    nowMs: number,
  ): Promise<{ ok: true; count: number } | { ok: false; error: string }>;
  getAgentVersion(
    appVersion: number,
  ): Promise<
    { ok: true; version: Record<string, unknown> | null } | { ok: false; error: string }
  >;
  hasStagingTest(
    appVersion: number,
  ): Promise<{ ok: true; tested: boolean } | { ok: false; error: string }>;
  applyDeploymentStep(
    actor: string,
    step: Record<string, unknown>,
  ): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }>;
}

export interface DeploymentHandlerDeps {
  auth: DashboardAuthAdapter;
  store: DeploymentStore;
  sarvam: SarvamDeploymentPort;
  now?: () => number;
}

interface ReleaseInputValue {
  action: 'release' | 'rollback';
  target_app_version: number;
  strategy: 'pause_resume' | 'active_patch';
  confirm: boolean;
}

const RELEASE_ROLES: DashboardRole[] = ['admin', 'manager'];
const CURRENT_CALL_COUNT_WINDOW_MINUTES = 15;

function invalidResponse(): Response {
  return jsonResponse(500, { ok: false, error: 'invalid_response' });
}

function internalError(): Response {
  return jsonResponse(500, { ok: false, error: 'internal_error' });
}

function providerErrorResponse(): Response {
  return mapAdminStoreFailure('provider_error');
}

function defaultNow(): number {
  return Date.now();
}

function resolveNow(now: (() => number) | undefined): number | null {
  try {
    const value = typeof now === 'function' ? now() : defaultNow();
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    return value;
  } catch {
    return null;
  }
}

function isEmptyObjectBody(body: Record<string, unknown>): boolean {
  return isPlainObject(body) && Object.keys(body).length === 0;
}

function nonEmptyTrimmed(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function configuredTarget(settings: Record<string, unknown>): DeploymentTarget | null {
  const org = nonEmptyTrimmed(settings.sarvam_org_id);
  const workspace = nonEmptyTrimmed(settings.sarvam_workspace_id);
  const deploymentId = nonEmptyTrimmed(settings.deployment_id);
  if (org === null || workspace === null || deploymentId === null) return null;
  return { org, workspace, deploymentId };
}

function settingsStatus(settings: Record<string, unknown>): string | null {
  const raw = settings.deployment_status;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 40) return null;
  return trimmed;
}

function settingsVersion(settings: Record<string, unknown>): number | null {
  const raw = settings.deployment_app_version;
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw > 0 && raw <= 999999999 ? raw : null;
  }
  if (typeof raw === 'string' && /^[1-9][0-9]{0,8}$/.test(raw.trim())) {
    return Number(raw.trim());
  }
  return null;
}

function settingsTimestamp(settings: Record<string, unknown>): string | null {
  const raw = settings.deployment_synced_at;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length === 0 ? null : raw;
}

function normaliseSummary(raw: Record<string, unknown>): DeploymentSummary {
  const deploymentId = nonEmptyTrimmed(raw.deployment_id);
  const statusRaw = nonEmptyTrimmed(raw.status);
  const status = statusRaw !== null && statusRaw.length <= 40 ? statusRaw : null;
  const versionRaw = raw.app_version;
  const appVersion =
    typeof versionRaw === 'number' &&
    Number.isInteger(versionRaw) &&
    versionRaw > 0 &&
    versionRaw <= 999999999
      ? versionRaw
      : null;
  const name = nonEmptyTrimmed(raw.name);
  return {
    deployment_id: deploymentId,
    status,
    app_version: appVersion,
    name,
  };
}

function deploymentView(summary: DeploymentSummary | null): Record<string, unknown> {
  if (summary === null) {
    return { id: null, status: null, app_version: null, name: null };
  }
  return {
    id: summary.deployment_id,
    status: summary.status,
    app_version: summary.app_version,
    name: summary.name,
  };
}

function syncedAtFromStep(
  data: Record<string, unknown>,
  settings: Record<string, unknown>,
): string | null {
  const deployment = data !== null && isPlainObject(data.deployment) ? data.deployment : null;
  if (deployment !== null) {
    const raw = deployment.synced_at;
    if (typeof raw === 'string' && raw.trim().length > 0) return raw;
  }
  return settingsTimestamp(settings);
}

type ReadResult<T> = { ok: true; value: T } | { ok: false; response: Response };

async function readReleaseSettings(
  store: DeploymentStore,
): Promise<{ ok: true; settings: Record<string, unknown> } | { ok: false; response: Response }> {
  try {
    const result = await store.getReleaseSettings();
    if (!isPlainObject(result)) return { ok: false, response: invalidResponse() };
    if (result.ok === true) {
      if (!isPlainObject(result.settings)) return { ok: false, response: invalidResponse() };
      return { ok: true, settings: result.settings };
    }
    if (result.ok === false) {
      return { ok: false, response: mapAdminStoreFailure(result.error) };
    }
    return { ok: false, response: internalError() };
  } catch {
    return { ok: false, response: internalError() };
  }
}

async function readCurrentCallCount(
  store: DeploymentStore,
  nowMs: number,
): Promise<ReadResult<number>> {
  try {
    const result = await store.getCurrentCallCount(nowMs);
    if (!isPlainObject(result)) return { ok: false, response: invalidResponse() };
    if (result.ok === true) {
      const count = result.count;
      if (
        typeof count !== 'number' ||
        !Number.isFinite(count) ||
        !Number.isInteger(count) ||
        count < 0
      ) {
        return { ok: false, response: invalidResponse() };
      }
      return { ok: true, value: count };
    }
    if (result.ok === false) {
      return { ok: false, response: mapAdminStoreFailure(result.error) };
    }
    return { ok: false, response: internalError() };
  } catch {
    return { ok: false, response: internalError() };
  }
}

async function readAgentVersion(
  store: DeploymentStore,
  appVersion: number,
): Promise<ReadResult<Record<string, unknown> | null>> {
  try {
    const result = await store.getAgentVersion(appVersion);
    if (!isPlainObject(result)) return { ok: false, response: invalidResponse() };
    if (result.ok === true) {
      const version = result.version;
      if (version === null) return { ok: true, value: null };
      if (!isPlainObject(version)) return { ok: false, response: invalidResponse() };
      return { ok: true, value: version };
    }
    if (result.ok === false) {
      return { ok: false, response: mapAdminStoreFailure(result.error) };
    }
    return { ok: false, response: internalError() };
  } catch {
    return { ok: false, response: internalError() };
  }
}

async function readStagingTested(
  store: DeploymentStore,
  appVersion: number,
): Promise<ReadResult<boolean>> {
  try {
    const result = await store.hasStagingTest(appVersion);
    if (!isPlainObject(result)) return { ok: false, response: invalidResponse() };
    if (result.ok === true) {
      if (typeof result.tested !== 'boolean') {
        return { ok: false, response: invalidResponse() };
      }
      return { ok: true, value: result.tested };
    }
    if (result.ok === false) {
      return { ok: false, response: mapAdminStoreFailure(result.error) };
    }
    return { ok: false, response: internalError() };
  } catch {
    return { ok: false, response: internalError() };
  }
}

type StepLogResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; response: Response };

async function logDeploymentStep(
  store: DeploymentStore,
  actorId: string,
  step: Record<string, unknown>,
): Promise<StepLogResult> {
  try {
    const result = await store.applyDeploymentStep(actorId, step);
    if (!isPlainObject(result)) return { ok: false, response: invalidResponse() };
    if (result.ok === true) {
      if (!isPlainObject(result.data) || result.data.ok !== true) {
        return { ok: false, response: invalidResponse() };
      }
      return { ok: true, data: result.data };
    }
    if (result.ok === false) {
      return { ok: false, response: mapAdminStoreFailure(result.error) };
    }
    return { ok: false, response: internalError() };
  } catch {
    return { ok: false, response: internalError() };
  }
}

type ProviderOutcome =
  | { ok: true; summary: DeploymentSummary | null }
  | { ok: false };

async function callProvider(call: () => Promise<unknown>): Promise<ProviderOutcome> {
  try {
    const result = await call();
    if (!isPlainObject(result)) return { ok: false };
    if (result.ok !== true) return { ok: false };
    const rawSummary = result.summary;
    if (rawSummary === null || rawSummary === undefined) return { ok: true, summary: null };
    if (!isPlainObject(rawSummary)) return { ok: false };
    return { ok: true, summary: normaliseSummary(rawSummary) };
  } catch {
    return { ok: false };
  }
}

interface StepFields {
  step: string;
  status: 'succeeded' | 'failed';
  deploymentId: string;
  strategy: string | null;
  fromAppVersion: number | null;
  toAppVersion: number | null;
  observedAppVersion: number | null;
  fromStatus: string | null;
  toStatus: string | null;
  observedStatus: string | null;
  currentCallCount: number;
  errorCode: string | null;
}

function makeStep(fields: StepFields): Record<string, unknown> {
  return {
    step: fields.step,
    status: fields.status,
    deployment_id: fields.deploymentId,
    strategy: fields.strategy,
    from_app_version: fields.fromAppVersion,
    to_app_version: fields.toAppVersion,
    observed_app_version: fields.observedAppVersion,
    from_status: fields.fromStatus,
    to_status: fields.toStatus,
    observed_status: fields.observedStatus,
    current_call_count: fields.currentCallCount,
    error_code: fields.errorCode,
    note: null,
  };
}

function summaryField(summary: DeploymentSummary | null, key: keyof DeploymentSummary): unknown {
  if (summary === null) return null;
  return summary[key];
}

async function executeSync(
  profile: DashboardProfile,
  body: Record<string, unknown>,
  deps: DeploymentHandlerDeps,
): Promise<Response> {
  if (!isEmptyObjectBody(body)) return mapAdminStoreFailure('invalid_payload');

  const settingsResult = await readReleaseSettings(deps.store);
  if (!settingsResult.ok) return settingsResult.response;
  const settings = settingsResult.settings;

  const nowMs = resolveNow(deps.now);
  if (nowMs === null) return internalError();
  const countResult = await readCurrentCallCount(deps.store, nowMs);
  if (!countResult.ok) return countResult.response;
  const count = countResult.value;
  const fromVersion = settingsVersion(settings);
  const fromStatus = settingsStatus(settings);

  const target = configuredTarget(settings);
  if (target === null) {
    return jsonResponse(200, {
      ok: true,
      configured: false,
      status: 'not_configured',
      deployment: {
        id: null,
        status: fromStatus,
        app_version: fromVersion,
        name: null,
      },
      current_call_count: count,
      current_call_count_window_minutes: CURRENT_CALL_COUNT_WINDOW_MINUTES,
      catalog_version: settings.catalog_version ?? null,
      published_catalog_version: settings.published_catalog_version ?? null,
      active_version_patch_verified: settings.active_version_patch_verified === true,
      deployment_synced_at: settingsTimestamp(settings),
    });
  }

  const outcome = await callProvider(() => deps.sarvam.getDeployment(target));
  if (!outcome.ok) {
    const failed = await logDeploymentStep(
      deps.store,
      profile.id,
      makeStep({
        step: 'sync',
        status: 'failed',
        deploymentId: target.deploymentId,
        strategy: null,
        fromAppVersion: fromVersion,
        toAppVersion: null,
        observedAppVersion: null,
        fromStatus,
        toStatus: null,
        observedStatus: null,
        currentCallCount: count,
        errorCode: 'provider_error',
      }),
    );
    if (!failed.ok) return failed.response;
    return providerErrorResponse();
  }

  const summary = outcome.summary;
  const observedVersion = summary ? summary.app_version : null;
  const observedStatus = summary ? summary.status : null;
  const logged = await logDeploymentStep(
    deps.store,
    profile.id,
    makeStep({
      step: 'sync',
      status: 'succeeded',
      deploymentId: target.deploymentId,
      strategy: null,
      fromAppVersion: fromVersion,
      toAppVersion: null,
      observedAppVersion: observedVersion,
      fromStatus,
      toStatus: null,
      observedStatus,
      currentCallCount: count,
      errorCode: null,
    }),
  );
  if (!logged.ok) return logged.response;

  return jsonResponse(200, {
    ok: true,
    configured: true,
    deployment: deploymentView(summary),
    current_call_count: count,
    current_call_count_window_minutes: CURRENT_CALL_COUNT_WINDOW_MINUTES,
    catalog_version: settings.catalog_version ?? null,
    published_catalog_version: settings.published_catalog_version ?? null,
    active_version_patch_verified: settings.active_version_patch_verified === true,
    deployment_synced_at: syncedAtFromStep(logged.data, settings),
  });
}

async function executeStatusAction(
  action: 'pause' | 'resume',
  profile: DashboardProfile,
  body: Record<string, unknown>,
  deps: DeploymentHandlerDeps,
): Promise<Response> {
  if (!isEmptyObjectBody(body)) return mapAdminStoreFailure('invalid_payload');

  const settingsResult = await readReleaseSettings(deps.store);
  if (!settingsResult.ok) return settingsResult.response;
  const settings = settingsResult.settings;
  const target = configuredTarget(settings);
  if (target === null) return mapAdminStoreFailure('deployment_not_configured');

  const nowMs = resolveNow(deps.now);
  if (nowMs === null) return internalError();
  const countResult = await readCurrentCallCount(deps.store, nowMs);
  if (!countResult.ok) return countResult.response;
  const count = countResult.value;
  const fromVersion = settingsVersion(settings);
  const fromStatus = settingsStatus(settings);
  const errorCode = action === 'pause' ? 'pause_failed' : 'resume_failed';

  const outcome = await callProvider(() => deps.sarvam.setStatus(target, action));
  if (!outcome.ok) {
    const failed = await logDeploymentStep(
      deps.store,
      profile.id,
      makeStep({
        step: action,
        status: 'failed',
        deploymentId: target.deploymentId,
        strategy: null,
        fromAppVersion: fromVersion,
        toAppVersion: null,
        observedAppVersion: null,
        fromStatus,
        toStatus: null,
        observedStatus: null,
        currentCallCount: count,
        errorCode,
      }),
    );
    if (!failed.ok) return failed.response;
    return providerErrorResponse();
  }

  const summary = outcome.summary;
  const logged = await logDeploymentStep(
    deps.store,
    profile.id,
    makeStep({
      step: action,
      status: 'succeeded',
      deploymentId: target.deploymentId,
      strategy: null,
      fromAppVersion: fromVersion,
      toAppVersion: null,
      observedAppVersion: summary ? summary.app_version : null,
      fromStatus,
      toStatus: action === 'pause' ? 'paused' : 'active',
      observedStatus: summary ? summary.status : null,
      currentCallCount: count,
      errorCode: null,
    }),
  );
  if (!logged.ok) return logged.response;

  return jsonResponse(200, {
    ok: true,
    action,
    deployment: deploymentView(summary),
    current_call_count: count,
  });
}

interface RecoveryResumeContext {
  deps: DeploymentHandlerDeps;
  actorId: string;
  target: DeploymentTarget;
  strategy: string;
  fromVersion: number | null;
  count: number;
}

async function attemptRecoveryResume(context: RecoveryResumeContext): Promise<void> {
  const { deps, actorId, target, strategy, fromVersion, count } = context;
  const resumeOutcome = await callProvider(() => deps.sarvam.setStatus(target, 'resume'));
  const resumeSummary = resumeOutcome.ok ? resumeOutcome.summary : null;
  await logDeploymentStep(
    deps.store,
    actorId,
    makeStep({
      step: 'resume',
      status: resumeOutcome.ok ? 'succeeded' : 'failed',
      deploymentId: target.deploymentId,
      strategy,
      fromAppVersion: fromVersion,
      toAppVersion: null,
      observedAppVersion: resumeOutcome.ok
        ? (summaryField(resumeSummary, 'app_version') as number | null)
        : null,
      fromStatus: 'paused',
      toStatus: resumeOutcome.ok ? 'active' : null,
      observedStatus: resumeOutcome.ok
        ? (summaryField(resumeSummary, 'status') as string | null)
        : null,
      currentCallCount: count,
      errorCode: resumeOutcome.ok ? null : 'resume_failed',
    }),
  );
}

async function executeRelease(
  profile: DashboardProfile,
  body: Record<string, unknown>,
  deps: DeploymentHandlerDeps,
): Promise<Response> {
  const validated = validateReleaseInput(body);
  if (!validated.ok) return mapAdminStoreFailure(validated.error);
  const input = validated.value as ReleaseInputValue;
  if (input.confirm !== true) return mapAdminStoreFailure('confirmation_required');

  const settingsResult = await readReleaseSettings(deps.store);
  if (!settingsResult.ok) return settingsResult.response;
  const settings = settingsResult.settings;
  const target = configuredTarget(settings);
  if (target === null) return mapAdminStoreFailure('deployment_not_configured');

  if (input.strategy === 'active_patch' && settings.active_version_patch_verified !== true) {
    return mapAdminStoreFailure('active_patch_not_verified');
  }

  const action = input.action;
  const strategy = input.strategy;
  const targetVersion = input.target_app_version;

  if (action === 'rollback') {
    const currentVersion = settingsVersion(settings);
    if (currentVersion !== null && currentVersion === targetVersion) {
      return mapAdminStoreFailure('already_on_version');
    }
  }
  const versionResult = await readAgentVersion(deps.store, targetVersion);
  if (!versionResult.ok) return versionResult.response;
  if (versionResult.value === null) return mapAdminStoreFailure('target_version_not_recorded');
  const testedResult = await readStagingTested(deps.store, targetVersion);
  if (!testedResult.ok) return testedResult.response;
  if (testedResult.value !== true) return mapAdminStoreFailure('staging_test_required');

  const nowMs = resolveNow(deps.now);
  if (nowMs === null) return internalError();
  const countResult = await readCurrentCallCount(deps.store, nowMs);
  if (!countResult.ok) return countResult.response;
  const count = countResult.value;
  const fromVersion = settingsVersion(settings);
  const fromStatus = settingsStatus(settings);

  if (strategy === 'pause_resume') {
    // Step 1: pause
    const pauseOutcome = await callProvider(() => deps.sarvam.setStatus(target, 'pause'));
    if (!pauseOutcome.ok) {
      const pauseFail = await logDeploymentStep(
        deps.store,
        profile.id,
        makeStep({
          step: 'pause',
          status: 'failed',
          deploymentId: target.deploymentId,
          strategy,
          fromAppVersion: fromVersion,
          toAppVersion: null,
          observedAppVersion: null,
          fromStatus,
          toStatus: null,
          observedStatus: null,
          currentCallCount: count,
          errorCode: 'pause_failed',
        }),
      );
      if (!pauseFail.ok) return pauseFail.response;
      const actionFail = await logDeploymentStep(
        deps.store,
        profile.id,
        makeStep({
          step: action,
          status: 'failed',
          deploymentId: target.deploymentId,
          strategy,
          fromAppVersion: fromVersion,
          toAppVersion: targetVersion,
          observedAppVersion: null,
          fromStatus,
          toStatus: null,
          observedStatus: null,
          currentCallCount: count,
          errorCode: 'pause_failed',
        }),
      );
      if (!actionFail.ok) return actionFail.response;
      return providerErrorResponse();
    }

    const pauseSummary = pauseOutcome.summary;
    const pauseLog = await logDeploymentStep(
      deps.store,
      profile.id,
      makeStep({
        step: 'pause',
        status: 'succeeded',
        deploymentId: target.deploymentId,
        strategy,
        fromAppVersion: fromVersion,
        toAppVersion: null,
        observedAppVersion: summaryField(pauseSummary, 'app_version') as number | null,
        fromStatus,
        toStatus: 'paused',
        observedStatus: summaryField(pauseSummary, 'status') as string | null,
        currentCallCount: count,
        errorCode: null,
      }),
    );
    if (!pauseLog.ok) {
      await attemptRecoveryResume({
        deps,
        actorId: profile.id,
        target,
        strategy,
        fromVersion,
        count,
      });
      return pauseLog.response;
    }

    // Step 2: update version
    const updateOutcome = await callProvider(() =>
      deps.sarvam.updateVersion(target, targetVersion),
    );
    if (!updateOutcome.ok) {
      const updateFail = await logDeploymentStep(
        deps.store,
        profile.id,
        makeStep({
          step: 'update_version',
          status: 'failed',
          deploymentId: target.deploymentId,
          strategy,
          fromAppVersion: fromVersion,
          toAppVersion: targetVersion,
          observedAppVersion: null,
          fromStatus: 'paused',
          toStatus: null,
          observedStatus: null,
          currentCallCount: count,
          errorCode: 'update_failed',
        }),
      );
      // Always attempt to resume live calls after a failed update, even when
      // the failed-step audit write itself failed.
      const resumeOutcome = await callProvider(() => deps.sarvam.setStatus(target, 'resume'));
      const resumeSummary = resumeOutcome.ok ? resumeOutcome.summary : null;
      const resumeLog = await logDeploymentStep(
        deps.store,
        profile.id,
        makeStep({
          step: 'resume',
          status: resumeOutcome.ok ? 'succeeded' : 'failed',
          deploymentId: target.deploymentId,
          strategy,
          fromAppVersion: fromVersion,
          toAppVersion: null,
          observedAppVersion: resumeOutcome.ok
            ? (summaryField(resumeSummary, 'app_version') as number | null)
            : null,
          fromStatus: 'paused',
          toStatus: resumeOutcome.ok ? 'active' : null,
          observedStatus: resumeOutcome.ok
            ? (summaryField(resumeSummary, 'status') as string | null)
            : null,
          currentCallCount: count,
          errorCode: resumeOutcome.ok ? null : 'resume_failed',
        }),
      );
      const actionFail = await logDeploymentStep(
        deps.store,
        profile.id,
        makeStep({
          step: action,
          status: 'failed',
          deploymentId: target.deploymentId,
          strategy,
          fromAppVersion: fromVersion,
          toAppVersion: targetVersion,
          observedAppVersion: null,
          fromStatus,
          toStatus: null,
          observedStatus: null,
          currentCallCount: count,
          errorCode: resumeOutcome.ok ? 'update_failed' : 'update_and_resume_failed',
        }),
      );
      if (!updateFail.ok) return updateFail.response;
      if (!resumeLog.ok) return resumeLog.response;
      if (!actionFail.ok) return actionFail.response;
      return providerErrorResponse();
    }

    const updateSummary = updateOutcome.summary;
    const updateLog = await logDeploymentStep(
      deps.store,
      profile.id,
      makeStep({
        step: 'update_version',
        status: 'succeeded',
        deploymentId: target.deploymentId,
        strategy,
        fromAppVersion: fromVersion,
        toAppVersion: targetVersion,
        observedAppVersion: summaryField(updateSummary, 'app_version') as number | null,
        fromStatus: 'paused',
        toStatus: null,
        observedStatus: summaryField(updateSummary, 'status') as string | null,
        currentCallCount: count,
        errorCode: null,
      }),
    );
    if (!updateLog.ok) {
      await attemptRecoveryResume({
        deps,
        actorId: profile.id,
        target,
        strategy,
        fromVersion,
        count,
      });
      return updateLog.response;
    }

    // Step 3: resume
    const resumeOutcome = await callProvider(() => deps.sarvam.setStatus(target, 'resume'));
    if (!resumeOutcome.ok) {
      const resumeFail = await logDeploymentStep(
        deps.store,
        profile.id,
        makeStep({
          step: 'resume',
          status: 'failed',
          deploymentId: target.deploymentId,
          strategy,
          fromAppVersion: fromVersion,
          toAppVersion: null,
          observedAppVersion: null,
          fromStatus: 'paused',
          toStatus: null,
          observedStatus: null,
          currentCallCount: count,
          errorCode: 'resume_failed',
        }),
      );
      const actionFail = await logDeploymentStep(
        deps.store,
        profile.id,
        makeStep({
          step: action,
          status: 'failed',
          deploymentId: target.deploymentId,
          strategy,
          fromAppVersion: fromVersion,
          toAppVersion: targetVersion,
          observedAppVersion: null,
          fromStatus,
          toStatus: null,
          observedStatus: null,
          currentCallCount: count,
          errorCode: 'resume_failed',
        }),
      );
      if (!resumeFail.ok) return resumeFail.response;
      if (!actionFail.ok) return actionFail.response;
      return providerErrorResponse();
    }

    const resumeSummary = resumeOutcome.summary;
    const observedVersion = resumeSummary ? resumeSummary.app_version : null;
    const observedStatus = resumeSummary ? resumeSummary.status : null;
    const resumeLog = await logDeploymentStep(
      deps.store,
      profile.id,
      makeStep({
        step: 'resume',
        status: 'succeeded',
        deploymentId: target.deploymentId,
        strategy,
        fromAppVersion: fromVersion,
        toAppVersion: null,
        observedAppVersion: observedVersion,
        fromStatus: 'paused',
        toStatus: 'active',
        observedStatus,
        currentCallCount: count,
        errorCode: null,
      }),
    );
    if (!resumeLog.ok) return resumeLog.response;
    const actionLog = await logDeploymentStep(
      deps.store,
      profile.id,
      makeStep({
        step: action,
        status: 'succeeded',
        deploymentId: target.deploymentId,
        strategy,
        fromAppVersion: fromVersion,
        toAppVersion: targetVersion,
        observedAppVersion: observedVersion,
        fromStatus,
        toStatus: 'active',
        observedStatus,
        currentCallCount: count,
        errorCode: null,
      }),
    );
    if (!actionLog.ok) return actionLog.response;

    return jsonResponse(200, {
      ok: true,
      action,
      strategy,
      from_app_version: fromVersion,
      to_app_version: targetVersion,
      current_call_count: count,
      deployment: deploymentView(resumeSummary),
    });
  }

  // Strategy active_patch: only permitted when the operator-recorded
  // active_version_patch_verified flag is exactly true (procedural gate).
  const updateOutcome = await callProvider(() =>
    deps.sarvam.updateVersion(target, targetVersion),
  );
  if (!updateOutcome.ok) {
    const updateFail = await logDeploymentStep(
      deps.store,
      profile.id,
      makeStep({
        step: 'update_version',
        status: 'failed',
        deploymentId: target.deploymentId,
        strategy,
        fromAppVersion: fromVersion,
        toAppVersion: targetVersion,
        observedAppVersion: null,
        fromStatus,
        toStatus: null,
        observedStatus: null,
        currentCallCount: count,
        errorCode: 'update_failed',
      }),
    );
    if (!updateFail.ok) return updateFail.response;
    const actionFail = await logDeploymentStep(
      deps.store,
      profile.id,
      makeStep({
        step: action,
        status: 'failed',
        deploymentId: target.deploymentId,
        strategy,
        fromAppVersion: fromVersion,
        toAppVersion: targetVersion,
        observedAppVersion: null,
        fromStatus,
        toStatus: null,
        observedStatus: null,
        currentCallCount: count,
        errorCode: 'update_failed',
      }),
    );
    if (!actionFail.ok) return actionFail.response;
    return providerErrorResponse();
  }

  const updateSummary = updateOutcome.summary;
  const observedVersion = updateSummary ? updateSummary.app_version : null;
  const observedStatus = updateSummary ? updateSummary.status : null;
  const updateLog = await logDeploymentStep(
    deps.store,
    profile.id,
    makeStep({
      step: 'update_version',
      status: 'succeeded',
      deploymentId: target.deploymentId,
      strategy,
      fromAppVersion: fromVersion,
      toAppVersion: targetVersion,
      observedAppVersion: observedVersion,
      fromStatus,
      toStatus: null,
      observedStatus,
      currentCallCount: count,
      errorCode: null,
    }),
  );
  if (!updateLog.ok) return updateLog.response;
  const actionLog = await logDeploymentStep(
    deps.store,
    profile.id,
    makeStep({
      step: action,
      status: 'succeeded',
      deploymentId: target.deploymentId,
      strategy,
      fromAppVersion: fromVersion,
      toAppVersion: targetVersion,
      observedAppVersion: observedVersion,
      fromStatus,
      toStatus: null,
      observedStatus,
      currentCallCount: count,
      errorCode: null,
    }),
  );
  if (!actionLog.ok) return actionLog.response;

  return jsonResponse(200, {
    ok: true,
    action,
    strategy,
    from_app_version: fromVersion,
    to_app_version: targetVersion,
    current_call_count: count,
    deployment: deploymentView(updateSummary),
  });
}

function buildHandler(
  deps: DeploymentHandlerDeps,
  execute: (
    profile: DashboardProfile,
    body: Record<string, unknown>,
    deps: DeploymentHandlerDeps,
  ) => Promise<Response>,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (request && request.method === 'OPTIONS') {
      return preflightResponse(['POST']);
    }
    if (!request || request.method !== 'POST') {
      return methodNotAllowed(['POST']);
    }
    try {
      const authResult = await authenticateDashboardRequest(request, {
        auth: deps.auth,
        roles: RELEASE_ROLES,
      });
      if (!authResult.ok) return authResult.response;
      const bodyResult = await readJsonBody(request);
      if (!bodyResult.ok) return bodyResult.response;
      return await execute(authResult.profile, bodyResult.body, deps);
    } catch {
      return internalError();
    }
  };
}

export function createDeploymentSyncHandler(
  deps: DeploymentHandlerDeps,
): (request: Request) => Promise<Response> {
  return buildHandler(deps, (profile, body, handlerDeps) =>
    executeSync(profile, body, handlerDeps),
  );
}

export function createDeploymentPauseHandler(
  deps: DeploymentHandlerDeps,
): (request: Request) => Promise<Response> {
  return buildHandler(deps, (profile, body, handlerDeps) =>
    executeStatusAction('pause', profile, body, handlerDeps),
  );
}

export function createDeploymentResumeHandler(
  deps: DeploymentHandlerDeps,
): (request: Request) => Promise<Response> {
  return buildHandler(deps, (profile, body, handlerDeps) =>
    executeStatusAction('resume', profile, body, handlerDeps),
  );
}

export function createDeploymentReleaseHandler(
  deps: DeploymentHandlerDeps,
): (request: Request) => Promise<Response> {
  return buildHandler(deps, (profile, body, handlerDeps) =>
    executeRelease(profile, body, handlerDeps),
  );
}
