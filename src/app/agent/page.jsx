'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { canManage } from '../../lib/admin-capabilities.mjs';
import { invokeDashboardFunction } from '../../lib/edge-client.mjs';
import { formatIst } from '../../lib/ist.mjs';
import {
  AGENT_OUTPUT_VARIABLE_NAMES,
  START_HOOK_MODES,
  TICKET_TOOL_MODES,
  modeLabel,
  deploymentStatusLabel,
  currentCallCountLabel,
  versionsForRollback,
  validateReleaseForm,
  buildReleaseBody,
  buildRollbackBody,
  buildAgentModesBody,
} from '../../lib/agent.mjs';
import { outOfDateState, isStagingTested } from '../../lib/knowledge.mjs';

const DEPLOYMENT_STEP_LABELS = Object.freeze({
  sync: 'Sync',
  pause: 'Pause',
  resume: 'Resume',
  update_version: 'Update version',
  release: 'Release',
  rollback: 'Rollback',
  active_patch: 'Active patch',
});

const ACTION_ERROR_MESSAGES = Object.freeze({
  forbidden: 'You do not have permission to perform this action.',
  unauthorized: 'Your session has expired. Sign in again.',
  deployment_not_configured: 'Deployment is not configured yet; no provider action was performed.',
  provider_error: 'The deployment provider did not confirm success. Nothing was marked as succeeded; try again.',
  invalid_request: 'Check the request and try again.',
  invalid_payload: 'Check the request and try again.',
  network_error: 'Network error. Check your connection and try again.',
  missing_config: 'Dashboard configuration is unavailable. Contact an administrator.',
  internal_error: 'Something went wrong. Try again.',
  invalid_response: 'Something went wrong. Try again.',
});

const RELEASE_ERROR_MESSAGES = Object.freeze({
  confirmation_required: 'Confirmation is required before release or rollback.',
  staging_test_required: 'This version must be recorded as staging tested before release or rollback.',
  target_version_not_recorded: 'That target version is not recorded in agent versions.',
  already_on_version: 'The target version is already the current version.',
  active_patch_not_verified: 'Active PATCH is not verified; pause → update → resume only.',
});

function safeErrorMessage(code) {
  if (typeof code === 'string') {
    if (Object.prototype.hasOwnProperty.call(RELEASE_ERROR_MESSAGES, code)) {
      return RELEASE_ERROR_MESSAGES[code];
    }
    if (Object.prototype.hasOwnProperty.call(ACTION_ERROR_MESSAGES, code)) {
      return ACTION_ERROR_MESSAGES[code];
    }
  }
  return 'Could not complete the action. Try again.';
}

function resultErrorCode(result) {
  if (result && result.data && typeof result.data.error === 'string') {
    return result.data.error;
  }
  return '';
}

function deploymentConfigured(settings) {
  if (!settings || typeof settings !== 'object') return false;
  return (
    typeof settings.sarvam_org_id === 'string' &&
    settings.sarvam_org_id.trim() !== '' &&
    typeof settings.sarvam_workspace_id === 'string' &&
    settings.sarvam_workspace_id.trim() !== '' &&
    typeof settings.deployment_id === 'string' &&
    settings.deployment_id.trim() !== ''
  );
}

function parseVersion(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && Number.isInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function uniqueVersionOptions(versions) {
  const seen = new Set();
  const options = [];
  if (!Array.isArray(versions)) return options;
  for (const entry of versions) {
    if (!entry || typeof entry !== 'object') continue;
    const version = parseVersion(entry.app_version);
    if (version === null || seen.has(version)) continue;
    seen.add(version);
    options.push({
      app_version: version,
      catalog_version: entry.catalog_version,
      hook_mode: entry.hook_mode,
      created_at: entry.created_at,
    });
  }
  return options;
}

function stagingTestedForVersion(publications, targetVersion) {
  if (!Array.isArray(publications) || targetVersion === null) return false;
  return publications.some((p) => p.applied_agent_version === targetVersion && p.staging_tested_at != null);
}

function deploymentStepLabel(step) {
  if (typeof step !== 'string') return 'Unknown';
  const key = step.trim().toLowerCase();
  if (key === '') return 'Unknown';
  if (Object.prototype.hasOwnProperty.call(DEPLOYMENT_STEP_LABELS, key)) {
    return DEPLOYMENT_STEP_LABELS[key];
  }
  return key
    .split('_')
    .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

function auditStatusLabel(status) {
  if (typeof status !== 'string') return '—';
  const key = status.trim().toLowerCase();
  if (key === 'succeeded') return 'Succeeded';
  if (key === 'failed') return 'Failed';
  if (key === '') return '—';
  return status.trim();
}

function displayAuditValue(value) {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '—';
  if (typeof value === 'string') return value.trim() === '' ? '—' : value.trim();
  return '—';
}

function readAuditRow(row) {
  const safeRow = row && typeof row === 'object' ? row : {};
  const before =
    safeRow.before && typeof safeRow.before === 'object' && !Array.isArray(safeRow.before)
      ? safeRow.before
      : {};
  const after =
    safeRow.after && typeof safeRow.after === 'object' && !Array.isArray(safeRow.after)
      ? safeRow.after
      : {};
  let actionStep = '';
  if (typeof safeRow.action === 'string') {
    actionStep = safeRow.action.startsWith('deployment_')
      ? safeRow.action.slice('deployment_'.length)
      : safeRow.action;
  }
  const step =
    typeof after.step === 'string' && after.step.trim() !== '' ? after.step : actionStep;
  const toStatusRaw =
    after.to_status !== undefined && after.to_status !== null
      ? after.to_status
      : after.observed_status;
  const toVersionRaw =
    after.to_app_version !== undefined && after.to_app_version !== null
      ? after.to_app_version
      : after.observed_app_version;
  return {
    step: deploymentStepLabel(step),
    status: auditStatusLabel(after.status),
    entityId: displayAuditValue(safeRow.entity_id),
    fromStatus: displayAuditValue(before.from_status),
    fromVersion: displayAuditValue(before.from_app_version),
    toStatus: displayAuditValue(toStatusRaw),
    toVersion: displayAuditValue(toVersionRaw),
    callCount: displayAuditValue(after.current_call_count),
    errorCode: displayAuditValue(after.error_code),
    createdAt: safeRow.created_at,
  };
}

function versionOptionLabel(option) {
  const catalog =
    option.catalog_version === null || option.catalog_version === undefined
      ? '—'
      : option.catalog_version;
  const hook = option.hook_mode ? modeLabel(option.hook_mode) : 'Unknown';
  const created = option.created_at ? formatIst(option.created_at) : '—';
  return `Version ${option.app_version} · catalog ${catalog} · ${hook} hook · ${created}`;
}

function WaveIcon({ size = 16 }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 10v4M6 6v12M10 3v18M14 8v8M18 5v14M22 10v4" />
    </svg>
  );
}

export default function AgentPage() {
  const { client, profile, status } = useDashboardSession();
  const [settings, setSettings] = useState(null);
  const [agents, setAgents] = useState([]);
  const [agentVersions, setAgentVersions] = useState([]);
  const [publications, setPublications] = useState([]);
  const [auditRows, setAuditRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [syncState, setSyncState] = useState(null);
  const [actionBusy, setActionBusy] = useState('');
  const [startHookMode, setStartHookMode] = useState('off');
  const [ticketToolMode, setTicketToolMode] = useState('on');
  const [savingModes, setSavingModes] = useState(false);
  const [pauseConfirm, setPauseConfirm] = useState(false);
  const [resumeConfirm, setResumeConfirm] = useState(false);
  const [releaseTarget, setReleaseTarget] = useState('');
  const [releaseStrategy, setReleaseStrategy] = useState('pause_resume');
  const [releaseConfirm, setReleaseConfirm] = useState(false);
  const [releaseSaving, setReleaseSaving] = useState(false);
  const [rollbackTarget, setRollbackTarget] = useState('');
  const [rollbackStrategy, setRollbackStrategy] = useState('pause_resume');
  const [rollbackConfirm, setRollbackConfirm] = useState(false);
  const [rollbackSaving, setRollbackSaving] = useState(false);
  const requestSeqRef = useRef(0);
  const loadedRef = useRef(false);
  const autoSyncRef = useRef('');
  const [agentTab, setAgentTab] = useState('overview');
  const [pauseModalOpen, setPauseModalOpen] = useState(false);
  const pauseModalRef = useRef(null);
  const pauseButtonRef = useRef(null);

  const manageModes = canManage(profile?.role, 'manageAgentModes');
  const manageRelease = canManage(profile?.role, 'manageRelease');
  const managePublish = canManage(profile?.role, 'publishKnowledge');

  const load = useCallback(async () => {
    if (!client || status !== 'active') return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    const initial = !loadedRef.current;
    if (initial) {
      setLoading(true);
    }
    setError(null);
    try {
      const settingsQuery = client
        .from('settings')
        .select(
          'deployment_id, deployment_status, deployment_app_version, deployment_synced_at, active_version_patch_verified, catalog_version, published_catalog_version, start_hook_mode, ticket_tool_mode, sarvam_org_id, sarvam_workspace_id',
        )
        .eq('id', 1)
        .maybeSingle();
      const agentsQuery = client
        .from('agents')
        .select('id, sarvam_app_id, name, app_version')
        .order('sarvam_app_id', { ascending: true })
        .limit(10);
      const versionsQuery = client
        .from('agent_versions')
        .select('app_version, catalog_version, hook_mode, note, changed_by, created_at')
        .order('created_at', { ascending: false })
        .limit(50);
      // Load all publication rows so staging-tested status for an older target
      // version is not truncated to the latest 10.
      const publicationsQuery = canManage(profile?.role, 'manageRelease')
        ? client
            .from('knowledge_publications')
            .select(
              'id, catalog_version, applied_agent_version, applied_app_id, applied_at, staging_tested_at, note, created_at',
            )
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [], error: null });
      const auditQuery = canManage(profile?.role, 'manageRelease')
        ? client
            .from('audit_log')
            .select('action, entity_id, before, after, created_at')
            .like('action', 'deployment_%')
            .order('created_at', { ascending: false })
            .limit(30)
        : Promise.resolve({ data: [], error: null });

      const [settingsRes, agentsRes, versionsRes, publicationsRes, auditRes] =
        await Promise.all([
          settingsQuery,
          agentsQuery,
          versionsQuery,
          publicationsQuery,
          auditQuery,
        ]);
      if (seq !== requestSeqRef.current) return;
      if (
        settingsRes?.error ||
        agentsRes?.error ||
        versionsRes?.error ||
        publicationsRes?.error ||
        auditRes?.error
      ) {
        throw new Error('load_failed');
      }
      const nextSettings =
        settingsRes?.data && typeof settingsRes.data === 'object' ? settingsRes.data : {};
      setSettings(nextSettings);
      setAgents(Array.isArray(agentsRes?.data) ? agentsRes.data : []);
      setAgentVersions(Array.isArray(versionsRes?.data) ? versionsRes.data : []);
      setPublications(Array.isArray(publicationsRes?.data) ? publicationsRes.data : []);
      setAuditRows(Array.isArray(auditRes?.data) ? auditRes.data : []);
      setStartHookMode(
        nextSettings.start_hook_mode === 'lite' || nextSettings.start_hook_mode === 'full'
          ? nextSettings.start_hook_mode
          : 'off',
      );
      setTicketToolMode(nextSettings.ticket_tool_mode === 'lite' ? 'lite' : 'on');
      loadedRef.current = true;
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      if (!loadedRef.current) {
        setSettings(null);
        setAgents([]);
        setAgentVersions([]);
        setPublications([]);
        setAuditRows([]);
        setLoading(false);
        setError('Could not load the agent screen. Try again.');
      }
    }
  }, [client, profile?.role, status]);

  const runSync = useCallback(
    async (options = {}) => {
      if (!client || status !== 'active') return;
      const manual = Boolean(options && options.manual);
      if (manual && !canManage(profile?.role, 'manageRelease')) {
        setActionError(safeErrorMessage('forbidden'));
        return;
      }
      if (manual) {
        setActionBusy('sync');
        setNotice('');
        setActionError('');
      }
      try {
        const result = await invokeDashboardFunction(client, 'deployment-sync', {});
        if (result && result.ok) {
          const data = result.data && typeof result.data === 'object' ? result.data : {};
          const deployment =
            data.deployment && typeof data.deployment === 'object' ? data.deployment : {};
          const count =
            typeof data.current_call_count === 'number' ? data.current_call_count : null;
          setSyncState({
            configured: data.configured !== false,
            status: typeof deployment.status === 'string' ? deployment.status : null,
            appVersion:
              deployment.app_version !== null && deployment.app_version !== undefined
                ? deployment.app_version
                : null,
            currentCallCount: count,
            syncedAt:
              data.deployment_synced_at !== null && data.deployment_synced_at !== undefined
                ? data.deployment_synced_at
                : null,
          });
          if (manual) {
            if (data.configured === false) {
              setNotice('Deployment is not configured yet; no provider status was fetched.');
            } else {
              setNotice('Deployment status refreshed.');
            }
          }
          await load();
        } else {
          setActionError(safeErrorMessage(resultErrorCode(result)));
          await load();
        }
      } catch {
        setActionError(safeErrorMessage(''));
      } finally {
        if (manual) setActionBusy('');
      }
    },
    [client, load, profile?.role, status],
  );

  useEffect(() => {
    if (status === 'active' && client) {
      load();
    }
  }, [status, client, load]);

  useEffect(() => {
    if (status !== 'active' || !client || !profile) return;
    if (!canManage(profile.role, 'manageRelease')) return;
    const key = typeof profile.id === 'string' ? profile.id : 'manager';
    if (autoSyncRef.current === key) return;
    autoSyncRef.current = key;
    runSync({ manual: false });
  }, [status, client, profile, runSync]);

  useEffect(() => {
    if (!pauseModalOpen) return undefined;
    const timer = setTimeout(() => {
      const first = pauseModalRef.current?.querySelector(
        'button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (first && typeof first.focus === 'function') first.focus();
    }, 20);
    return () => clearTimeout(timer);
  }, [pauseModalOpen]);

  useEffect(() => {
    return () => {
      requestSeqRef.current += 1;
    };
  }, []);

  const handleModesSave = async (event) => {
    event.preventDefault();
    if (savingModes || actionBusy !== '') return;
    if (!canManage(profile?.role, 'manageAgentModes')) {
      setActionError(safeErrorMessage('forbidden'));
      return;
    }
    setNotice('');
    setActionError('');
    const body = buildAgentModesBody({ startHookMode, ticketToolMode });
    if (!body) {
      setActionError('Choose a valid start-hook mode and ticket-tool mode.');
      return;
    }
    setSavingModes(true);
    try {
      const result = await invokeDashboardFunction(client, 'agent-modes', body);
      if (result && result.ok) {
        setNotice(
          'Agent mode switches saved in settings. The live-call endpoint still reads START_HOOK_MODE and TICKET_TOOL_MODE from Edge secrets — the operator aligns them, and the change applies on the next call.',
        );
        await load();
      } else {
        setActionError(safeErrorMessage(resultErrorCode(result)));
      }
    } catch {
      setActionError(safeErrorMessage(''));
    } finally {
      setSavingModes(false);
    }
  };

  const handlePause = async () => {
    if (!client || actionBusy !== '') return;
    if (!canManage(profile?.role, 'manageRelease')) {
      setActionError(safeErrorMessage('forbidden'));
      return;
    }
    if (!pauseConfirm) {
      setActionError('Confirm the pause action before continuing.');
      return;
    }
    setActionBusy('pause');
    setNotice('');
    setActionError('');
    try {
      const result = await invokeDashboardFunction(client, 'deployment-pause', {});
      if (result && result.ok) {
        const data = result.data && typeof result.data === 'object' ? result.data : {};
        const deployment =
          data.deployment && typeof data.deployment === 'object' ? data.deployment : {};
        const observed =
          typeof deployment.status === 'string' && deployment.status.trim() !== ''
            ? deploymentStatusLabel(deployment.status)
            : 'Unknown';
        const count =
          typeof data.current_call_count === 'number' ? data.current_call_count : null;
        if (count !== null) {
          setSyncState((prev) => ({ ...(prev || {}), currentCallCount: count }));
        }
        setPauseConfirm(false);
        setNotice(
          `Deployment pause succeeded. Observed status: ${observed}. ${currentCallCountLabel(count)}`,
        );
        await load();
      } else {
        setActionError(safeErrorMessage(resultErrorCode(result)));
        await load();
      }
    } catch {
      setActionError(safeErrorMessage(''));
    } finally {
      setActionBusy('');
    }
  };

  const handleResume = async () => {
    if (!client || actionBusy !== '') return;
    if (!canManage(profile?.role, 'manageRelease')) {
      setActionError(safeErrorMessage('forbidden'));
      return;
    }
    if (!resumeConfirm) {
      setActionError('Confirm the resume action before continuing.');
      return;
    }
    setActionBusy('resume');
    setNotice('');
    setActionError('');
    try {
      const result = await invokeDashboardFunction(client, 'deployment-resume', {});
      if (result && result.ok) {
        const data = result.data && typeof result.data === 'object' ? result.data : {};
        const deployment =
          data.deployment && typeof data.deployment === 'object' ? data.deployment : {};
        const observed =
          typeof deployment.status === 'string' && deployment.status.trim() !== ''
            ? deploymentStatusLabel(deployment.status)
            : 'Unknown';
        const count =
          typeof data.current_call_count === 'number' ? data.current_call_count : null;
        if (count !== null) {
          setSyncState((prev) => ({ ...(prev || {}), currentCallCount: count }));
        }
        setResumeConfirm(false);
        setNotice(
          `Deployment resume succeeded. Observed status: ${observed}. ${currentCallCountLabel(count)}`,
        );
        await load();
      } else {
        setActionError(safeErrorMessage(resultErrorCode(result)));
        await load();
      }
    } catch {
      setActionError(safeErrorMessage(''));
    } finally {
      setActionBusy('');
    }
  };

  const handleReleaseSubmit = async (event) => {
    event.preventDefault();
    if (releaseSaving) return;
    if (!canManage(profile?.role, 'manageRelease')) {
      setActionError(safeErrorMessage('forbidden'));
      return;
    }
    setNotice('');
    setActionError('');
    const targetVersion = parseVersion(releaseTarget);
    const currentAppVersion =
      settings && settings.deployment_app_version !== null && settings.deployment_app_version !== undefined
        ? settings.deployment_app_version
        : null;
    const activePatchVerified = settings ? settings.active_version_patch_verified === true : false;
    const stagingTested = stagingTestedForVersion(publications, targetVersion);
    const validation = validateReleaseForm({
      action: 'release',
      targetVersion,
      strategy: releaseStrategy,
      confirm: releaseConfirm,
      activePatchVerified,
      stagingTested,
      currentAppVersion,
    });
    if (!validation.ok) {
      setActionError(validation.errors.join(' '));
      return;
    }
    const body = buildReleaseBody(validation.value);
    setReleaseSaving(true);
    try {
      const result = await invokeDashboardFunction(client, 'deployment-release', body);
      if (result && result.ok) {
        const data = result.data && typeof result.data === 'object' ? result.data : {};
        const from =
          data.from_app_version !== null && data.from_app_version !== undefined
            ? data.from_app_version
            : 'Unknown';
        const to =
          data.to_app_version !== null && data.to_app_version !== undefined
            ? data.to_app_version
            : 'Unknown';
        const count =
          typeof data.current_call_count === 'number' ? data.current_call_count : null;
        if (count !== null) {
          setSyncState((prev) => ({ ...(prev || {}), currentCallCount: count }));
        }
        setReleaseConfirm(false);
        setReleaseTarget('');
        setNotice(
          `Release succeeded: version ${from} → ${to}. ${currentCallCountLabel(count)}`,
        );
        await load();
      } else {
        setActionError(safeErrorMessage(resultErrorCode(result)));
        await load();
      }
    } catch {
      setActionError(safeErrorMessage(''));
    } finally {
      setReleaseSaving(false);
    }
  };

  const handleRollbackSubmit = async (event) => {
    event.preventDefault();
    if (rollbackSaving) return;
    if (!canManage(profile?.role, 'manageRelease')) {
      setActionError(safeErrorMessage('forbidden'));
      return;
    }
    setNotice('');
    setActionError('');
    const targetVersion = parseVersion(rollbackTarget);
    const currentAppVersion =
      settings && settings.deployment_app_version !== null && settings.deployment_app_version !== undefined
        ? settings.deployment_app_version
        : null;
    const activePatchVerified = settings ? settings.active_version_patch_verified === true : false;
    const stagingTested = stagingTestedForVersion(publications, targetVersion);
    const validation = validateReleaseForm({
      action: 'rollback',
      targetVersion,
      strategy: rollbackStrategy,
      confirm: rollbackConfirm,
      activePatchVerified,
      stagingTested,
      currentAppVersion,
    });
    if (!validation.ok) {
      setActionError(validation.errors.join(' '));
      return;
    }
    const body = buildRollbackBody(validation.value);
    setRollbackSaving(true);
    try {
      const result = await invokeDashboardFunction(client, 'deployment-release', body);
      if (result && result.ok) {
        const data = result.data && typeof result.data === 'object' ? result.data : {};
        const from =
          data.from_app_version !== null && data.from_app_version !== undefined
            ? data.from_app_version
            : 'Unknown';
        const to =
          data.to_app_version !== null && data.to_app_version !== undefined
            ? data.to_app_version
            : 'Unknown';
        const count =
          typeof data.current_call_count === 'number' ? data.current_call_count : null;
        if (count !== null) {
          setSyncState((prev) => ({ ...(prev || {}), currentCallCount: count }));
        }
        setRollbackConfirm(false);
        setRollbackTarget('');
        setNotice(
          `Rollback succeeded: version ${from} → ${to}. ${currentCallCountLabel(count)}`,
        );
        await load();
      } else {
        setActionError(safeErrorMessage(resultErrorCode(result)));
        await load();
      }
    } catch {
      setActionError(safeErrorMessage(''));
    } finally {
      setRollbackSaving(false);
    }
  };

  if (status !== 'active') {
    return (
      <main className="page">
        <p role="status" aria-live="polite">
          Checking session…
        </p>
      </main>
    );
  }

  const configured = deploymentConfigured(settings);
  const deploymentStatusText = configured
    ? deploymentStatusLabel(settings.deployment_status)
    : 'Not configured';
  const versionInUseText =
    configured &&
    settings &&
    settings.deployment_app_version !== null &&
    settings.deployment_app_version !== undefined
      ? String(settings.deployment_app_version)
      : 'Unknown';
  const lastSyncText =
    configured &&
    settings &&
    settings.deployment_synced_at !== null &&
    settings.deployment_synced_at !== undefined
      ? formatIst(settings.deployment_synced_at)
      : 'Not synced';
  const callCountLabel = currentCallCountLabel(
    syncState ? syncState.currentCallCount : null,
  );
  const knowledgeState = outOfDateState(
    settings ? settings.catalog_version ?? null : null,
    settings ? settings.published_catalog_version ?? null : null,
  );
  const catalogVersionText =
    settings && settings.catalog_version !== null && settings.catalog_version !== undefined
      ? String(settings.catalog_version)
      : '—';
  const publishedVersionText =
    settings &&
    settings.published_catalog_version !== null &&
    settings.published_catalog_version !== undefined
      ? String(settings.published_catalog_version)
      : 'Not published';
  const latestPublication = publications.length > 0 ? publications[0] : null;
  const latestStagingTestedPublication =
    publications.find((entry) => entry && isStagingTested(entry)) || null;
  const releaseVersionOptions = uniqueVersionOptions(agentVersions);
  const currentAppVersion =
    settings && settings.deployment_app_version !== null && settings.deployment_app_version !== undefined
      ? settings.deployment_app_version
      : null;
  const rollbackVersions = versionsForRollback(agentVersions, currentAppVersion);
  const activePatchVerified = settings ? settings.active_version_patch_verified === true : false;
  const releaseTargetVersion = parseVersion(releaseTarget);
  const releaseStagingTested = stagingTestedForVersion(publications, releaseTargetVersion);
  const rollbackTargetVersion = parseVersion(rollbackTarget);
  const rollbackStagingTested = stagingTestedForVersion(publications, rollbackTargetVersion);

  const closePauseModal = () => {
    setPauseModalOpen(false);
    const opener = pauseButtonRef.current;
    if (opener && typeof opener.focus === 'function') opener.focus();
  };

  const trapPauseFocus = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePauseModal();
      return;
    }
    if (event.key !== 'Tab') return;
    const root = event.currentTarget;
    const nodes = Array.from(
      root.querySelectorAll(
        'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (nodes.length === 0) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && event.target === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && event.target === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <main className="page">
      <header className="page-head">
        <div className="page-head-row">
          <div>
            <p className="eyebrow">Deployment controls</p>
            <h1>AI receptionist</h1>
          </div>
          <div className="row">
            {profile ? (
              <span className="role-badge">
                {profile.role === 'viewer' ? 'Viewer · read-only' : profile.role}
              </span>
            ) : null}
            {configured ? (
              <span className="pill pill-open">Configured</span>
            ) : (
              <span className="pill pill-warm">Not configured</span>
            )}
          </div>
        </div>
        <p className="page-subtitle">
          Manage knowledge, behaviour, deployment and version history.
        </p>
        <p className="muted small">Times shown in IST</p>
      </header>

      {notice ? (
        <p className="notice notice-ok" role="status" aria-live="polite">
          {notice}
        </p>
      ) : null}
      {actionError ? (
        <p className="notice notice-error" role="alert">
          {actionError}
        </p>
      ) : null}

      {loading ? (
        <p role="status" aria-live="polite">
          Loading agent screen…
        </p>
      ) : error ? (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn" onClick={() => load()}>
            Retry
          </button>
        </div>
      ) : (
        <div className="stack">
          <div className="tabs-row" role="tablist" aria-label="Agent sections">
            {[
              ['overview', 'Overview'],
              ['knowledge', 'Knowledge'],
              ['behaviour', 'Behaviour'],
              ['versions', 'Versions'],
              ['advanced', 'Advanced'],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={agentTab === key}
                className={agentTab === key ? 'tab-btn is-active' : 'tab-btn'}
                onClick={() => setAgentTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid-main agent-top-grid">
            <section className="card panel agent-hero" aria-label="Agent overview">
              <div className="branch-card__head">
                <div>
                  <div className="agent-hero__title">
                    <span className="icon-box indigo" aria-hidden="true">
                      <WaveIcon size={20} />
                    </span>
                    <span>
                      Inbound receptionist
                      {configured ? (
                        <span className="badge badge--green">
                          {deploymentStatusText}
                        </span>
                      ) : (
                        <span className="badge badge--amber">Not configured</span>
                      )}
                    </span>
                  </div>
                  <p className="card__sub">
                    Manage the AI assistant answering your business calls.
                  </p>
                </div>
                <div className="row">
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => setAgentTab('versions')}
                  >
                    Manage release
                  </button>
                </div>
              </div>
              <div className="agent-meta-grid">
                <div>
                  <div className="agent-meta__k">Agent version</div>
                  <div className="agent-meta__v">{versionInUseText}</div>
                </div>
                <div>
                  <div className="agent-meta__k">Live catalog</div>
                  <div className="agent-meta__v">{publishedVersionText}</div>
                </div>
                <div>
                  <div className="agent-meta__k">Last sync</div>
                  <div className="agent-meta__v">{lastSyncText}</div>
                </div>
                <div>
                  <div className="agent-meta__k">Deployment status</div>
                  <div className="agent-meta__v">{deploymentStatusText}</div>
                </div>
              </div>
            </section>

            <section className="agent-card agent-page-card" aria-label="AI receptionist summary">
              <div>
                <div className="panel-head">
                  <div className="panel-title agent-card__title">
                    <WaveIcon size={16} /> AI receptionist
                  </div>
                </div>
                <div className="agent-status">
                  <span
                    className={
                      configured && settings && settings.deployment_status === 'active'
                        ? 'dot'
                        : configured && settings && settings.deployment_status === 'paused'
                          ? 'dot dot--warning'
                          : 'dot dot--muted'
                    }
                    aria-hidden="true"
                  />
                  {configured ? deploymentStatusText : 'Not configured'}
                </div>
              </div>
              <div className="wave" aria-hidden="true">
                {[8, 14, 10, 18, 26, 16, 12, 22, 32, 20, 14, 24, 38, 28, 16, 22, 34, 24, 14, 18, 10, 8].map(
                  (height, index, list) => (
                    <span
                      key={`agent-wave-${index}`}
                      style={{
                        height: `${height}px`,
                        opacity: 0.35 + 0.55 * Math.sin((Math.PI * index) / list.length),
                      }}
                    />
                  ),
                )}
              </div>
              <div className="agent-card__meta">
                <b>Sarvam · Vobiz</b>
                <span>
                  Version {versionInUseText} · Knowledge {publishedVersionText}
                </span>
              </div>
              <div className="between agent-info">
                <span>Last sync</span>
                <span>{lastSyncText}</span>
              </div>
            </section>
          </div>

          <section className="card stack" aria-labelledby="deployment-status-heading" hidden={agentTab !== 'overview'}>
            <div className="card-head">
              <div>
                <h2 id="deployment-status-heading" className="section-title">
                  Deployment status
                </h2>
                <p className="muted small">
                  The single Sarvam deployment for this dashboard. Status and version come from
                  saved settings after a sync.
                </p>
              </div>
            </div>
            <dl className="detail-grid">
              <div className="detail-row">
                <dt className="detail-label">Deployment status</dt>
                <dd className="detail-value">{deploymentStatusText}</dd>
              </div>
              <div className="detail-row">
                <dt className="detail-label">Version in use</dt>
                <dd className="detail-value">{versionInUseText}</dd>
              </div>
              <div className="detail-row">
                <dt className="detail-label">Last sync</dt>
                <dd className="detail-value">{lastSyncText}</dd>
              </div>
              <div className="detail-row">
                <dt className="detail-label">Current call count</dt>
                <dd className="detail-value">{callCountLabel}</dd>
              </div>
            </dl>
            {!configured ? (
              <p className="notice notice-warn" role="status">
                Deployment is not configured yet. The Sarvam org, workspace and deployment IDs are
                missing from settings, so status cannot be synced and no provider values are shown.
              </p>
            ) : null}
            {manageRelease ? (
              <div className="stack">
                <div className="form-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => runSync({ manual: true })}
                    disabled={actionBusy !== ''}
                  >
                    {actionBusy === 'sync' ? 'Syncing…' : 'Sync deployment status'}
                  </button>
                </div>
                <div className="stack">
                  <div className="checkbox-row">
                    <input
                      id="pause-confirm"
                      type="checkbox"
                      checked={pauseConfirm}
                      onChange={(event) => setPauseConfirm(event.target.checked)}
                    />
                    <label htmlFor="pause-confirm">
                      I confirm I want to pause the live deployment
                    </label>
                  </div>
                  <div className="form-actions">
                    <button
                      ref={pauseButtonRef}
                      type="button"
                      className="btn"
                      aria-haspopup="dialog"
                      onClick={() => setPauseModalOpen(true)}
                      disabled={actionBusy !== '' || !pauseConfirm || !configured}
                    >
                      {actionBusy === 'pause' ? 'Pausing…' : 'Pause'}
                    </button>
                  </div>
                </div>
                <div className="stack">
                  <div className="checkbox-row">
                    <input
                      id="resume-confirm"
                      type="checkbox"
                      checked={resumeConfirm}
                      onChange={(event) => setResumeConfirm(event.target.checked)}
                    />
                    <label htmlFor="resume-confirm">
                      I confirm I want to resume the live deployment
                    </label>
                  </div>
                  <div className="form-actions">
                    <button
                      type="button"
                      className="btn"
                      onClick={handleResume}
                      disabled={actionBusy !== '' || !resumeConfirm || !configured}
                    >
                      {actionBusy === 'resume' ? 'Resuming…' : 'Resume'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <p className="muted">
                Only admins and managers can sync, pause or resume the deployment.
              </p>
            )}
          </section>

          <section className="card stack" aria-labelledby="knowledge-versions-heading" hidden={agentTab !== 'knowledge'}>
            <div className="card-head">
              <div>
                <h2 id="knowledge-versions-heading" className="section-title">
                  Knowledge versions
                </h2>
                <p className="muted small">
                  The catalog version compared with the version published to the agent.
                </p>
              </div>
            </div>
            <dl className="detail-grid">
              <div className="detail-row">
                <dt className="detail-label">Catalog version</dt>
                <dd className="detail-value">{catalogVersionText}</dd>
              </div>
              <div className="detail-row">
                <dt className="detail-label">Published knowledge version</dt>
                <dd className="detail-value">{publishedVersionText}</dd>
              </div>
            </dl>
            {knowledgeState.outOfDate ? (
              <div className="notice notice-warn stack" role="status">
                <p className="notice-copy">
                  {knowledgeState.message || 'Agent knowledge is out of date'} — catalog version{' '}
                  {catalogVersionText}, published version {publishedVersionText}.
                </p>
                {managePublish ? (
                  <div>
                    <Link className="btn btn-primary" href="/publish">
                      Publish to agent
                    </Link>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="notice notice-ok" role="status">
                Agent knowledge is up to date at catalog version {catalogVersionText}.
              </p>
            )}
            {manageRelease ? (
              <div className="stack">
                <h3 className="section-heading">Latest publication</h3>
                {latestPublication ? (
                  <dl className="detail-grid">
                    <div className="detail-row">
                      <dt className="detail-label">Catalog version</dt>
                      <dd className="detail-value">
                        {latestPublication.catalog_version ?? '—'}
                      </dd>
                    </div>
                    <div className="detail-row">
                      <dt className="detail-label">Applied agent version</dt>
                      <dd className="detail-value">
                        {latestPublication.applied_agent_version ?? 'Not recorded'}
                      </dd>
                    </div>
                    <div className="detail-row">
                      <dt className="detail-label">Applied at</dt>
                      <dd className="detail-value">
                        {latestPublication.applied_at
                          ? formatIst(latestPublication.applied_at)
                          : 'Not recorded'}
                      </dd>
                    </div>
                    <div className="detail-row">
                      <dt className="detail-label">Staging tested</dt>
                      <dd className="detail-value">
                        {isStagingTested(latestPublication)
                          ? formatIst(latestPublication.staging_tested_at)
                          : 'Not recorded'}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="muted">No knowledge publications recorded yet.</p>
                )}
              </div>
            ) : null}
          </section>

          <section className="card stack" aria-labelledby="switches-heading" hidden={agentTab !== 'behaviour'}>
            <div className="card-head">
              <div>
                <h2 id="switches-heading" className="section-title">
                  Switches
                </h2>
                <p className="muted small">
                  Start-hook and ticket-tool modes recorded in settings.
                </p>
              </div>
            </div>
            <dl className="detail-grid">
              <div className="detail-row">
                <dt className="detail-label">Start hook mode</dt>
                <dd className="detail-value">
                  {modeLabel(settings ? settings.start_hook_mode : '')}
                </dd>
              </div>
              <div className="detail-row">
                <dt className="detail-label">Ticket tool mode</dt>
                <dd className="detail-value">
                  {modeLabel(settings ? settings.ticket_tool_mode : '')}
                </dd>
              </div>
            </dl>
            <p className="muted small">
              Lite and endpoint modes are recorded in settings; the live-call endpoint reads
              START_HOOK_MODE and TICKET_TOOL_MODE from Edge secrets (the operator aligns them;
              a change applies on the next call). Attaching or removing the hook or tool in the
              agent itself is a committed agent version plus a guarded release (LIVE-07).
            </p>
            {manageModes ? (
              <form className="stack" onSubmit={handleModesSave}>
                <div className="form-grid">
                  <div className="field">
                    <label className="label" htmlFor="start-hook-mode">
                      Start hook mode
                    </label>
                    <select
                      id="start-hook-mode"
                      className="select"
                      value={startHookMode}
                      onChange={(event) => setStartHookMode(event.target.value)}
                    >
                      {START_HOOK_MODES.map((mode) => (
                        <option key={mode} value={mode}>
                          {modeLabel(mode)} ({mode})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="ticket-tool-mode">
                      Ticket tool mode
                    </label>
                    <select
                      id="ticket-tool-mode"
                      className="select"
                      value={ticketToolMode}
                      onChange={(event) => setTicketToolMode(event.target.value)}
                    >
                      {TICKET_TOOL_MODES.map((mode) => (
                        <option key={mode} value={mode}>
                          {modeLabel(mode)} ({mode})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="form-actions">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={savingModes || actionBusy !== ''}
                  >
                    {savingModes ? 'Saving…' : 'Save switches'}
                  </button>
                </div>
              </form>
            ) : (
              <p className="muted">
                Only admins and managers can change the switches; this view is read-only.
              </p>
            )}
          </section>

          <section className="card stack" aria-labelledby="agent-variables-heading" hidden={agentTab !== 'advanced'}>
            <div className="card-head">
              <div>
                <h2 id="agent-variables-heading" className="section-title">
                  Agent records and output variables
                </h2>
                <p className="muted small">
                  Recorded agent records, committed version history and the output variable names
                  the agent emits.
                </p>
              </div>
            </div>
            <h3 className="section-heading">Agents</h3>
            {agents.length === 0 ? (
              <p className="muted">No agent records yet.</p>
            ) : (
              <div className="table-wrap" tabIndex={0} aria-label="Scrollable agent records table">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Sarvam app ID</th>
                      <th scope="col">Name</th>
                      <th scope="col">App version</th>
                    </tr>
                  </thead>
                  <tbody>
                    {agents.map((agent, index) => (
                      <tr key={agent.id || `${agent.sarvam_app_id || 'agent'}-${index}`}>
                        <td className="mono">{agent.sarvam_app_id || '—'}</td>
                        <td>{agent.name || '—'}</td>
                        <td>{agent.app_version ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <h3 className="section-heading">Recorded agent versions</h3>
            {agentVersions.length === 0 ? (
              <p className="muted">No agent versions recorded yet.</p>
            ) : (
              <div className="table-wrap" tabIndex={0} aria-label="Scrollable agent versions table">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">App version</th>
                      <th scope="col">Catalog version</th>
                      <th scope="col">Hook mode</th>
                      <th scope="col">Note</th>
                      <th scope="col">Recorded</th>
                    </tr>
                  </thead>
                  <tbody>
                    {agentVersions.map((entry, index) => (
                      <tr key={`${entry.app_version ?? 'version'}-${entry.created_at || index}-${index}`}>
                        <td>{entry.app_version ?? '—'}</td>
                        <td>{entry.catalog_version ?? '—'}</td>
                        <td>{entry.hook_mode ? modeLabel(entry.hook_mode) : '—'}</td>
                        <td>{entry.note || '—'}</td>
                        <td>{entry.created_at ? formatIst(entry.created_at) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <h3 className="section-heading">
              Output variables ({AGENT_OUTPUT_VARIABLE_NAMES.length})
            </h3>
            <div className="row wrap" aria-label="Agent output variables">
              {AGENT_OUTPUT_VARIABLE_NAMES.map((name) => (
                <span key={name} className="pill mono">
                  {name}
                </span>
              ))}
            </div>
          </section>

          {manageRelease ? (
            <>
              <section className="card stack" aria-labelledby="guarded-release-heading" hidden={agentTab !== 'versions'}>
                <div className="card-head">
                  <div>
                    <h2 id="guarded-release-heading" className="section-title">
                      Guarded release
                    </h2>
                    <p className="muted small">
                      Release a recorded, staging-tested agent version in a quiet hour. The server
                      re-checks every guard and logs each step.
                    </p>
                  </div>
                </div>
                <dl className="detail-grid">
                  <div className="detail-row">
                    <dt className="detail-label">Current call count</dt>
                    <dd className="detail-value">{callCountLabel}</dd>
                  </div>
                  <div className="detail-row">
                    <dt className="detail-label">Version in use</dt>
                    <dd className="detail-value">{versionInUseText}</dd>
                  </div>
                </dl>
                <div className="form-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => runSync({ manual: true })}
                    disabled={actionBusy !== ''}
                  >
                    {actionBusy === 'sync' ? 'Refreshing…' : 'Refresh status'}
                  </button>
                </div>
                <p className="muted small">
                  {latestPublication
                    ? `Latest publication: catalog version ${
                        latestPublication.catalog_version ?? '—'
                      }; applied agent version ${
                        latestPublication.applied_agent_version ?? 'Not recorded'
                      }; staging tested: ${
                        isStagingTested(latestPublication)
                          ? formatIst(latestPublication.staging_tested_at)
                          : 'Not recorded'
                      }.`
                    : 'No knowledge publication recorded yet.'}
                </p>
                <p className="muted small">
                  {latestStagingTestedPublication
                    ? `Latest staging-tested publication: catalog version ${
                        latestStagingTestedPublication.catalog_version ?? '—'
                      }, applied agent version ${
                        latestStagingTestedPublication.applied_agent_version ?? 'Not recorded'
                      }, tested ${formatIst(latestStagingTestedPublication.staging_tested_at)}.`
                    : 'No staging-tested publication recorded yet.'}
                </p>
                {!configured ? (
                  <p className="notice notice-warn" role="status">
                    Deployment is not configured yet; release is unavailable until settings hold
                    the Sarvam org, workspace and deployment IDs.
                  </p>
                ) : null}
                <form className="stack" onSubmit={handleReleaseSubmit}>
                  <div className="form-grid">
                    <div className="field">
                      <label className="label" htmlFor="release-target">
                        Target version
                      </label>
                      <select
                        id="release-target"
                        className="select"
                        value={releaseTarget}
                        onChange={(event) => setReleaseTarget(event.target.value)}
                      >
                        <option value="">Choose a recorded version</option>
                        {releaseVersionOptions.map((option) => (
                          <option key={option.app_version} value={String(option.app_version)}>
                            {versionOptionLabel(option)}
                          </option>
                        ))}
                      </select>
                      {releaseVersionOptions.length === 0 ? (
                        <p className="field-hint">
                          No recorded agent versions yet — record an applied version on{' '}
                          <Link href="/publish">Publish</Link> before releasing.
                        </p>
                      ) : null}
                    </div>
                    <div className="field">
                      <label className="label" htmlFor="release-strategy">
                        Release strategy
                      </label>
                      <select
                        id="release-strategy"
                        className="select"
                        value={releaseStrategy}
                        onChange={(event) => setReleaseStrategy(event.target.value)}
                      >
                        <option value="pause_resume">
                          Pause → update → resume (safe default)
                        </option>
                        {activePatchVerified ? (
                          <option value="active_patch">Active PATCH (operator verified)</option>
                        ) : null}
                      </select>
                      {!activePatchVerified ? (
                        <p className="field-hint">
                          Active PATCH not verified — pause → update → resume only.
                        </p>
                      ) : (
                        <p className="field-hint">
                          Active PATCH is available because the operator recorded
                          active_version_patch_verified; this is a procedural operator-only gate.
                        </p>
                      )}
                    </div>
                  </div>
                  <p className="field-hint">
                    active_patch is a procedural operator-only gate recorded in settings
                    (active_version_patch_verified, default off); the safe default is pause →
                    update → resume.
                  </p>
                  <p className="field-hint">
                    {releaseTargetVersion === null
                      ? 'Choose a target version to check its staging test.'
                      : releaseStagingTested
                        ? 'Staging tested for the selected target version: Yes — a recorded publication with this applied agent version has a staging test.'
                        : 'Staging tested for the selected target version: No — mark this version staging tested on Publish before release.'}
                  </p>
                  <div className="checkbox-row">
                    <input
                      id="release-confirm"
                      type="checkbox"
                      checked={releaseConfirm}
                      onChange={(event) => setReleaseConfirm(event.target.checked)}
                    />
                    <label htmlFor="release-confirm">
                      I confirm this is a quiet hour and this version was tested on staging
                    </label>
                  </div>
                  <div className="form-actions">
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={releaseSaving || actionBusy !== '' || !configured}
                    >
                      {releaseSaving ? 'Releasing…' : 'Release version'}
                    </button>
                  </div>
                </form>
              </section>

              <section className="card stack" aria-labelledby="rollback-heading" hidden={agentTab !== 'versions'}>
                <div className="card-head">
                  <div>
                    <h2 id="rollback-heading" className="section-title">
                      Rollback
                    </h2>
                    <p className="muted small">
                      Roll back to an earlier recorded version with the same quiet-hour guards and
                      step logging.
                    </p>
                  </div>
                </div>
                {!configured ? (
                  <p className="notice notice-warn" role="status">
                    Deployment is not configured yet; rollback is unavailable until settings hold
                    the Sarvam org, workspace and deployment IDs.
                  </p>
                ) : null}
                <form className="stack" onSubmit={handleRollbackSubmit}>
                  <div className="form-grid">
                    <div className="field">
                      <label className="label" htmlFor="rollback-target">
                        Rollback target version
                      </label>
                      <select
                        id="rollback-target"
                        className="select"
                        value={rollbackTarget}
                        onChange={(event) => setRollbackTarget(event.target.value)}
                      >
                        <option value="">Choose an earlier version</option>
                        {rollbackVersions.map((version) => (
                          <option key={version} value={String(version)}>
                            Version {version}
                          </option>
                        ))}
                      </select>
                      {rollbackVersions.length === 0 ? (
                        <p className="field-hint">
                          No earlier recorded versions are available for rollback.
                        </p>
                      ) : null}
                    </div>
                    <div className="field">
                      <label className="label" htmlFor="rollback-strategy">
                        Rollback strategy
                      </label>
                      <select
                        id="rollback-strategy"
                        className="select"
                        value={rollbackStrategy}
                        onChange={(event) => setRollbackStrategy(event.target.value)}
                      >
                        <option value="pause_resume">
                          Pause → update → resume (safe default)
                        </option>
                        {activePatchVerified ? (
                          <option value="active_patch">Active PATCH (operator verified)</option>
                        ) : null}
                      </select>
                      {!activePatchVerified ? (
                        <p className="field-hint">
                          Active PATCH not verified — pause → update → resume only.
                        </p>
                      ) : (
                        <p className="field-hint">
                          Active PATCH is available because the operator recorded
                          active_version_patch_verified; this is a procedural operator-only gate.
                        </p>
                      )}
                    </div>
                  </div>
                  <p className="field-hint">
                    {rollbackTargetVersion === null
                      ? 'Choose a target version to check its staging test.'
                      : rollbackStagingTested
                        ? 'Staging tested for the selected target version: Yes — a recorded publication with this applied agent version has a staging test.'
                        : 'Staging tested for the selected target version: No — mark this version staging tested on Publish before rollback.'}
                  </p>
                  <div className="checkbox-row">
                    <input
                      id="rollback-confirm"
                      type="checkbox"
                      checked={rollbackConfirm}
                      onChange={(event) => setRollbackConfirm(event.target.checked)}
                    />
                    <label htmlFor="rollback-confirm">
                      I confirm this is a quiet hour and this version was tested on staging
                    </label>
                  </div>
                  <div className="form-actions">
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={rollbackSaving || actionBusy !== '' || !configured}
                    >
                      {rollbackSaving ? 'Rolling back…' : 'Roll back'}
                    </button>
                  </div>
                </form>
              </section>

              <section className="card stack" aria-labelledby="deployment-log-heading" hidden={agentTab !== 'advanced'}>
                <div className="card-head">
                  <div>
                    <h2 id="deployment-log-heading" className="section-title">
                      Recent deployment log
                    </h2>
                    <p className="muted small">
                      Manager-only audit rows for deployment actions (latest 30).
                    </p>
                  </div>
                </div>
                {auditRows.length === 0 ? (
                  <p className="muted">No deployment activity recorded yet.</p>
                ) : (
                  <div
                    className="table-wrap"
                    tabIndex={0}
                    aria-label="Scrollable recent deployment log table"
                  >
                    <table className="table">
                      <thead>
                        <tr>
                          <th scope="col">Step</th>
                          <th scope="col">Status</th>
                          <th scope="col">Deployment ID</th>
                          <th scope="col">From status</th>
                          <th scope="col">From version</th>
                          <th scope="col">To status</th>
                          <th scope="col">To version</th>
                          <th scope="col">Call count</th>
                          <th scope="col">Error code</th>
                          <th scope="col">Time</th>
                        </tr>
                      </thead>
                      <tbody>
                        {auditRows.map((row, index) => {
                          const view = readAuditRow(row);
                          return (
                            <tr key={`${row && row.created_at ? row.created_at : 'audit'}-${index}`}>
                              <td>{view.step}</td>
                              <td>{view.status}</td>
                              <td className="mono">{view.entityId}</td>
                              <td>{view.fromStatus}</td>
                              <td>{view.fromVersion}</td>
                              <td>{view.toStatus}</td>
                              <td>{view.toVersion}</td>
                              <td>{view.callCount}</td>
                              <td className="mono">{view.errorCode}</td>
                              <td>{view.createdAt ? formatIst(view.createdAt) : '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          ) : null}
        </div>
      )}

      {pauseModalOpen ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={closePauseModal}
        >
          <div
            ref={pauseModalRef}
            className="modal modal--sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pause-modal-title"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={trapPauseFocus}
          >
            <div className="modal__head">
              <div>
                <h2 className="modal__title" id="pause-modal-title">
                  Pause incoming calls?
                </h2>
                <div className="modal__sub">
                  The AI agent will stop answering new incoming calls.
                </div>
              </div>
            </div>
            <div className="modal__body">
              <p>Existing calls will continue until they finish.</p>
              <p className="mt-2">You can resume the agent at any time.</p>
            </div>
            <div className="modal__foot">
              <button
                type="button"
                className="btn"
                onClick={closePauseModal}
                disabled={actionBusy !== ''}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn--danger"
                disabled={actionBusy !== '' || !configured}
                onClick={async () => {
                  await handlePause();
                  closePauseModal();
                }}
              >
                {actionBusy === 'pause' ? 'Pausing…' : 'Pause agent'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
