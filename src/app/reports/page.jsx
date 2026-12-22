'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { invokeDashboardFunction } from '../../lib/edge-client.mjs';
import {
  formatRupees,
  formatDateTime,
  formatRelativeTime,
  formatDuration,
  formatCount,
  formatShare,
} from '../../lib/format.mjs';
import {
  reportAccessFor,
  canViewReportSection,
  REPORT_CHART_CARDS,
  REPORT_SUPPLEMENTARY_CARDS,
  REPORT_RANGE_PRESETS,
  DEFAULT_REPORT_RANGE,
  resolveReportRange,
  buildReportRequestBodies,
  reportErrorMessage,
  mapLostCallError,
  mapBackupError,
  mismatchReasonLabel,
  outcomeGroupFor,
  OUTCOME_GROUP_LABELS,
  OUTCOME_LABELS,
  humanizeEnum,
  capacityStatus,
  formatAht,
  buildCsv,
  exportCsv,
  validateLostCallFile,
  buildLostCallImportBody,
  lostCallImportResultCopy,
  buildManualExportBody,
  canEditPriceList,
} from '../../lib/reports.mjs';
import {
  JOB_DEFINITIONS,
  canViewSafetyNet,
  canManageSafetyActions,
  canViewRawJobId,
  isSystemTermVisible,
  jobLabel,
  jobGateState,
  summariseJobHealth,
  archiveSummary,
  maintenanceSummary,
  exportSummary,
} from '../../lib/safety-net.mjs';

const NO_PERMISSION_COPY =
  'You don’t have permission to view this page. Ask an owner, manager, or admin for access.';
const OFFLINE_COPY = 'Connection lost. Showing the last loaded data. Changes are turned off.';
const SUPPORT_COPY = 'If it keeps happening, contact your administrator or support.';
const FOOTER_TIMEZONE_COPY = 'All times shown in IST.';
const LOAD_ERROR_COPY = 'We couldn’t load this. Check your connection and try again.';
const JOB_STATUS_ERROR_COPY = 'Couldn’t load job status. Try again.';
const RANGE_ERROR_COPY = 'Choose a valid date range with From on or before To.';
const TOAST_MS = 6000;
const VIEWER_NOTE = 'Viewer accounts are read-only.';

const JOB_RUN_COLUMNS = 'id, job, started_at, ok, detail';
const SAFETY_SETTINGS_COLUMNS =
  'audio_mode, audio_archive_cap_mb, digest_enabled, digest_time, alert_email, sla_hours';

const REPORT_FUNCTIONS = {
  volume: 'report-volume',
  intents: 'report-intents',
  products: 'report-products',
  outcomes: 'report-outcomes',
  unanswered: 'report-unanswered',
  capacity: 'report-capacity',
};

const CARD_VIEW_DEFAULTS = {
  'report-when': 'chart',
  'report-intents': 'chart',
  'report-ending': 'chart',
  'report-brands': 'bars',
  'report-estimates': 'numbers',
  'report-visits': 'chart',
  'report-cost': 'chart',
  'report-limit': 'chart',
};

const QUESTION_WHEN = 'When do people call?';
const QUESTION_INTENTS = 'What do callers want?';
const QUESTION_ENDING = 'How are calls ending?';
const QUESTION_BRANDS = 'Which brands and series do callers ask about?';
const QUESTION_ESTIMATES = 'How many estimate requests, in and outside Vizag?';
const QUESTION_VISITS = 'Where do buyers plan to visit?';
const QUESTION_UNANSWERED = 'What could the agent not answer?';
const QUESTION_COST = 'What does the line cost?';
const QUESTION_LIMIT = 'Are we near the call limit?';
const QUESTION_QUOTES = 'What did the agent quote, and did it match the price list?';
const QUESTION_AHT = 'What is the average handling time?';
const QUESTION_SENTIMENT = 'How did callers feel?';
const QUESTION_REPEAT = 'How many callers called more than once?';
const TITLE_QUOTES = 'Quoted prices';
const TITLE_AHT = 'Average handling time (AHT)';
const TITLE_SENTIMENT = 'Sentiment';
const TITLE_REPEAT = 'Repeat callers';

const HONESTY_CLIENT_RATE =
  'Only the client rate is stored. Provider cost and margin are not stored in the database and are never shown here.';
const HONESTY_CREDIT_NEVER_STOPS =
  'Calls are never stopped automatically when credit runs out. Alerts repeat below the low-credit level, at about one day of credit left, at zero and within the negative grace limit. Only an admin can pause the phone line.';
const HONESTY_GST =
  'GST is recorded on the top-up entry and invoiced outside the dashboard; it is not added to the credit balance.';
const HONESTY_EMAIL =
  'Email alerts use the HTTPS email sender (Resend). The dashboard records job status and whether the provider accepted a message; it does not confirm inbox delivery or verify the sender from the browser.';
const HONESTY_EXTERNAL_MONITOR =
  'A paused or unreachable project cannot run jobs or alert on itself. An external uptime monitor checks the health endpoint; this dashboard cannot confirm it is set up.';
const HONESTY_ARCHIVE_ALL =
  'All calls — not suitable for the free plan. Storing every call can fill the 1 GB storage tier quickly.';
const HONESTY_LOST_CALL_PRIMARY =
  "Primary path: the hourly missed-call check reads Vobiz call records for the phone line's number and turns unmatched inbound records into missed-call callbacks. The weekly upload below is a fallback only, for use if provider records are not accessible by API.";
const HONESTY_CAPACITY =
  "Scenarios use the plan's planning assumptions of 3-minute average calls until the client supplies real daily volume and the busiest hour. Formula: peak-hour calls × average minutes ÷ 60 = average simultaneous callers. Plan example: 30 calls in a peak hour × 3 min ÷ 60 = 1.5 average → plan for at least 5 lines.";
const HONESTY_WEEKLY_BACKUP =
  'Weekly backup runs Sunday 02:00 IST with callers, calls (without transcripts), requests, callbacks and credit. It keeps 4 copies and sends one copy to the developer outside the project.';
const HONESTY_JOB_STATUS =
  'Scheduled jobs run in UTC; schedules below are shown in IST. Missed or failed runs are alerted on; the table never fakes a successful run.';
const HONESTY_DIGEST = "The daily summary email sends only when enabled at the client's chosen time.";

const OUTCOME_GROUPS = [
  { key: 'handled_by_ai', label: OUTCOME_GROUP_LABELS.handled_by_ai, series: '1' },
  { key: 'request', label: OUTCOME_GROUP_LABELS.request, series: '2' },
  { key: 'handed_over', label: OUTCOME_GROUP_LABELS.handed_over, series: '3' },
  { key: 'cut_off', label: OUTCOME_GROUP_LABELS.cut_off, series: '4' },
];
const MISMATCH_REASON_LABELS = {
  quoted_amount_not_published: 'Quoted amount not in the price list',
  quoted_item_unconfirmed_or_unitless: 'Quoted item unconfirmed or has no unit',
};
const RANGE_CHIP_LABELS = ['Today', '7 days', '30 days', 'Custom'];
const ANALYTICS_TAB_DEFS = [
  { key: 'callers', label: 'Overview' },
  { key: 'products', label: 'Products & visits' },
  { key: 'quality', label: 'Quality' },
  { key: 'costs', label: 'Costs & limit' },
  { key: 'safety', label: 'Safety net' },
];
const ROLE_LABELS = {
  admin: 'Admin',
  manager: 'Manager',
  agent: 'Branch staff',
  viewer: 'Viewer · read-only',
};

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const CHIP_CLASS = {
  success: 'p8-chip p8-chip-success',
  danger: 'p8-chip p8-chip-danger',
  warning: 'p8-chip p8-chip-warning',
  info: 'p8-chip p8-chip-info',
  neutral: 'p8-chip p8-chip-neutral',
  closed: 'p8-chip p8-chip-closed',
};

const CARD_BY_ID = Object.fromEntries(REPORT_CHART_CARDS.map((card) => [card.id, card]));
const SUPPLEMENTARY_BY_ID = Object.fromEntries(
  REPORT_SUPPLEMENTARY_CARDS.map((card) => [card.id, card]),
);

function pad2(value) {
  return String(value).padStart(2, '0');
}

function formatDateLabel(ymd) {
  if (typeof ymd !== 'string') return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) return '—';
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return '—';
  return `${day} ${MONTHS[month - 1]} ${match[1]}`;
}

function formatShortDateLabel(ymd) {
  if (typeof ymd !== 'string') return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) return '—';
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return '—';
  return `${day} ${MONTHS[month - 1]}`;
}

function formatHourRange(hour) {
  const h = Number.isFinite(Number(hour)) ? Number(hour) : 0;
  return `${pad2(h)}:00–${pad2((h + 1) % 24)}:00`;
}

function isTeluguText(value) {
  return typeof value === 'string' && /[\u0C00-\u0C7F]/.test(value);
}
// Telugu content renders with lang="te" (line-height 1.7, +1 px, no bold/caps/letter-spacing).

function formatBytes(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${Math.round(n)} bytes`;
}

function cardErrorCopy(code, title) {
  if (code === 'forbidden' || code === 'forbidden_actor') {
    return reportErrorMessage(code);
  }
  const base = typeof title === 'string' && title.trim().length > 0 ? title.trim() : 'this report';
  if (base.endsWith('?')) return `Couldn’t load ${base} Try again.`;
  return `Couldn’t load ${base}. Try again.`;
}

function emptyCardState() {
  return { loading: false, data: null, error: '' };
}

function initialCardStates() {
  return {
    volume: emptyCardState(),
    intents: emptyCardState(),
    products: emptyCardState(),
    outcomes: emptyCardState(),
    unanswered: emptyCardState(),
    capacity: emptyCardState(),
    wallet: emptyCardState(),
  };
}

function statusChipClass(tone) {
  return CHIP_CLASS[tone] || 'p8-chip p8-chip-neutral';
}

function StatusChip({ status, tone }) {
  return (
    <span className={statusChipClass(tone)}>
      <svg
        className="p8-chip-icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        {tone === 'success' ? (
          <path d="m5 12 4 4L19 6" />
        ) : tone === 'danger' ? (
          <>
            <path d="M12 8v5" />
            <path d="M12 16h.01" />
          </>
        ) : tone === 'warning' ? (
          <>
            <path d="M12 3 2 21h20L12 3Z" />
            <path d="M12 9v5" />
            <path d="M12 17h.01" />
          </>
        ) : (
          <>
            <circle cx="12" cy="12" r="9" />
            <path d="M8 12h8" />
          </>
        )}
      </svg>
      <span>{status}</span>
    </span>
  );
}

function AnalyticsTabIcon({ name }) {
  return (
    <svg
      className="p8-tab-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {name === 'products' ? (
        <>
          <path d="M21 8 12 3 3 8l9 5 9-5Z" />
          <path d="M3 8v8l9 5 9-5V8" />
          <path d="M12 13v8" />
        </>
      ) : name === 'quality' ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="m8 12 2.6 2.6L16 9" />
        </>
      ) : name === 'costs' ? (
        <>
          <rect x="3" y="6" width="18" height="12" rx="2.5" />
          <circle cx="12" cy="12" r="2.2" />
          <path d="M7 12h.01M17 12h.01" />
        </>
      ) : name === 'safety' ? (
        <>
          <path d="M12 3 4.5 6v5.5c0 4.4 3.1 7.6 7.5 9.5 4.4-1.9 7.5-5.1 7.5-9.5V6L12 3Z" />
          <path d="m9 12 2 2 4-4" />
        </>
      ) : (
        <>
          <path d="M4 20V10M10 20V4M16 20v-7M21 20H3" />
        </>
      )}
    </svg>
  );
}

function KpiGlyph({ kind }) {
  return (
    <svg
      className="p8-kpi-svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {kind === 'intent' ? (
        <>
          <path d="M4 12h4l2.5-6 3 12 2.5-6h4" />
        </>
      ) : kind === 'estimates' ? (
        <>
          <path d="M7 3h7l5 5v13H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" />
          <path d="M14 3v5h5M9 13h6M9 17h4" />
        </>
      ) : kind === 'visits' ? (
        <>
          <path d="M12 21s7-5.2 7-11a7 7 0 1 0-14 0c0 5.8 7 11 7 11Z" />
          <circle cx="12" cy="10" r="2.4" />
        </>
      ) : (
        <>
          <path d="M4 20V10M10 20V4M16 20v-7M21 20H3" />
        </>
      )}
    </svg>
  );
}

function CardLoading({ title }) {
  return (
    <div className="p8-stack">
      <div className="p8-skeleton p8-skeleton-card" aria-hidden="true" />
      <p role="status" aria-live="polite">Loading {title}…</p>
    </div>
  );
}

function CardError({ code, title, onRetry }) {
  return (
    <div className="p8-banner p8-banner-danger" role="alert">
      <p>{cardErrorCopy(code, title)}</p>
      <button
        type="button"
        className="p8-btn p8-btn-secondary"
        onClick={onRetry}
      >
        Retry
      </button>
    </div>
  );
}

function EmptyState({ title, body }) {
  return (
    <div className="p8-empty">
      <span className="p8-empty-art" aria-hidden="true">
        <svg
          viewBox="0 0 48 48"
          width="48"
          height="48"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="6" y="9" width="36" height="30" rx="7" />
          <path d="M13 31V23M19 31V18M25 31V25M31 31V15" />
        </svg>
      </span>
      <strong className="p8-empty-title">{title}</strong>
      {body ? <p>{body}</p> : null}
    </div>
  );
}

function ExportButton({ question, disabled, onExport }) {
  return (
    <button
      type="button"
      className="p8-btn p8-btn-secondary p8-export"
      aria-label={`Export ${question} as CSV`}
      disabled={disabled}
      onClick={onExport}
    >
      Export
    </button>
  );
}

function ViewToggle({ label, options, value, onChange }) {
  return (
    <div className="p8-toggle" role="group" aria-label={label}>
      {options.map((option) => {
        const optionValue = option.value;
        return (
          <button
            key={optionValue}
            type="button"
            aria-pressed={value === optionValue}
            onClick={() => onChange(optionValue)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function VerticalBarChart({ items, ariaLabel }) {
  const safeItems = Array.isArray(items) ? items : [];
  const max = Math.max(1, ...safeItems.map((item) => {
    const n = Number(item.count);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }));
  return (
    <div className="p8-chart" role="img" aria-label={ariaLabel}>
      <div className="p8-chart-bars">
        {safeItems.map((item) => {
          const raw = Number(item.count);
          const count = Number.isFinite(raw) && raw > 0 ? raw : 0;
          const height = count > 0 ? Math.max(2, Math.round((count / max) * 100)) : 0;
          const label = typeof item.label === 'string' ? item.label : '';
          return (
            <div className="p8-chart-col" key={item.key} title={`${item.fullLabel || label}: ${count}`}>
              <span className="p8-chart-label p8-numeric">{count}</span>
              <span
                className="p8-chart-bar"
                data-series={item.series || '1'}
                style={{ height: `${height}%` }}
              />
              <span className="p8-chart-label">{label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function HorizontalBarChart({ items, ariaLabel }) {
  const safeItems = Array.isArray(items) ? items : [];
  const max = Math.max(1, ...safeItems.map((item) => {
    const n = Number(item.count);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }));
  return (
    <div className="p8-chart" role="img" aria-label={ariaLabel}>
      <div className="p8-hbars">
        {safeItems.map((item) => {
          const raw = Number(item.count);
          const count = Number.isFinite(raw) && raw > 0 ? raw : 0;
          const width = count > 0 ? Math.max(2, Math.round((count / max) * 100)) : 0;
          return (
            <div className="p8-hbar-row" key={item.key}>
              <span className="p8-chart-label p8-hbar-label">{item.label}</span>
              <span className="p8-hbar-track">
                <span
                  className="p8-chart-bar"
                  data-series={item.series || '1'}
                  style={{ width: `${width}%` }}
                />
              </span>
              <span className="p8-chart-label p8-numeric">{item.display}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StackedDayChart({ days }) {
  const safeDays = Array.isArray(days) ? days : [];
  const maxTotal = Math.max(
    1,
    ...safeDays.map((day) =>
      OUTCOME_GROUPS.reduce((sum, group) => {
        const n = Number(day[group.key]);
        return sum + (Number.isFinite(n) && n > 0 ? n : 0);
      }, 0),
    ),
  );
  return (
    <div className="p8-chart" role="img" aria-label="Calls by outcome group per day">
      <div className="p8-stack-bars">
        {safeDays.map((day) => {
          const total = OUTCOME_GROUPS.reduce((sum, group) => {
            const n = Number(day[group.key]);
            return sum + (Number.isFinite(n) && n > 0 ? n : 0);
          }, 0);
          return (
            <div className="p8-stack-col" key={day.date}>
              <span className="p8-chart-label p8-numeric">{total}</span>
              <div
                className="p8-stack-track"
                style={{ height: `${Math.max(12, Math.round((total / maxTotal) * 150))}px` }}
              >
                {OUTCOME_GROUPS.map((group) => {
                  const raw = Number(day[group.key]);
                  const count = Number.isFinite(raw) && raw > 0 ? raw : 0;
                  if (count === 0) return null;
                  return (
                    <span
                      key={group.key}
                      className="p8-stack-seg"
                      data-series={group.series}
                      title={`${group.label}: ${count}`}
                    >
                      {count}
                    </span>
                  );
                })}
              </div>
              <span className="p8-chart-label">{formatShortDateLabel(day.date)}</span>
            </div>
          );
        })}
      </div>
      <div className="p8-series-key" aria-hidden="true">
        {OUTCOME_GROUPS.map((group) => (
          <span className="p8-series-key-item" key={group.key}>
            <span className="p8-series-swatch" data-series={group.series} />
            <span>{group.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function SingleLineChart({ items, ariaLabel, formatValue }) {
  const safeItems = Array.isArray(items) ? items : [];
  const values = safeItems.map((item, index) => {
    const raw = Number(item.value);
    return {
      key: item.key ?? String(index),
      label: typeof item.label === 'string' ? item.label : '',
      value: Number.isFinite(raw) && raw > 0 ? raw : 0,
    };
  });
  const max = Math.max(1, ...values.map((item) => item.value));
  const width = 600;
  const height = 180;
  const padX = 32;
  const padTop = 28;
  const padBottom = 32;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;
  const baselineY = height - padBottom;
  const points = values.map((item, index) => {
    const x =
      values.length <= 1
        ? width / 2
        : padX + (index / (values.length - 1)) * plotW;
    const y = baselineY - (item.value / max) * plotH;
    return { ...item, x, y };
  });
  let peakIndex = 0;
  points.forEach((point, index) => {
    if (point.value > points[peakIndex].value) peakIndex = index;
  });
  const labelled = new Set([0, points.length - 1, peakIndex].filter((index) => index >= 0));
  const linePoints = points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
  return (
    <svg
      className="p8-chart-svg"
      viewBox="0 0 600 180"
      role="img"
      aria-label={ariaLabel}
      preserveAspectRatio="xMidYMid meet"
    >
      <line className="p8-chart-axis" x1={padX} y1={baselineY} x2={width - padX} y2={baselineY} />
      <line className="p8-chart-axis" x1={padX} y1={padTop} x2={padX} y2={baselineY} />
      {points.length > 1 ? <polyline className="p8-chart-line" points={linePoints} /> : null}
      {points.map((point) => (
        <circle key={`dot-${point.key}`} className="p8-chart-point" cx={point.x} cy={point.y} r="3" />
      ))}
      {points.map((point, index) =>
        labelled.has(index) ? (
          <text
            key={`value-${point.key}`}
            x={point.x}
            y={Math.max(point.y - 8, 12)}
            textAnchor="middle"
          >
            {formatValue ? formatValue(point.value) : String(point.value)}
          </text>
        ) : null,
      )}
      {points.length > 0 ? (
        <text x={points[0].x} y={height - 8} textAnchor="start">
          {points[0].label}
        </text>
      ) : null}
      {points.length > 1 ? (
        <text x={points[points.length - 1].x} y={height - 8} textAnchor="end">
          {points[points.length - 1].label}
        </text>
      ) : null}
    </svg>
  );
}

function CapacityLineChart({ dailyPeaks, limit, thresholdValue }) {
  const safePeaks = Array.isArray(dailyPeaks) ? dailyPeaks : [];
  const items = safePeaks.map((row, index) => {
    const raw = Number(row.peak_concurrent);
    return {
      key: typeof row.date === 'string' ? row.date : String(index),
      label: formatShortDateLabel(row.date),
      value: Number.isFinite(raw) && raw > 0 ? raw : 0,
    };
  });
  const limitNumber = Number(limit);
  const thresholdNumber = Number(thresholdValue);
  const limitValue = Number.isFinite(limitNumber) && limitNumber > 0 ? limitNumber : 0;
  const threshold = Number.isFinite(thresholdNumber) && thresholdNumber > 0 ? thresholdNumber : 0;
  const max = Math.max(1, limitValue, threshold, ...items.map((item) => item.value));
  const width = 600;
  const height = 200;
  const padX = 36;
  const padTop = 28;
  const padBottom = 32;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;
  const baselineY = height - padBottom;
  const yFor = (value) => baselineY - (value / max) * plotH;
  const points = items.map((item, index) => ({
    ...item,
    x: items.length <= 1 ? width / 2 : padX + (index / (items.length - 1)) * plotW,
    y: yFor(item.value),
  }));
  let peakIndex = 0;
  points.forEach((point, index) => {
    if (point.value > points[peakIndex].value) peakIndex = index;
  });
  const peakPoint = points.length > 0 ? points[peakIndex] : null;
  const linePoints = points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
  return (
    <svg
      className="p8-chart-svg"
      viewBox="0 0 600 200"
      role="img"
      aria-label={`Peak simultaneous calls against the plan limit of ${limitValue}`}
      preserveAspectRatio="xMidYMid meet"
    >
      <line className="p8-chart-axis" x1={padX} y1={baselineY} x2={width - padX} y2={baselineY} />
      <line className="p8-chart-axis" x1={padX} y1={padTop} x2={padX} y2={baselineY} />
      <line
        className="p8-chart-line"
        data-series="2"
        x1={padX}
        y1={yFor(limitValue)}
        x2={width - padX}
        y2={yFor(limitValue)}
      />
      <line
        className="p8-chart-line"
        data-series="3"
        x1={padX}
        y1={yFor(threshold)}
        x2={width - padX}
        y2={yFor(threshold)}
      />
      {points.length > 1 ? <polyline className="p8-chart-line" points={linePoints} /> : null}
      {points.map((point) => (
        <circle key={`peak-dot-${point.key}`} className="p8-chart-point" cx={point.x} cy={point.y} r="3" />
      ))}
      {peakPoint ? (
        <text
          x={peakPoint.x}
          y={Math.max(peakPoint.y - 8, 12)}
          textAnchor="middle"
        >
          {`Peak ${peakPoint.value}`}
        </text>
      ) : null}
      <text x={padX + 4} y={Math.max(yFor(limitValue) - 4, 12)}>
        {`Plan limit ${limitValue}`}
      </text>
      <text x={padX + 4} y={Math.max(yFor(threshold) - 4, 12)}>
        {`70% threshold ${threshold}`}
      </text>
      {points.length > 0 ? (
        <text x={points[0].x} y={height - 8} textAnchor="start">
          {points[0].label}
        </text>
      ) : null}
      {points.length > 1 ? (
        <text x={points[points.length - 1].x} y={height - 8} textAnchor="end">
          {points[points.length - 1].label}
        </text>
      ) : null}
    </svg>
  );
}

function cardStatusView(state, title, onRetry) {
  if (state && state.loading) {
    if (state.data) {
      return (
        <p className="p8-meta" role="status" aria-live="polite">
          Loading {title}…
        </p>
      );
    }
    return <CardLoading title={title} />;
  }
  if (state && state.error) {
    return <CardError code={state.error} title={title} onRetry={onRetry} />;
  }
  return null;
}

function cardIsBusy(state) {
  return Boolean(state && (state.loading || state.error || !state.data));
}

const INTENT_ORDER = [
  'branch_info',
  'product_enquiry',
  'price_enquiry',
  'house_construction',
  'purchase_visit',
  'callback_request',
  'complaint',
  'other',
  'unspecified',
];
const OUTCOME_ORDER = [
  'info_given',
  'ticket_created',
  'callback_requested',
  'visit_planned',
  'transferred',
  'message_taken',
  'abandoned',
  'spam',
  'other',
  'unspecified',
];
const SENTIMENT_ORDER = ['positive', 'neutral', 'negative', 'unspecified'];

function countFromRows(rows, keyName, keyValue) {
  if (!Array.isArray(rows)) return 0;
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    if (row[keyName] === keyValue) {
      const n = Number(row.count);
      return Number.isFinite(n) && n > 0 ? n : 0;
    }
  }
  return 0;
}

function buildHourRows(data) {
  const source = data && typeof data === 'object' ? data : {};
  return Array.from({ length: 24 }, (_, hour) => ({
    hour,
    count: countFromRows(source.by_hour, 'hour', hour),
  }));
}

function buildWeekdayRows(data) {
  const source = data && typeof data === 'object' ? data : {};
  return Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    label: WEEKDAY_LABELS[weekday],
    count: countFromRows(source.by_weekday, 'weekday', weekday),
  }));
}

function buildIntentRows(data) {
  const source = data && typeof data === 'object' ? data : {};
  const rows = INTENT_ORDER.map((intent) => ({
    intent,
    label: humanizeEnum(intent, 'intent'),
    count: countFromRows(source.intents, 'intent', intent),
  }));
  return rows;
}

function buildOutcomeRows(data) {
  const source = data && typeof data === 'object' ? data : {};
  return OUTCOME_ORDER.map((outcome) => ({
    outcome,
    group: outcomeGroupFor(outcome),
    label: OUTCOME_LABELS[outcome] || humanizeEnum(outcome, 'outcome'),
    count: countFromRows(source.outcomes, 'outcome', outcome),
  }));
}

function buildSentimentRows(data) {
  const source = data && typeof data === 'object' ? data : {};
  return SENTIMENT_ORDER.map((sentiment) => ({
    sentiment,
    label: humanizeEnum(sentiment, 'sentiment'),
    count: countFromRows(source.sentiment, 'sentiment', sentiment),
  }));
}

function buildVisitRows(data) {
  const source = data && typeof data === 'object' ? data : {};
  if (!Array.isArray(source.visits)) return [];
  return source.visits
    .map((row, index) => {
      if (!row || typeof row !== 'object') return null;
      const raw = typeof row.visit_branch === 'string' ? row.visit_branch.trim() : '';
      const countRaw = Number(row.count);
      const count = Number.isFinite(countRaw) && countRaw > 0 ? countRaw : 0;
      return {
        key: `${raw || 'blank'}-${index}`,
        branch: raw,
        label: humanizeEnum(raw, 'visit'),
        count,
      };
    })
    .filter(Boolean);
}

function estimateLocationRows(data) {
  const source = data && typeof data === 'object' && data.estimates && typeof data.estimates === 'object'
    ? data.estimates
    : {};
  const value = (key) => {
    const n = Number(source[key]);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const rows = [
    { key: 'inside_vizag', label: 'Inside Vizag', count: value('inside_vizag') },
    { key: 'outside_vizag', label: 'Outside Vizag', count: value('outside_vizag') },
    { key: 'unknown', label: 'Unsure or unknown', count: value('unknown') },
    { key: 'not_recorded', label: 'Not recorded', count: value('not_recorded') },
  ];
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  return { rows, total };
}

function exportRowsWhen(data) {
  const hours = buildHourRows(data);
  const weekdays = buildWeekdayRows(data);
  return [
    ...hours.map((row) => ({
      kind: 'hour',
      label: `${pad2(row.hour)}:00`,
      calls: row.count,
    })),
    ...weekdays.map((row) => ({
      kind: 'weekday',
      label: row.label,
      calls: row.count,
    })),
  ];
}

function exportRowsIntents(data) {
  const totalRaw = Number(data && data.total_calls);
  const total = Number.isFinite(totalRaw) && totalRaw > 0 ? totalRaw : 0;
  return buildIntentRows(data).map((row) => ({
    intent: row.label,
    calls: row.count,
    share: formatShare(row.count, total),
  }));
}

function exportRowsOutcomes(data) {
  const dayRows = Array.isArray(data && data.outcome_groups_by_day)
    ? data.outcome_groups_by_day
    : [];
  const byDay = dayRows.map((row) => ({
    view: 'day',
    label: formatDateLabel(row && row.date),
    handled_by_ai: Number(row && row.handled_by_ai) || 0,
    request: Number(row && row.request) || 0,
    handed_over: Number(row && row.handed_over) || 0,
    cut_off: Number(row && row.cut_off) || 0,
    calls: '',
    share: '',
  }));
  const outcomeRows = buildOutcomeRows(data);
  const total = outcomeRows.reduce((sum, row) => sum + row.count, 0);
  const byOutcome = outcomeRows.map((row) => ({
    view: 'outcome',
    label: row.label,
    handled_by_ai: '',
    request: '',
    handed_over: '',
    cut_off: '',
    calls: row.count,
    share: formatShare(row.count, total),
  }));
  return [...byDay, ...byOutcome];
}

function exportRowsBrands(brandRows) {
  return brandRows.map((row) => ({
    brand: row.brand || '',
    series: row.series || '',
    category: humanizeEnum(row.product_category || '', 'product'),
    calls: row.count,
  }));
}

function exportRowsEstimates(data, includeOutside) {
  const locations = estimateLocationRows(data).rows.map((row) => ({
    kind: 'location',
    site_location: row.label,
    calls: row.count,
    call: '',
    place: '',
    requirements: '',
  }));
  if (!includeOutside) return locations;
  const outside = Array.isArray(data && data.outside_estimates) ? data.outside_estimates : [];
  const outsideRows = outside.map((row) => ({
    kind: 'outside',
    site_location: '',
    calls: '',
    call: formatDateTime(row && row.started_at),
    place: typeof (row && row.place) === 'string' ? row.place : '',
    requirements: typeof (row && row.requirements) === 'string' ? row.requirements : '',
  }));
  return [...locations, ...outsideRows];
}

function exportRowsQuotes(mismatchRows) {
  return mismatchRows.map((row) => ({
    call: formatDateTime(row.started_at),
    brand_series: [row.brand, row.series].filter(Boolean).join(' / ') || '—',
    quoted: typeof row.quoted_items === 'string' ? row.quoted_items : '',
    version: row.catalog_version !== null && row.catalog_version !== undefined ? row.catalog_version : '—',
    reason: mismatchReasonLabel(row.reason),
  }));
}

function exportRowsSentiment(data) {
  const rows = buildSentimentRows(data);
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  return rows.map((row) => ({
    sentiment: row.label,
    calls: row.count,
    share: formatShare(row.count, total),
  }));
}

function creditForecastCopy(walletSummary) {
  const summary = walletSummary && typeof walletSummary === 'object' ? walletSummary : null;
  if (!summary) return 'No usage history yet';
  const balanceRaw = Number(summary.balance);
  const balance = Number.isFinite(balanceRaw) ? balanceRaw : null;
  const daysRaw = Number(summary.days_of_credit_left);
  const days = Number.isFinite(daysRaw) ? daysRaw : null;
  const average =
    summary.average_daily_usage && typeof summary.average_daily_usage === 'object'
      ? Number(summary.average_daily_usage.amount)
      : null;
  if (balance !== null && balance <= 0) {
    return 'Balance is zero or below — calls continue.';
  }
  if (days === null || (average !== null && Number.isFinite(average) && average <= 0)) {
    return 'No usage history yet';
  }
  if (days < 1) return 'Less than 1 day of credit left at the recent spend.';
  const dayLabel = days === 1 ? 'day' : 'days';
  return `About ${String(days)} ${dayLabel} of credit left at the recent spend.`;
}

function buildManualBackupResult(data) {
  const source = data && typeof data === 'object' ? data : {};
  const summary = exportSummary({
    copies_kept: source.copies_kept,
    storage_copy: source.storage_copy,
    email_copy: source.email_copy,
  });
  const when = formatDateTime(source.created_at);
  const storageFailed = source.storage_copy !== 'created';
  const emailNotAccepted = source.email_copy !== 'accepted';
  const warning = storageFailed || emailNotAccepted;
  let text = `Manual backup created at ${when}. Storage copy: ${summary.storageCopyLabel}. Off-project email copy: ${summary.emailCopyLabel}.`;
  if (emailNotAccepted) {
    text += ` ${summary.warningCopy}`;
  } else if (storageFailed) {
    text += ' Storage copy failed. The backup copy was not saved in the project.';
  }
  return { tone: warning ? 'warning' : 'success', text, summary };
}

export default function ReportsPage() {
  const { client, profile, status } = useDashboardSession();
  const role = profile?.role;
  const access = reportAccessFor(role);
  const hasAccess = access.full || access.limited;
  const safetyEnabled = hasAccess && canViewSafetyNet(role);
  const safetyActionsEnabled = hasAccess && canManageSafetyActions(role);
  const canRawJobId = canViewRawJobId(role);
  const canPriceList = canEditPriceList(role);
  const canSeeOutsideList = hasAccess && role !== 'viewer';

  const [rangePreset, setRangePreset] = useState(DEFAULT_REPORT_RANGE);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [appliedRange, setAppliedRange] = useState(null);
  const [rangeError, setRangeError] = useState('');
  const [activeView, setActiveView] = useState('callers');
  const [cardViews, setCardViews] = useState({ ...CARD_VIEW_DEFAULTS });
  const [cardStates, setCardStates] = useState(() => initialCardStates());
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [lastLoadedAt, setLastLoadedAt] = useState(null);
  const [online, setOnline] = useState(true);
  const [toast, setToast] = useState('');

  const [jobRunsByJob, setJobRunsByJob] = useState({});
  const [gateSettings, setGateSettings] = useState(null);
  const [safetyLoading, setSafetyLoading] = useState(false);
  const [safetyLoadedOnce, setSafetyLoadedOnce] = useState(false);
  const [safetyError, setSafetyError] = useState('');
  const [safetyLoadedAt, setSafetyLoadedAt] = useState(null);

  const [uploadFile, setUploadFile] = useState(null);
  const [uploadValidationError, setUploadValidationError] = useState('');
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [uploadResult, setUploadResult] = useState(null);

  const [backupDialogOpen, setBackupDialogOpen] = useState(false);
  const [backupSaving, setBackupSaving] = useState(false);
  const [backupSlow, setBackupSlow] = useState(false);
  const [backupError, setBackupError] = useState('');
  const [backupResult, setBackupResult] = useState(null);

  const mountedRef = useRef(true);
  const rangeSeqRef = useRef(0);
  const analyticsTabsRef = useRef(null);
  const toastTimerRef = useRef(null);
  const backupSlowTimerRef = useRef(null);
  const fileInputRef = useRef(null);
  const uploadDialogRef = useRef(null);
  const uploadOpenerRef = useRef(null);
  const uploadConfirmRef = useRef(null);
  const uploadSavingRef = useRef(false);
  const hadUploadOpenRef = useRef(false);
  const backupDialogRef = useRef(null);
  const backupOpenerRef = useRef(null);
  const backupConfirmRef = useRef(null);
  const backupSavingRef = useRef(false);
  const hadBackupOpenRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      rangeSeqRef.current += 1;
      if (toastTimerRef.current !== null) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      if (backupSlowTimerRef.current !== null) {
        clearTimeout(backupSlowTimerRef.current);
        backupSlowTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (typeof globalThis === 'undefined' || typeof globalThis.addEventListener !== 'function') {
      return undefined;
    }
    const updateOnline = () => {
      setOnline(typeof navigator === 'undefined' || navigator.onLine !== false);
    };
    updateOnline();
    globalThis.addEventListener('online', updateOnline);
    globalThis.addEventListener('offline', updateOnline);
    return () => {
      globalThis.removeEventListener('online', updateOnline);
      globalThis.removeEventListener('offline', updateOnline);
    };
  }, []);

  const showToast = useCallback((message) => {
    if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
    setToast(message);
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null;
      if (mountedRef.current) setToast('');
    }, TOAST_MS);
  }, []);

  const fetchCard = useCallback(
    async (key, from, to, seq) => {
      if (!client || status !== 'active' || !hasAccess) return;
      if (seq !== rangeSeqRef.current) return;
      if (key === 'capacity' && !access.capacity) return;
      if (key === 'wallet' && !access.cost) return;
      const bodies = key === 'wallet' ? null : buildReportRequestBodies(from, to);
      if (key !== 'wallet' && !bodies) return;
      setCardStates((prev) => ({
        ...prev,
        [key]: { ...(prev[key] || emptyCardState()), loading: true, error: '' },
      }));
      let result = null;
      try {
        if (key === 'wallet' && access.cost) {
          result = await invokeDashboardFunction(client, 'wallet-summary', {});
        } else if (key === 'volume') {
          result = await invokeDashboardFunction(client, 'report-volume', bodies['report-volume']);
        } else if (key === 'intents') {
          result = await invokeDashboardFunction(client, 'report-intents', bodies['report-intents']);
        } else if (key === 'products') {
          result = await invokeDashboardFunction(client, 'report-products', bodies['report-products']);
        } else if (key === 'outcomes') {
          result = await invokeDashboardFunction(client, 'report-outcomes', bodies['report-outcomes']);
        } else if (key === 'unanswered') {
          result = await invokeDashboardFunction(client, 'report-unanswered', bodies['report-unanswered']);
        } else if (key === 'capacity' && access.capacity) {
          result = await invokeDashboardFunction(client, 'report-capacity', bodies['report-capacity']);
        }
      } catch {
        result = null;
      }
      if (!mountedRef.current || seq !== rangeSeqRef.current) return;
      if (result && result.ok && result.data && result.data.ok === true) {
        setCardStates((prev) => ({
          ...prev,
          [key]: { loading: false, data: result.data, error: '' },
        }));
        setLastLoadedAt(new Date().toISOString());
      } else {
        const code =
          result && result.data && typeof result.data.error === 'string'
            ? result.data.error
            : '';
        setCardStates((prev) => ({
          ...prev,
          [key]: {
            loading: false,
            data: prev[key] ? prev[key].data : null,
            error: code || 'failed',
          },
        }));
      }
    },
    [client, status, hasAccess, access.capacity, access.cost],
  );

  const loadReports = useCallback(
    async (range, seq) => {
      if (!client || status !== 'active' || !hasAccess || !range) return;
      setRefreshing(true);
      try {
        const keys = ['volume', 'intents', 'products', 'outcomes', 'unanswered'];
        if (access.capacity) keys.push('capacity');
        if (access.cost) keys.push('wallet');
        await Promise.allSettled(
          keys.map((key) => fetchCard(key, range.from, range.to, seq)),
        );
      } finally {
        if (mountedRef.current) {
          setRefreshing(false);
          setLoadedOnce(true);
        }
      }
    },
    [client, status, hasAccess, access.capacity, access.cost, fetchCard],
  );

  const loadSafetyNet = useCallback(async () => {
    if (!client || status !== 'active' || !safetyEnabled) return;
    setSafetyLoading(true);
    setSafetyError('');
    try {
      const jobQueries = JOB_DEFINITIONS.map((def) =>
        client
          .from('job_runs')
          .select(JOB_RUN_COLUMNS)
          .eq('job', def.id)
          .order('started_at', { ascending: false })
          .limit(5),
      );
      const settingsQuery = client
        .from('settings')
        .select(SAFETY_SETTINGS_COLUMNS)
        .eq('id', 1)
        .maybeSingle();
      const results = await Promise.allSettled([...jobQueries, settingsQuery]);
      if (!mountedRef.current) return;
      let failed = false;
      const nextByJob = {};
      JOB_DEFINITIONS.forEach((def, index) => {
        const outcome = results[index];
        if (
          outcome.status === 'fulfilled' &&
          outcome.value &&
          !outcome.value.error &&
          Array.isArray(outcome.value.data)
        ) {
          nextByJob[def.id] = outcome.value.data;
        } else {
          failed = true;
          nextByJob[def.id] = [];
        }
      });
      const settingsOutcome = results[JOB_DEFINITIONS.length];
      const settingsOk =
        settingsOutcome &&
        settingsOutcome.status === 'fulfilled' &&
        settingsOutcome.value &&
        !settingsOutcome.value.error;
      if (!settingsOk) failed = true;
      if (failed) {
        setSafetyError(JOB_STATUS_ERROR_COPY);
      } else {
        setJobRunsByJob(nextByJob);
        setGateSettings(
          settingsOutcome.value.data && typeof settingsOutcome.value.data === 'object'
            ? settingsOutcome.value.data
            : {},
        );
        setSafetyLoadedAt(new Date().toISOString());
      }
    } catch {
      if (mountedRef.current) setSafetyError(JOB_STATUS_ERROR_COPY);
    } finally {
      if (mountedRef.current) {
        setSafetyLoading(false);
        setSafetyLoadedOnce(true);
      }
    }
  }, [client, status, safetyEnabled]);

  useEffect(() => {
    if (status !== 'active' || !client || !hasAccess) return;
    if (appliedRange !== null) return;
    const resolved = resolveReportRange({ preset: DEFAULT_REPORT_RANGE, now: new Date() });
    if (resolved.ok) {
      setAppliedRange({
        preset: resolved.preset,
        from: resolved.from,
        to: resolved.to,
      });
      setCustomFrom(resolved.from);
      setCustomTo(resolved.to);
      setRangePreset(resolved.preset);
    }
  }, [status, client, hasAccess, appliedRange]);

  useEffect(() => {
    if (status !== 'active' || !client || !hasAccess || !appliedRange) return;
    const seq = rangeSeqRef.current + 1;
    rangeSeqRef.current = seq;
    loadReports(appliedRange, seq);
  }, [status, client, hasAccess, appliedRange, loadReports]);

  useEffect(() => {
    if (status === 'active' && client && safetyEnabled && !safetyLoadedOnce) {
      loadSafetyNet();
    }
  }, [status, client, safetyEnabled, safetyLoadedOnce, loadSafetyNet]);

  useEffect(() => {
    if (status === 'active' && !hasAccess) {
      setAppliedRange(null);
      setCardStates(initialCardStates());
      setJobRunsByJob({});
      setGateSettings(null);
      setSafetyLoadedOnce(false);
      setLoadedOnce(false);
    }
  }, [status, hasAccess]);

  const retryCard = useCallback(
    (key) => {
      if (!appliedRange) return;
      fetchCard(key, appliedRange.from, appliedRange.to, rangeSeqRef.current);
    },
    [appliedRange, fetchCard],
  );

  const handleRefresh = useCallback(async () => {
    if (!appliedRange || refreshing) return;
    await loadReports(appliedRange, rangeSeqRef.current);
    if (safetyEnabled) await loadSafetyNet();
  }, [appliedRange, refreshing, loadReports, safetyEnabled, loadSafetyNet]);

  const applyResolvedRange = useCallback((resolved) => {
    setAppliedRange({ preset: resolved.preset, from: resolved.from, to: resolved.to });
    setRangePreset(resolved.preset);
    setCustomFrom(resolved.from);
    setCustomTo(resolved.to);
    setRangeError('');
  }, []);

  const handlePreset = useCallback(
    (preset) => {
      if (preset === 'Custom') {
        setRangePreset('Custom');
        setRangeError('');
        if (customFrom.length === 0 && appliedRange) setCustomFrom(appliedRange.from);
        if (customTo.length === 0 && appliedRange) setCustomTo(appliedRange.to);
        return;
      }
      const resolved = resolveReportRange({ preset, now: new Date() });
      if (resolved.ok) applyResolvedRange(resolved);
      else setRangeError(RANGE_ERROR_COPY);
    },
    [appliedRange, customFrom, customTo, applyResolvedRange],
  );

  const handleApplyCustom = useCallback(() => {
    const resolved = resolveReportRange({
      preset: 'Custom',
      from: customFrom,
      to: customTo,
      now: new Date(),
    });
    if (!resolved.ok) {
      setRangeError(RANGE_ERROR_COPY);
      return;
    }
    applyResolvedRange(resolved);
  }, [customFrom, customTo, applyResolvedRange]);

  const setCardView = useCallback((id, value) => {
    setCardViews((prev) => ({ ...prev, [id]: value }));
  }, []);

  const handleAnalyticsTab = useCallback((key) => {
    setActiveView(key);
    const tabsNode = analyticsTabsRef.current;
    if (!tabsNode || typeof tabsNode.scrollIntoView !== 'function') return;
    const scrollY =
      typeof globalThis.scrollY === 'number' && Number.isFinite(globalThis.scrollY)
        ? globalThis.scrollY
        : 0;
    const tabsTop = tabsNode.getBoundingClientRect().top + scrollY;
    if (scrollY > Math.max(0, tabsTop - 120)) {
      tabsNode.scrollIntoView({ block: 'start' });
    }
  }, []);

  const viewFor = useCallback(
    (id) => cardViews[id] || CARD_VIEW_DEFAULTS[id] || 'chart',
    [cardViews],
  );

  const handleExport = useCallback(
    (filename, columns, rows) => {
      const csv = buildCsv(columns, rows);
      if (csv.length === 0 && Array.isArray(rows) && rows.length > 0) return;
      if (exportCsv(filename, columns, rows)) showToast('Export downloaded.');
    },
    [showToast],
  );

  const openUploadDialog = useCallback(() => {
    if (uploading || uploadSavingRef.current || !online) return;
    const check = validateLostCallFile(uploadFile);
    if (!check.ok) {
      setUploadValidationError(check.error);
      return;
    }
    setUploadValidationError('');
    setUploadError('');
    setUploadDialogOpen(true);
  }, [uploadFile, uploading, online]);

  const closeUploadDialog = useCallback(() => {
    if (uploadSavingRef.current) return;
    setUploadDialogOpen(false);
  }, []);

  const handleFileChange = useCallback((event) => {
    const files = event && event.target ? event.target.files : null;
    const file = files && files.length > 0 ? files[0] : null;
    setUploadFile(file);
    setUploadValidationError('');
    setUploadError('');
  }, []);

  const confirmUpload = useCallback(async () => {
    if (uploadSavingRef.current || !online || !client || !safetyActionsEnabled) return;
    const check = validateLostCallFile(uploadFile);
    if (!check.ok) {
      setUploadDialogOpen(false);
      setUploadValidationError(check.error);
      return;
    }
    uploadSavingRef.current = true;
    setUploading(true);
    setUploadError('');
    let csvText = '';
    try {
      let fileText = '';
      if (uploadFile && typeof uploadFile.text === 'function') {
        fileText = await uploadFile.text();
      }
      csvText = fileText;
      const body = buildLostCallImportBody(csvText);
      if (!body) {
        setUploadError('Choose a non-empty CSV file up to 5 MB.');
        setUploadDialogOpen(false);
        return;
      }
      const result = await invokeDashboardFunction(client, 'lost-call-import', body);
      if (!mountedRef.current) return;
      if (result && result.ok && result.data && result.data.ok === true) {
        setUploadResult(lostCallImportResultCopy(result.data));
        setUploadError('');
        setUploadDialogOpen(false);
        showToast('Lost-call report processed.');
        await loadSafetyNet();
      } else {
        const code =
          result && result.data && typeof result.data.error === 'string'
            ? result.data.error
            : result && result.status === 0
              ? 'network_error'
              : '';
        setUploadError(mapLostCallError(code));
        setUploadDialogOpen(false);
      }
    } catch {
      if (mountedRef.current) {
        setUploadError(mapLostCallError('network_error'));
        setUploadDialogOpen(false);
      }
    } finally {
      csvText = '';
      setUploadFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      uploadSavingRef.current = false;
      if (mountedRef.current) setUploading(false);
    }
  }, [online, client, safetyActionsEnabled, uploadFile, showToast, loadSafetyNet]);

  const openBackupDialog = useCallback(() => {
    if (backupSavingRef.current || !online) return;
    setBackupError('');
    setBackupDialogOpen(true);
  }, [online]);

  const closeBackupDialog = useCallback(() => {
    if (backupSavingRef.current) return;
    setBackupDialogOpen(false);
  }, []);

  const confirmBackup = useCallback(async () => {
    if (backupSavingRef.current || !online || !client || !safetyActionsEnabled) return;
    backupSavingRef.current = true;
    setBackupSaving(true);
    setBackupSlow(false);
    setBackupError('');
    if (backupSlowTimerRef.current !== null) clearTimeout(backupSlowTimerRef.current);
    backupSlowTimerRef.current = setTimeout(() => {
      backupSlowTimerRef.current = null;
      if (mountedRef.current) setBackupSlow(true);
    }, 10000);
    try {
      const body = buildManualExportBody();
      const result = await invokeDashboardFunction(client, 'backup-export', body);
      if (!mountedRef.current) return;
      if (result && result.ok && result.data && result.data.ok === true) {
        setBackupResult(buildManualBackupResult(result.data));
        setBackupError('');
        setBackupDialogOpen(false);
        showToast('Manual backup created.');
        await loadSafetyNet();
      } else {
        const code =
          result && result.data && typeof result.data.error === 'string'
            ? result.data.error
            : '';
        setBackupError(mapBackupError(code));
        setBackupDialogOpen(false);
      }
    } catch {
      if (mountedRef.current) {
        setBackupError(mapBackupError('network_error'));
        setBackupDialogOpen(false);
      }
    } finally {
      if (backupSlowTimerRef.current !== null) {
        clearTimeout(backupSlowTimerRef.current);
        backupSlowTimerRef.current = null;
      }
      backupSavingRef.current = false;
      if (mountedRef.current) {
        setBackupSaving(false);
        setBackupSlow(false);
      }
    }
  }, [online, client, safetyActionsEnabled, showToast, loadSafetyNet]);

  useEffect(() => {
    const dialog = uploadDialogRef.current;
    if (uploadDialogOpen) {
      if (dialog) {
        if (typeof dialog.showModal === 'function') {
          if (!dialog.open) {
            try {
              dialog.showModal();
            } catch {
              if (typeof dialog.setAttribute === 'function') dialog.setAttribute('open', '');
            }
          }
        } else if (typeof dialog.setAttribute === 'function') {
          dialog.setAttribute('open', '');
        }
      }
      const target = uploadConfirmRef.current;
      if (target && typeof target.focus === 'function') target.focus();
    } else {
      if (dialog) {
        if (typeof dialog.close === 'function' && dialog.open) {
          try {
            dialog.close();
          } catch {
            // Ignore close errors on browsers without full dialog support.
          }
        } else if (typeof dialog.removeAttribute === 'function') {
          dialog.removeAttribute('open');
        }
      }
      if (hadUploadOpenRef.current) {
        const opener = uploadOpenerRef.current;
        if (opener && typeof opener.focus === 'function') opener.focus();
      }
    }
    hadUploadOpenRef.current = uploadDialogOpen;
  }, [uploadDialogOpen]);

  useEffect(() => {
    const dialog = backupDialogRef.current;
    if (backupDialogOpen) {
      if (dialog) {
        if (typeof dialog.showModal === 'function') {
          if (!dialog.open) {
            try {
              dialog.showModal();
            } catch {
              if (typeof dialog.setAttribute === 'function') dialog.setAttribute('open', '');
            }
          }
        } else if (typeof dialog.setAttribute === 'function') {
          dialog.setAttribute('open', '');
        }
      }
      const target = backupConfirmRef.current;
      if (target && typeof target.focus === 'function') target.focus();
    } else {
      if (dialog) {
        if (typeof dialog.close === 'function' && dialog.open) {
          try {
            dialog.close();
          } catch {
            // Ignore close errors on browsers without full dialog support.
          }
        } else if (typeof dialog.removeAttribute === 'function') {
          dialog.removeAttribute('open');
        }
      }
      if (hadBackupOpenRef.current) {
        const opener = backupOpenerRef.current;
        if (opener && typeof opener.focus === 'function') opener.focus();
      }
    }
    hadBackupOpenRef.current = backupDialogOpen;
  }, [backupDialogOpen]);

  function handleDialogKeyDown(event, dialogRef, saving, closeDialog) {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (saving) return;
      closeDialog();
      return;
    }
    if (event.key !== 'Tab' || !dialogRef.current) return;
    const focusable = dialogRef.current.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), a[href], select:not([disabled]), textarea:not([disabled])',
    );
    if (focusable.length === 0) return;
    const doc = dialogRef.current.ownerDocument;
    const active = doc ? doc.activeElement : null;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && active === first) {
      event.preventDefault();
      if (typeof last.focus === 'function') last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      if (typeof first.focus === 'function') first.focus();
    }
  }

  const handleUploadCancelEvent = useCallback((event) => {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    if (uploadSavingRef.current) return;
    setUploadDialogOpen(false);
  }, []);

  const handleBackupCancelEvent = useCallback((event) => {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    if (backupSavingRef.current) return;
    setBackupDialogOpen(false);
  }, []);

  const jobHealth = useMemo(() => {
    if (!safetyEnabled) return null;
    return summariseJobHealth({
      jobRunsByJob,
      settings: gateSettings || {},
      now: new Date(),
    });
  }, [safetyEnabled, jobRunsByJob, gateSettings, safetyLoadedAt, safetyLoadedOnce]);

  const latestJobRun = useCallback(
    (jobId) => {
      const rows = jobRunsByJob && jobRunsByJob[jobId];
      return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
    },
    [jobRunsByJob],
  );

  const jobHealthRow = useCallback(
    (jobId) => {
      if (!jobHealth || !Array.isArray(jobHealth.rows)) return null;
      return jobHealth.rows.find((row) => row.job === jobId) || null;
    },
    [jobHealth],
  );

  const skipLink = (
    <a className="p8-skip-link" href="#main-content">
      Skip to main content
    </a>
  );

  const footer = (
    <footer className="p8-footer">
      <p>{FOOTER_TIMEZONE_COPY}</p>
      <p>{SUPPORT_COPY}</p>
    </footer>
  );

  if (status !== 'active') {
    return (
      <>
        {skipLink}
        <main id="main-content" className="p8-page">
          <p role="status" aria-live="polite">
            Checking session…
          </p>
        </main>
      </>
    );
  }

  if (!hasAccess) {
    return (
      <>
        {skipLink}
        <main id="main-content" className="p8-page">
          <header className="p8-header">
            <h1 className="p8-page-title">Reports</h1>
            <p className="p8-subtitle">
              What callers ask, how calls end, what the line costs, and how the phone line is
              running.
            </p>
          </header>
          <p className="p8-banner p8-banner-warning" role="alert">
            {NO_PERMISSION_COPY}
          </p>
          {footer}
        </main>
      </>
    );
  }

  if (!loadedOnce || appliedRange === null) {
    return (
      <>
        {skipLink}
        <main id="main-content" className="p8-page">
          <header className="p8-header">
            <h1 className="p8-page-title">Reports</h1>
            <p className="p8-subtitle">
              What callers ask, how calls end, what the line costs, and how the phone line is
              running.
            </p>
          </header>
          <div className="p8-skeleton p8-skeleton-card" aria-hidden="true" />
          <div className="p8-skeleton p8-skeleton-card" aria-hidden="true" />
          <div className="p8-skeleton p8-skeleton-card" aria-hidden="true" />
          <p role="status" aria-live="polite">Loading Reports…</p>
          {footer}
        </main>
      </>
    );
  }

  const volumeState = cardStates.volume;
  const intentsState = cardStates.intents;
  const productsState = cardStates.products;
  const outcomesState = cardStates.outcomes;
  const unansweredState = cardStates.unanswered;
  const capacityState = cardStates.capacity;
  const walletState = cardStates.wallet;

  const volumeData = volumeState.data;
  const intentsData = intentsState.data;
  const productsData = productsState.data;
  const outcomesData = outcomesState.data;
  const unansweredData = unansweredState.data;
  const capacityData = capacityState.data;
  const walletData = walletState.data;

  const whenTotalRaw = Number(volumeData && volumeData.total_calls);
  const whenTotal = Number.isFinite(whenTotalRaw) && whenTotalRaw > 0 ? whenTotalRaw : 0;
  const hourRows = buildHourRows(volumeData);
  const weekdayRows = buildWeekdayRows(volumeData);
  const busiest = volumeData && volumeData.busiest && typeof volumeData.busiest === 'object' ? volumeData.busiest : null;
  const whenEmpty = whenTotal === 0;

  const intentTotalRaw = Number(intentsData && intentsData.total_calls);
  const intentTotal = Number.isFinite(intentTotalRaw) && intentTotalRaw > 0 ? intentTotalRaw : 0;
  const intentRows = buildIntentRows(intentsData);
  const intentChartRows = intentRows
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count);
  const intentsEmpty = intentTotal === 0;

  const outcomeRows = buildOutcomeRows(outcomesData);
  const outcomeTotal = outcomeRows.reduce((sum, row) => sum + row.count, 0);
  const outcomeDayRows = Array.isArray(outcomesData && outcomesData.outcome_groups_by_day)
    ? outcomesData.outcome_groups_by_day
    : [];
  const outcomesEmpty = outcomeTotal === 0 && outcomeDayRows.every((row) =>
    OUTCOME_GROUPS.every((group) => !(Number(row && row[group.key]) > 0)),
  );

  const rawBrands = Array.isArray(productsData && productsData.brands) ? productsData.brands : [];
  const brandRows = rawBrands
    .map((row, index) => {
      if (!row || typeof row !== 'object') return null;
      const countRaw = Number(row.count);
      return {
        key: `${row.brand || ''}-${row.series || ''}-${row.product_category || ''}-${index}`,
        brand: typeof row.brand === 'string' ? row.brand.trim() : '',
        series: typeof row.series === 'string' ? row.series.trim() : '',
        product_category: typeof row.product_category === 'string' ? row.product_category.trim() : '',
        count: Number.isFinite(countRaw) && countRaw > 0 ? countRaw : 0,
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.count - a.count);
  const brandsEmpty = brandRows.length === 0;
  const brandRowsTop = brandRows.slice(0, 20);
  const brandMax = Math.max(1, ...brandRowsTop.map((row) => row.count));

  const estimatesView = estimateLocationRows(productsData);
  const estimatesEmpty = estimatesView.total === 0;
  const outsideEstimates = Array.isArray(productsData && productsData.outside_estimates)
    ? productsData.outside_estimates
    : [];

  const visitRows = buildVisitRows(productsData);
  const visitsEmpty = visitRows.length === 0;

  const unansweredGroups = Array.isArray(unansweredData && unansweredData.groups)
    ? unansweredData.groups
    : [];
  const unansweredTotalRaw = Number(unansweredData && unansweredData.total);
  const unansweredTotal =
    Number.isFinite(unansweredTotalRaw) && unansweredTotalRaw >= unansweredGroups.length
      ? unansweredTotalRaw
      : unansweredGroups.length;
  const unansweredCapped = unansweredTotal > unansweredGroups.length && unansweredGroups.length >= 50;
  const unansweredEmpty = unansweredGroups.length === 0;

  const priceInfo =
    productsData && productsData.price && typeof productsData.price === 'object'
      ? productsData.price
      : {};
  const priceEnquiries = Number.isFinite(Number(priceInfo.price_enquiries))
    ? Math.max(0, Number(priceInfo.price_enquiries))
    : 0;
  const quotedCalls = Number.isFinite(Number(priceInfo.quoted_calls))
    ? Math.max(0, Number(priceInfo.quoted_calls))
    : 0;
  const mismatchCount = Number.isFinite(Number(priceInfo.mismatch_count))
    ? Math.max(0, Number(priceInfo.mismatch_count))
    : 0;
  const mismatchRows = Array.isArray(productsData && productsData.mismatches)
    ? productsData.mismatches
    : [];
  const mismatchDiscrepancy =
    (mismatchCount > 0 && mismatchRows.length === 0) ||
    (mismatchCount === 0 && mismatchRows.length > 0);

  const aht =
    outcomesData && outcomesData.aht && typeof outcomesData.aht === 'object'
      ? outcomesData.aht
      : null;
  const ahtAverageRaw = aht ? Number(aht.average_sec) : null;
  const ahtAverage =
    ahtAverageRaw !== null && Number.isFinite(ahtAverageRaw) ? ahtAverageRaw : null;
  const ahtIncluded = aht && Number.isFinite(Number(aht.included_calls)) ? Number(aht.included_calls) : 0;
  const ahtTotalRaw = aht ? Number(aht.total_duration_sec) : 0;
  const ahtTotal = Number.isFinite(ahtTotalRaw) ? ahtTotalRaw : 0;
  const ahtEmpty = ahtAverage === null || ahtIncluded === 0;

  const sentimentRows = buildSentimentRows(outcomesData);
  const sentimentTotal = sentimentRows.reduce((sum, row) => sum + row.count, 0);
  const negativeCount = sentimentRows.find((row) => row.sentiment === 'negative')?.count || 0;
  const sentimentEmpty = sentimentTotal === 0;

  const repeatInfo =
    outcomesData && outcomesData.repeat && typeof outcomesData.repeat === 'object'
      ? outcomesData.repeat
      : null;
  const repeatCallers = repeatInfo && Number.isFinite(Number(repeatInfo.repeat_callers))
    ? Math.max(0, Number(repeatInfo.repeat_callers))
    : 0;
  const callsFromRepeat = repeatInfo && Number.isFinite(Number(repeatInfo.calls_from_repeat_callers))
    ? Math.max(0, Number(repeatInfo.calls_from_repeat_callers))
    : 0;
  const totalCallers = repeatInfo && Number.isFinite(Number(repeatInfo.total_callers))
    ? Math.max(0, Number(repeatInfo.total_callers))
    : 0;
  const repeatEmpty = repeatCallers === 0;

  const costInfo =
    access.cost && outcomesData && outcomesData.cost && typeof outcomesData.cost === 'object'
      ? outcomesData.cost
      : null;
  const dailySpend = Array.isArray(costInfo && costInfo.daily_spend) ? costInfo.daily_spend : [];
  const spendLineItems = dailySpend.map((row) => ({
    key: row && row.date ? row.date : String(row && row.date),
    label: formatShortDateLabel(row && row.date),
    value: Number(row && row.amount) || 0,
  }));
  const avgChargeRaw = costInfo ? Number(costInfo.avg_charge) : null;
  const avgCharge =
    avgChargeRaw !== null && Number.isFinite(avgChargeRaw) ? avgChargeRaw : null;
  const costBilledCalls = costInfo && Number.isFinite(Number(costInfo.billed_calls))
    ? Math.max(0, Number(costInfo.billed_calls))
    : 0;
  const costEmpty = !costInfo || costBilledCalls === 0;

  const capacityLimitValue =
    capacityData &&
    capacityData.limit &&
    typeof capacityData.limit === 'object' &&
    Number.isFinite(Number(capacityData.limit.purchased)) &&
    Number(capacityData.limit.purchased) > 0
      ? Number(capacityData.limit.purchased)
      : null;
  const capacityPeak =
    capacityData && capacityData.peak && typeof capacityData.peak === 'object'
      ? capacityData.peak
      : null;
  const capacityPeakConcurrent =
    capacityPeak && Number.isFinite(Number(capacityPeak.concurrent))
      ? Math.max(0, Number(capacityPeak.concurrent))
      : 0;
  const capacityStatusResult =
    capacityLimitValue !== null ? capacityStatus(capacityPeakConcurrent, capacityLimitValue) : null;
  const capacityThresholdValue =
    capacityData && Number.isFinite(Number(capacityData.threshold_value))
      ? Number(capacityData.threshold_value)
      : capacityStatusResult
        ? capacityStatusResult.thresholdValue
        : null;
  const capacityDailyPeaks = Array.isArray(capacityData && capacityData.daily_peaks)
    ? capacityData.daily_peaks
    : [];
  const capacityWeeks = Array.isArray(capacityData && capacityData.weeks)
    ? capacityData.weeks
    : [];
  const capacityEmpty = capacityData ? capacityPeak === null : false;

  const volumeReady = Boolean(volumeData && !volumeState.error);
  const intentsReady = Boolean(intentsData && !intentsState.error);
  const productsReady = Boolean(productsData && !productsState.error);
  const hourMax = Math.max(1, ...hourRows.map((row) => row.count));
  const topIntent = intentChartRows[0] || null;
  const topIntentShare =
    topIntent && intentTotal > 0 ? formatShare(topIntent.count, intentTotal) : '';
  const topIntents = intentChartRows.slice(0, 3);
  const topIntentMax = Math.max(1, ...topIntents.map((row) => row.count));
  const estimateInsideCount = Number(estimatesView.rows[0]?.count) || 0;
  const estimateOutsideCount = Number(estimatesView.rows[1]?.count) || 0;
  const estimateUnknownCount = Number(estimatesView.rows[2]?.count) || 0;
  const estimateNotRecordedCount = Number(estimatesView.rows[3]?.count) || 0;
  const estimateSplitTotal = Math.max(1, estimatesView.total);
  const estimateSplitWidth = (count) =>
    estimatesView.total > 0 ? Math.round((count / estimateSplitTotal) * 100) : 0;
  const visitTotal = visitRows.reduce((sum, row) => sum + row.count, 0);
  const visitTopRows = visitRows
    .slice()
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);
  const topVisit = visitTopRows[0] || null;
  const visitBarMax = Math.max(1, ...visitTopRows.map((row) => row.count));

  const analyticsTabs = ANALYTICS_TAB_DEFS.filter((tab) => {
    if (tab.key === 'costs') return access.cost || access.capacity;
    if (tab.key === 'safety') return safetyEnabled;
    return true;
  });
  const currentView = analyticsTabs.some((tab) => tab.key === activeView)
    ? activeView
    : 'callers';

  const staleTime = lastLoadedAt || safetyLoadedAt;
  const staleLabel = staleTime
    ? `Updated ${formatRelativeTime(staleTime, Date.now())}`
    : '';

  const latestLostCallRun = latestJobRun('lost-call-check');
  const lostCallRow = jobHealthRow('lost-call-check');
  const latestArchiveRun = latestJobRun('audio-archive');
  const archiveGate = jobGateState('audio-archive', gateSettings || {});
  const archiveInfo = archiveSummary(latestArchiveRun ? latestArchiveRun.detail : null, gateSettings);
  const latestMaintenanceRun = latestJobRun('daily-maintenance');
  const maintenanceInfo = maintenanceSummary(latestMaintenanceRun ? latestMaintenanceRun.detail : null);
  const latestExportRun = latestJobRun('weekly-export');
  const exportInfo = exportSummary(latestExportRun ? latestExportRun.detail : null);
  const audioMode = archiveGate.audioMode || archiveInfo.audioMode;
  const audioCapMb = archiveInfo.cap_mb || archiveGate.capMb || 600;

  return (
    <>
      {skipLink}
      <main id="main-content" className="p8-page">
        <header className="p8-header">
          <div className="p8-header-row">
            <div>
              <h1 className="p8-page-title">Reports</h1>
              <p className="p8-subtitle">
                What callers ask, how calls end, what the line costs, and how the phone line is
                running.
              </p>
            </div>
            <div className="p8-header-meta">
              <span className="p8-chip p8-chip-neutral">{ROLE_LABELS[role] || ''}</span>
              {staleTime ? (
                <time className="p8-meta" dateTime={staleTime} title={formatDateTime(staleTime)}>
                  <span tabIndex={0}>{staleLabel}</span>
                </time>
              ) : null}
              <button
                type="button"
                className="p8-btn p8-btn-secondary"
                onClick={handleRefresh}
                disabled={refreshing || safetyLoading}
              >
                Refresh
              </button>
            </div>
          </div>
          {role === 'viewer' ? <p className="p8-note">{VIEWER_NOTE}</p> : null}
        </header>

        {!online ? (
          <p className="p8-banner p8-banner-warning" role="status">
            {OFFLINE_COPY}
          </p>
        ) : null}

        {toast ? (
          <div className="p8-toast" role="status" aria-live="polite">
            {toast}
          </div>
        ) : null}

        <section className="p8-card p8-range-row" aria-labelledby="report-range-heading">
          <div className="p8-range-head">
            <div className="p8-range-title">
              <h2 className="p8-section-title" id="report-range-heading">
                Date range (IST calendar days)
              </h2>
              {appliedRange ? (
                <p className="p8-range-span">
                  {formatDateLabel(appliedRange.from)} to {formatDateLabel(appliedRange.to)}
                </p>
              ) : null}
            </div>
            <div className="p8-date-chips" role="group" aria-label="Date range (IST calendar days)">
              {RANGE_CHIP_LABELS.map((presetLabel) => (
                <button
                  key={presetLabel}
                  type="button"
                  aria-pressed={rangePreset === presetLabel}
                  onClick={() => handlePreset(presetLabel)}
                  disabled={refreshing}
                >
                  {presetLabel}
                </button>
              ))}
            </div>
          </div>
          {rangePreset === 'Custom' ? (
            <div className="p8-date-custom">
              <div className="p8-field">
                <label className="p8-label" htmlFor="report-date-from">
                  From
                </label>
                <input
                  id="report-date-from"
                  className="p8-input"
                  type="date"
                  value={customFrom}
                  onChange={(event) => setCustomFrom(event.target.value)}
                  disabled={refreshing}
                />
              </div>
              <div className="p8-field">
                <label className="p8-label" htmlFor="report-date-to">
                  To
                </label>
                <input
                  id="report-date-to"
                  className="p8-input"
                  type="date"
                  value={customTo}
                  onChange={(event) => setCustomTo(event.target.value)}
                  disabled={refreshing}
                />
              </div>
              <button
                type="button"
                className="p8-btn p8-btn-primary"
                onClick={handleApplyCustom}
                disabled={refreshing}
              >
                Apply
              </button>
            </div>
          ) : null}
          {rangeError ? (
            <p className="p8-banner p8-banner-danger" role="alert">
              {rangeError}
            </p>
          ) : null}
          <p className="p8-muted">
            Calls are counted by start time in the selected IST date range. Each card loads
            independently; a failed card never shows zeros as data.
          </p>
        </section>

        <section className="p8-analytics-kpis" aria-label="Analytics summary">
          <article className="p8-kpi-tile">
            <div className="p8-kpi-head">
              <span className="p8-kpi-icon" aria-hidden="true">
                <KpiGlyph kind="calls" />
              </span>
              <span className="p8-kpi-label">Call volume</span>
            </div>
            <p className="p8-kpi-value p8-numeric">{volumeReady ? whenTotal : '—'}</p>
            <p className="p8-kpi-sub">
              {volumeReady
                ? busiest
                  ? `Peak ${formatHourRange(busiest.hour)} IST`
                  : whenTotal > 0
                    ? 'Selected range'
                    : 'No calls in range'
                : volumeState.loading
                  ? 'Loading...'
                  : 'Unavailable'}
            </p>
            <div className="p8-kpi-spark" aria-hidden="true">
              {hourRows.map((row) => {
                const height =
                  volumeReady && row.count > 0
                    ? Math.max(10, Math.round((row.count / hourMax) * 100))
                    : 8;
                return (
                  <span
                    key={row.hour}
                    className="p8-kpi-spark-bar"
                    style={{ height: `${height}%` }}
                  />
                );
              })}
            </div>
          </article>

          <article className="p8-kpi-tile">
            <div className="p8-kpi-head">
              <span className="p8-kpi-icon" aria-hidden="true">
                <KpiGlyph kind="intent" />
              </span>
              <span className="p8-kpi-label">Top intent</span>
            </div>
            <p className="p8-kpi-value p8-kpi-value-text">
              {intentsReady
                ? topIntent
                  ? topIntent.label
                  : intentsEmpty
                    ? 'No calls'
                    : 'Not recorded'
                : '—'}
            </p>
            <p className="p8-kpi-sub">
              {intentsReady
                ? topIntent
                  ? `${topIntent.count} calls | ${topIntentShare}`
                  : intentsEmpty
                    ? 'Selected range'
                    : 'No stored intent'
                : intentsState.loading
                  ? 'Loading...'
                  : 'Unavailable'}
            </p>
            <div className="p8-kpi-bars" aria-hidden="true">
              {topIntents.length > 0 && intentsReady ? (
                topIntents.map((row) => (
                  <span className="p8-kpi-bar-row" key={row.intent}>
                    <span
                      className="p8-kpi-bar"
                      style={{
                        width: `${Math.max(8, Math.round((row.count / topIntentMax) * 100))}%`,
                      }}
                    />
                  </span>
                ))
              ) : (
                <>
                  <span className="p8-kpi-bar-row">
                    <span className="p8-kpi-bar" style={{ width: '64%' }} />
                  </span>
                  <span className="p8-kpi-bar-row">
                    <span className="p8-kpi-bar" style={{ width: '42%' }} />
                  </span>
                  <span className="p8-kpi-bar-row">
                    <span className="p8-kpi-bar" style={{ width: '26%' }} />
                  </span>
                </>
              )}
            </div>
          </article>

          <article className="p8-kpi-tile">
            <div className="p8-kpi-head">
              <span className="p8-kpi-icon" aria-hidden="true">
                <KpiGlyph kind="estimates" />
              </span>
              <span className="p8-kpi-label">Estimate requests</span>
            </div>
            <p className="p8-kpi-value p8-numeric">
              {productsReady ? estimatesView.total : '—'}
            </p>
            <p className="p8-kpi-sub">
              {productsReady
                ? `Inside ${estimateInsideCount} | Outside ${estimateOutsideCount}`
                : productsState.loading
                  ? 'Loading...'
                  : 'Unavailable'}
            </p>
            <div className="p8-kpi-split" aria-hidden="true">
              <span
                className="p8-kpi-split-seg"
                data-part="a"
                style={{ width: `${estimateSplitWidth(estimateInsideCount)}%` }}
              />
              <span
                className="p8-kpi-split-seg"
                data-part="b"
                style={{ width: `${estimateSplitWidth(estimateOutsideCount)}%` }}
              />
              <span
                className="p8-kpi-split-seg"
                data-part="c"
                style={{ width: `${estimateSplitWidth(estimateUnknownCount)}%` }}
              />
              <span
                className="p8-kpi-split-seg"
                data-part="d"
                style={{ width: `${estimateSplitWidth(estimateNotRecordedCount)}%` }}
              />
            </div>
          </article>

          <article className="p8-kpi-tile">
            <div className="p8-kpi-head">
              <span className="p8-kpi-icon" aria-hidden="true">
                <KpiGlyph kind="visits" />
              </span>
              <span className="p8-kpi-label">Planned visits</span>
            </div>
            <p className="p8-kpi-value p8-numeric">{productsReady ? visitTotal : '—'}</p>
            <p className="p8-kpi-sub">
              {productsReady
                ? topVisit
                  ? `Top: ${topVisit.label}`
                  : visitTotal > 0
                    ? 'Selected range'
                    : 'No planned visits'
                : productsState.loading
                  ? 'Loading...'
                  : 'Unavailable'}
            </p>
            <div className="p8-kpi-bars" aria-hidden="true">
              {visitTopRows.length > 0 && productsReady ? (
                visitTopRows.map((row) => (
                  <span className="p8-kpi-bar-row" key={row.key}>
                    <span
                      className="p8-kpi-bar"
                      data-part="b"
                      style={{
                        width: `${Math.max(8, Math.round((row.count / visitBarMax) * 100))}%`,
                      }}
                    />
                  </span>
                ))
              ) : (
                <>
                  <span className="p8-kpi-bar-row">
                    <span className="p8-kpi-bar" data-part="b" style={{ width: '58%' }} />
                  </span>
                  <span className="p8-kpi-bar-row">
                    <span className="p8-kpi-bar" data-part="b" style={{ width: '36%' }} />
                  </span>
                  <span className="p8-kpi-bar-row">
                    <span className="p8-kpi-bar" data-part="b" style={{ width: '22%' }} />
                  </span>
                </>
              )}
            </div>
          </article>
        </section>

        <nav className="p8-analytics-tabs" ref={analyticsTabsRef} aria-label="Analytics views">
          {analyticsTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={
                currentView === tab.key
                  ? 'p8-analytics-tab p8-analytics-tab-active'
                  : 'p8-analytics-tab'
              }
              aria-pressed={currentView === tab.key}
              onClick={() => handleAnalyticsTab(tab.key)}
            >
              <AnalyticsTabIcon name={tab.key} />
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>

        <section className="p8-card" id="report-when" hidden={currentView !== 'callers'} aria-labelledby="report-when-title">
          <div className="p8-card-head">
            <h2 className="p8-title" id="report-when-title">
              {QUESTION_WHEN}
            </h2>
            <div className="p8-inline-list">
              <ViewToggle
                label="When do people call? view"
                options={[
                  { label: 'Chart', value: 'chart' },
                  { label: 'Table', value: 'table' },
                ]}
                value={viewFor('report-when')}
                onChange={(value) => setCardView('report-when', value)}
              />
              <ExportButton
                question={QUESTION_WHEN}
                disabled={cardIsBusy(volumeState)}
                onExport={() =>
                  handleExport(
                    'report-when.csv',
                    [
                      { key: 'kind', label: 'Kind' },
                      { key: 'label', label: 'Hour or weekday (IST)' },
                      { key: 'calls', label: 'Calls' },
                    ],
                    exportRowsWhen(volumeData),
                  )
                }
              />
            </div>
          </div>
          <p className="p8-muted">
            Inbound calls started in the selected IST date range; hours and weekdays are IST. 'By
            day' means weekday.
          </p>
          {cardStatusView(volumeState, QUESTION_WHEN, () => retryCard('volume'))}
          {volumeData && !volumeState.error ? (
            <>
              <p className="p8-meta">Total calls {whenTotal}</p>
              {whenEmpty ? (
                <EmptyState
                  title="No calls in this range."
                  body="Choose a wider date range or change the date chips."
                />
              ) : viewFor('report-when') === 'table' ? (
                <div className="p8-detail-stack">
                  <div className="p8-table-wrap">
                    <table className="p8-table p8-table--cards">
                      <thead>
                        <tr>
                          <th scope="col">Hour (IST)</th>
                          <th scope="col">Calls</th>
                        </tr>
                      </thead>
                      <tbody>
                        {hourRows.map((row) => (
                          <tr key={row.hour}>
                            <td data-label="Hour (IST)" data-primary="true">
                              {`${pad2(row.hour)}:00`}
                            </td>
                            <td
                              data-label="Calls"
                              className={row.count === 0 ? 'p8-numeric p8-muted' : 'p8-numeric'}
                            >
                              {row.count}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="p8-table-wrap">
                    <table className="p8-table p8-table--cards">
                      <thead>
                        <tr>
                          <th scope="col">Weekday (IST)</th>
                          <th scope="col">Calls</th>
                        </tr>
                      </thead>
                      <tbody>
                        {weekdayRows.map((row) => (
                          <tr key={row.weekday}>
                            <td data-label="Weekday (IST)" data-primary="true">
                              {row.label}
                            </td>
                            <td
                              data-label="Calls"
                              className={row.count === 0 ? 'p8-numeric p8-muted' : 'p8-numeric'}
                            >
                              {row.count}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="p8-detail-stack">
                  {busiest ? (
                    <p className="p8-banner p8-banner-info">
                      Busiest hour: {formatHourRange(busiest.hour)} IST ({Number(busiest.count) || 0}{' '}
                      calls)
                    </p>
                  ) : null}
                  <figure className="p8-stack">
                    <figcaption className="p8-label">By hour (IST)</figcaption>
                    <VerticalBarChart
                      ariaLabel="Calls by hour in IST"
                      items={hourRows.map((row) => ({
                        key: row.hour,
                        label: pad2(row.hour),
                        fullLabel: `${pad2(row.hour)}:00`,
                        count: row.count,
                      }))}
                    />
                  </figure>
                  <figure className="p8-stack">
                    <figcaption className="p8-label">By weekday (IST)</figcaption>
                    <VerticalBarChart
                      ariaLabel="Calls by weekday in IST"
                      items={weekdayRows.map((row) => ({
                        key: row.weekday,
                        label: row.label,
                        fullLabel: row.label,
                        count: row.count,
                      }))}
                    />
                  </figure>
                </div>
              )}
            </>
          ) : null}
        </section>

        <section className="p8-card" id="report-intents" hidden={currentView !== 'callers'} aria-labelledby="report-intents-title">
          <div className="p8-card-head">
            <h2 className="p8-title" id="report-intents-title">
              {QUESTION_INTENTS}
            </h2>
            <div className="p8-inline-list">
              <ViewToggle
                label="What do callers want? view"
                options={[
                  { label: 'Chart', value: 'chart' },
                  { label: 'Table', value: 'table' },
                ]}
                value={viewFor('report-intents')}
                onChange={(value) => setCardView('report-intents', value)}
              />
              <ExportButton
                question={QUESTION_INTENTS}
                disabled={cardIsBusy(intentsState)}
                onExport={() =>
                  handleExport(
                    'report-intents.csv',
                    [
                      { key: 'intent', label: 'Intent' },
                      { key: 'calls', label: 'Calls' },
                      { key: 'share', label: 'Share' },
                    ],
                    exportRowsIntents(intentsData),
                  )
                }
              />
            </div>
          </div>
          <p className="p8-muted">
            One primary intent per call, from the extracted answer. Not recorded means no stored
            intent.
          </p>
          {cardStatusView(intentsState, QUESTION_INTENTS, () => retryCard('intents'))}
          {intentsData && !intentsState.error ? (
            intentsEmpty ? (
              <EmptyState
                title="No calls in this range."
                body="Choose a wider date range or change the date chips."
              />
            ) : viewFor('report-intents') === 'table' ? (
              <div className="p8-table-wrap">
                <table className="p8-table p8-table--cards">
                  <thead>
                    <tr>
                      <th scope="col">Intent</th>
                      <th scope="col">Calls</th>
                      <th scope="col">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {intentRows.map((row) => (
                      <tr key={row.intent}>
                        <td data-label="Intent" data-primary="true">
                          {row.label}
                        </td>
                        <td
                          data-label="Calls"
                          className={row.count === 0 ? 'p8-numeric p8-muted' : 'p8-numeric'}
                        >
                          {row.count}
                        </td>
                        <td data-label="Share" className="p8-numeric">
                          {formatShare(row.count, intentTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <HorizontalBarChart
                ariaLabel="Calls by intent, sorted by count"
                items={intentChartRows.map((row) => ({
                  key: row.intent,
                  label: row.label,
                  count: row.count,
                  display: `${row.count} · ${formatShare(row.count, intentTotal)}`,
                }))}
              />
            )
          ) : null}
        </section>

        <section className="p8-card" id="report-ending" hidden={currentView !== 'callers'} aria-labelledby="report-ending-title">
          <div className="p8-card-head">
            <h2 className="p8-title" id="report-ending-title">
              {QUESTION_ENDING}
            </h2>
            <div className="p8-inline-list">
              <ViewToggle
                label="How are calls ending? view"
                options={[
                  { label: 'Chart', value: 'chart' },
                  { label: 'Table', value: 'table' },
                ]}
                value={viewFor('report-ending')}
                onChange={(value) => setCardView('report-ending', value)}
              />
              <ExportButton
                question={QUESTION_ENDING}
                disabled={cardIsBusy(outcomesState)}
                onExport={() =>
                  handleExport(
                    'report-ending.csv',
                    [
                      { key: 'view', label: 'View' },
                      { key: 'label', label: 'Date or outcome' },
                      { key: 'handled_by_ai', label: 'Handled by AI' },
                      { key: 'request', label: 'Request' },
                      { key: 'handed_over', label: 'Handed over to a person' },
                      { key: 'cut_off', label: 'Cut off' },
                      { key: 'calls', label: 'Calls' },
                      { key: 'share', label: 'Share' },
                    ],
                    exportRowsOutcomes(outcomesData),
                  )
                }
              />
            </div>
          </div>
          <p className="p8-muted">
            Each call is counted once: Handled by AI, Request, Handed over to a person, or Cut off.
            Handled by AI includes info given, callback requested, visit planned and other; Request
            includes request created and message taken; Cut off includes abandoned and spam.
          </p>
          {cardStatusView(outcomesState, QUESTION_ENDING, () => retryCard('outcomes'))}
          {outcomesData && !outcomesState.error ? (
            outcomesEmpty ? (
              <EmptyState
                title="No calls in this range."
                body="Choose a wider date range or change the date chips."
              />
            ) : viewFor('report-ending') === 'table' ? (
              <div className="p8-detail-stack">
                <div className="p8-table-wrap">
                  <table className="p8-table p8-table--cards">
                    <thead>
                      <tr>
                        <th scope="col">Date</th>
                        <th scope="col">Handled by AI</th>
                        <th scope="col">Request</th>
                        <th scope="col">Handed over to a person</th>
                        <th scope="col">Cut off</th>
                      </tr>
                    </thead>
                    <tbody>
                      {outcomeDayRows.map((row) => (
                        <tr key={row.date}>
                          <td data-label="Date" data-primary="true">
                            {formatDateLabel(row.date)}
                          </td>
                          <td data-label="Handled by AI" className="p8-numeric">
                            {Number(row.handled_by_ai) || 0}
                          </td>
                          <td data-label="Request" className="p8-numeric">
                            {Number(row.request) || 0}
                          </td>
                          <td data-label="Handed over to a person" className="p8-numeric">
                            {Number(row.handed_over) || 0}
                          </td>
                          <td data-label="Cut off" className="p8-numeric">
                            {Number(row.cut_off) || 0}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="p8-table-wrap">
                  <table className="p8-table p8-table--cards">
                    <thead>
                      <tr>
                        <th scope="col">Outcome</th>
                        <th scope="col">Calls</th>
                        <th scope="col">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {outcomeRows.map((row) => (
                        <tr key={row.outcome}>
                          <td data-label="Outcome" data-primary="true">
                            {row.label}
                          </td>
                          <td
                            data-label="Calls"
                            className={row.count === 0 ? 'p8-numeric p8-muted' : 'p8-numeric'}
                          >
                            {row.count}
                          </td>
                          <td data-label="Share" className="p8-numeric">
                            {formatShare(row.count, outcomeTotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <StackedDayChart days={outcomeDayRows} />
            )
          ) : null}
        </section>

        <section className="p8-card" id="report-brands" hidden={currentView !== 'products'} aria-labelledby="report-brands-title">
          <div className="p8-card-head">
            <h2 className="p8-title" id="report-brands-title">
              {QUESTION_BRANDS}
            </h2>
            <div className="p8-inline-list">
              <ViewToggle
                label="Which brands and series do callers ask about? view"
                options={[
                  { label: 'With bars', value: 'bars' },
                  { label: 'Plain table', value: 'plain' },
                ]}
                value={viewFor('report-brands')}
                onChange={(value) => setCardView('report-brands', value)}
              />
              <ExportButton
                question={QUESTION_BRANDS}
                disabled={cardIsBusy(productsState)}
                onExport={() =>
                  handleExport(
                    'report-brands.csv',
                    [
                      { key: 'brand', label: 'Brand' },
                      { key: 'series', label: 'Series' },
                      { key: 'category', label: 'Product category' },
                      { key: 'calls', label: 'Calls' },
                    ],
                    exportRowsBrands(brandRows),
                  )
                }
              />
            </div>
          </div>
          <p className="p8-muted">
            Brand and series from extracted call answers, highest count first. Opening a row shows
            the matching calls. Series is not a current Calls filter.
          </p>
          {cardStatusView(productsState, QUESTION_BRANDS, () => retryCard('products'))}
          {productsData && !productsState.error ? (
            brandsEmpty ? (
              <EmptyState title="No brand or series was extracted in this range." />
            ) : (
              <>
                {brandRows.length > 20 ? (
                  <p className="p8-meta">
                    Showing top 20 of {brandRows.length} brands and series.
                  </p>
                ) : null}
                <div className="p8-table-wrap">
                  <table className="p8-table p8-table--cards">
                    <thead>
                      <tr>
                        <th scope="col">Brand</th>
                        <th scope="col">Series</th>
                        <th scope="col">Product category</th>
                        <th scope="col">Calls</th>
                      </tr>
                    </thead>
                    <tbody>
                      {brandRowsTop.map((row) => {
                        const href = row.brand
                          ? `/calls?brand=${encodeURIComponent(row.brand)}`
                          : row.product_category
                            ? `/calls?product_category=${encodeURIComponent(row.product_category)}`
                            : '/calls';
                        const barWidth =
                          row.count > 0
                            ? Math.max(2, Math.round((row.count / brandMax) * 100))
                            : 0;
                        return (
                          <tr key={row.key}>
                            <td data-label="Brand" data-primary="true">
                              <span>{row.brand || '—'}</span>{' '}
                              <Link href={href}>Open calls</Link>
                            </td>
                            <td data-label="Series">{row.series || '—'}</td>
                            <td data-label="Product category">
                              {row.product_category
                                ? humanizeEnum(row.product_category, 'product')
                                : '—'}
                            </td>
                            <td data-label="Calls" className="p8-numeric">
                              {viewFor('report-brands') === 'bars' ? (
                                <span className="p8-hbar-row">
                                  <span className="p8-hbar-track">
                                    <span
                                      className="p8-chart-bar"
                                      style={{ width: `${barWidth}%` }}
                                    />
                                  </span>
                                  <span className="p8-chart-label">{row.count}</span>
                                </span>
                              ) : (
                                row.count
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )
          ) : null}
        </section>

        <section className="p8-card" id="report-estimates" hidden={currentView !== 'products'} aria-labelledby="report-estimates-title">
          <div className="p8-card-head">
            <h2 className="p8-title" id="report-estimates-title">
              {QUESTION_ESTIMATES}
            </h2>
            <div className="p8-inline-list">
              <ViewToggle
                label="How many estimate requests, in and outside Vizag? view"
                options={[
                  { label: 'Numbers', value: 'numbers' },
                  { label: 'Table', value: 'table' },
                ]}
                value={viewFor('report-estimates')}
                onChange={(value) => setCardView('report-estimates', value)}
              />
              <ExportButton
                question={QUESTION_ESTIMATES}
                disabled={cardIsBusy(productsState)}
                onExport={() =>
                  handleExport(
                    'report-estimates.csv',
                    [
                      { key: 'kind', label: 'Row kind' },
                      { key: 'site_location', label: 'Site location' },
                      { key: 'calls', label: 'Calls' },
                      { key: 'call', label: 'Call' },
                      { key: 'place', label: 'Place' },
                      { key: 'requirements', label: 'Requirements' },
                    ],
                    exportRowsEstimates(productsData, canSeeOutsideList),
                  )
                }
              />
            </div>
          </div>
          <p className="p8-muted">
            Calls with house-construction intent or an estimate wanted. Outside-Vizag and unsure
            sites are collected and flagged, never refused.
          </p>
          {cardStatusView(productsState, QUESTION_ESTIMATES, () => retryCard('products'))}
          {productsData && !productsState.error ? (
            estimatesEmpty ? (
              <EmptyState title="No estimate requests in this range." />
            ) : (
              <div className="p8-detail-stack">
                <div className="p8-kpi-grid">
                  <div className="p8-stat-card">
                    <span className="p8-stat-card-label">Inside Vizag</span>
                    <span className="p8-big-number p8-numeric">
                      {estimatesView.rows[0].count}
                    </span>
                  </div>
                  <div className="p8-stat-card">
                    <span className="p8-stat-card-label">Outside Vizag</span>
                    <span className="p8-big-number p8-numeric">
                      {estimatesView.rows[1].count}
                    </span>
                  </div>
                </div>
                <div className="p8-table-wrap">
                  <table className="p8-table p8-table--cards">
                    <thead>
                      <tr>
                        <th scope="col">Site location</th>
                        <th scope="col">Calls</th>
                      </tr>
                    </thead>
                    <tbody>
                      {estimatesView.rows.map((row) => (
                        <tr key={row.key}>
                          <td data-label="Site location" data-primary="true">
                            {row.label}
                          </td>
                          <td data-label="Calls" className="p8-numeric">
                            {row.count}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="p8-meta">Total estimate requests {estimatesView.total}</p>
                {viewFor('report-estimates') === 'table' && canSeeOutsideList && outsideEstimates.length > 0 ? (
                  <div className="p8-table-wrap">
                    <table className="p8-table p8-table--cards">
                      <thead>
                        <tr>
                          <th scope="col">Call</th>
                          <th scope="col">Place</th>
                          <th scope="col">Requirements</th>
                          <th scope="col">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {outsideEstimates.map((row, index) => (
                          <tr key={`${row.call_id || 'outside'}-${index}`}>
                            <td data-label="Call" data-primary="true">
                              <Link href={`/call?id=${row.call_id}`}>
                                Call · {formatDateTime(row.started_at)}
                              </Link>
                            </td>
                            <td data-label="Place" lang={isTeluguText(row.place) ? 'te' : undefined}>
                              {row.place || '—'}
                            </td>
                            <td
                              data-label="Requirements"
                              lang={isTeluguText(row.requirements) ? 'te' : undefined}
                            >
                              {row.requirements || '—'}
                            </td>
                            <td data-label="Action">
                              <Link href={`/call?id=${row.call_id}`}>Open call</Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </div>
            )
          ) : null}
        </section>

        <section className="p8-card" id="report-visits" hidden={currentView !== 'products'} aria-labelledby="report-visits-title">
          <div className="p8-card-head">
            <h2 className="p8-title" id="report-visits-title">
              {QUESTION_VISITS}
            </h2>
            <div className="p8-inline-list">
              <ViewToggle
                label="Where do buyers plan to visit? view"
                options={[
                  { label: 'Chart', value: 'chart' },
                  { label: 'Table', value: 'table' },
                ]}
                value={viewFor('report-visits')}
                onChange={(value) => setCardView('report-visits', value)}
              />
              <ExportButton
                question={QUESTION_VISITS}
                disabled={cardIsBusy(productsState)}
                onExport={() =>
                  handleExport(
                    'report-visits.csv',
                    [
                      { key: 'branch', label: 'Branch' },
                      { key: 'visits', label: 'Planned visits' },
                      { key: 'share', label: 'Share' },
                    ],
                    (() => {
                      const total = visitRows.reduce((sum, row) => sum + row.count, 0);
                      return visitRows.map((row) => ({
                        branch: row.label,
                        visits: row.count,
                        share: formatShare(row.count, total),
                      }));
                    })(),
                  )
                }
              />
            </div>
          </div>
          <p className="p8-muted">
            Calls marked as a planned visit in the selected date range. Visit date is not stored
            separately, so planned visits are counted from calls in the selected range and this is
            not filtered to future dates.
          </p>
          {cardStatusView(productsState, QUESTION_VISITS, () => retryCard('products'))}
          {productsData && !productsState.error ? (
            visitsEmpty ? (
              <EmptyState title="No planned visits in this range." />
            ) : viewFor('report-visits') === 'table' ? (
              <div className="p8-table-wrap">
                <table className="p8-table p8-table--cards">
                  <thead>
                    <tr>
                      <th scope="col">Branch</th>
                      <th scope="col">Planned visits</th>
                      <th scope="col">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visitRows.map((row) => {
                      const total = visitRows.reduce((sum, item) => sum + item.count, 0);
                      return (
                        <tr key={row.key}>
                          <td data-label="Branch" data-primary="true">
                            {row.label}
                          </td>
                          <td data-label="Planned visits" className="p8-numeric">
                            {row.count}
                          </td>
                          <td data-label="Share" className="p8-numeric">
                            {formatShare(row.count, total)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <VerticalBarChart
                ariaLabel="Planned visits by branch"
                items={visitRows.map((row) => ({
                  key: row.key,
                  label: row.label,
                  fullLabel: row.label,
                  count: row.count,
                }))}
              />
            )
          ) : null}
        </section>

        <section className="p8-card" id="report-unanswered" hidden={currentView !== 'quality'} aria-labelledby="report-unanswered-title">
          <div className="p8-card-head">
            <h2 className="p8-title" id="report-unanswered-title">
              {QUESTION_UNANSWERED}
            </h2>
            <div className="p8-inline-list">
              <ExportButton
                question={QUESTION_UNANSWERED}
                disabled={cardIsBusy(unansweredState)}
                onExport={() =>
                  handleExport(
                    'report-unanswered.csv',
                    [
                      { key: 'question', label: 'Question' },
                      { key: 'count', label: 'Count' },
                      { key: 'last_seen', label: 'Last seen (IST)' },
                      { key: 'intent', label: 'Intent' },
                      { key: 'brand', label: 'Brand' },
                      { key: 'series', label: 'Series' },
                    ],
                    unansweredGroups.map((row) => ({
                      question: row.question,
                      count: row.count,
                      last_seen: formatDateTime(row.last_seen),
                      intent: humanizeEnum(row.intent, 'intent'),
                      brand: row.brand || '',
                      series: row.series || '',
                    })),
                  )
                }
              />
            </div>
          </div>
          <p className="p8-muted">
            Questions the agent could not answer, grouped by wording, to improve the price list and
            what the agent knows. No phone numbers are shown.
          </p>
          {cardStatusView(unansweredState, QUESTION_UNANSWERED, () => retryCard('unanswered'))}
          {unansweredData && !unansweredState.error ? (
            unansweredEmpty ? (
              <EmptyState title="No unanswered questions in this range." />
            ) : (
              <>
                {unansweredCapped ? (
                  <p className="p8-meta">Showing 50 of {unansweredTotal} groups.</p>
                ) : null}
                <div className="p8-table-wrap">
                  <table className="p8-table p8-table--cards">
                    <thead>
                      <tr>
                        <th scope="col">Question</th>
                        <th scope="col">Count</th>
                        <th scope="col">Last seen</th>
                        <th scope="col">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {unansweredGroups.map((row, index) => (
                        <tr key={`${row.latest_call_id || 'group'}-${index}`}>
                          <td data-label="Question" data-primary="true">
                            <span lang={isTeluguText(row.question) ? 'te' : undefined}>
                              {row.question}
                            </span>
                          </td>
                          <td data-label="Count" className="p8-numeric">
                            {Number(row.count) || 0}
                          </td>
                          <td data-label="Last seen">
                            <time
                              dateTime={row.last_seen}
                              title={formatDateTime(row.last_seen)}
                              tabIndex={0}
                            >
                              {formatRelativeTime(row.last_seen, Date.now())}
                            </time>
                          </td>
                          <td data-label="Action">
                            <span className="p8-cell-actions">
                              <Link href={`/call?id=${row.latest_call_id}`}>Open latest call</Link>
                              {canPriceList ? (
                                <Link href="/catalog">Add to the price list</Link>
                              ) : null}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )
          ) : null}
        </section>

        {access.cost ? (
          <section className="p8-card" id="report-cost" hidden={currentView !== 'costs'} aria-labelledby="report-cost-title">
            <div className="p8-card-head">
              <h2 className="p8-title" id="report-cost-title">
                {QUESTION_COST}
              </h2>
              <div className="p8-inline-list">
                <ViewToggle
                  label="What does the line cost? view"
                  options={[
                    { label: 'Chart', value: 'chart' },
                    { label: 'Table', value: 'table' },
                  ]}
                  value={viewFor('report-cost')}
                  onChange={(value) => setCardView('report-cost', value)}
                />
                <ExportButton
                  question={QUESTION_COST}
                  disabled={cardIsBusy(outcomesState) || cardIsBusy(walletState)}
                  onExport={() =>
                    handleExport(
                      'report-cost.csv',
                      [
                        { key: 'date', label: 'Date' },
                        { key: 'spend', label: 'Daily spend (₹)' },
                        { key: 'billed_calls', label: 'Billed calls' },
                        { key: 'average', label: 'Average cost per call (₹)' },
                      ],
                      dailySpend.map((row) => ({
                        date: formatDateLabel(row && row.date),
                        spend: Number.isFinite(Number(row && row.amount))
                          ? Number(row.amount)
                          : 0,
                        billed_calls: Number.isFinite(Number(row && row.billed_calls))
                          ? Number(row.billed_calls)
                          : 0,
                        average:
                          row && row.avg_charge !== null && row.avg_charge !== undefined
                            ? Number(row.avg_charge)
                            : '',
                      })),
                    )
                  }
                />
              </div>
            </div>
            <p className="p8-muted">
              Client-rate charges only: billed minutes × the client rate in force on the call date;
              unconnected outbound calls are not charged. Past calls keep their stored charge.
              Provider cost and margin are not stored or shown.
            </p>
            <p className="p8-note">{HONESTY_CLIENT_RATE}</p>
            <p className="p8-note">{HONESTY_CREDIT_NEVER_STOPS}</p>
            <p className="p8-note">{HONESTY_GST}</p>
            {outcomesState.error || walletState.error ? (
              <CardError
                code={outcomesState.error || walletState.error}
                title={QUESTION_COST}
                onRetry={() => {
                  retryCard('outcomes');
                  retryCard('wallet');
                }}
              />
            ) : null}
            {outcomesState.loading && !outcomesData ? <CardLoading title={QUESTION_COST} /> : null}
            {outcomesData && !outcomesState.error ? (
              <>
                <div className="p8-kpi-grid">
                  <div className="p8-stat-card">
                    <span className="p8-stat-card-label">Average cost per call</span>
                    <span className="p8-big-number p8-numeric">
                      {costInfo ? formatRupees(avgCharge) : '—'}
                    </span>
                  </div>
                  <div className="p8-stat-card">
                    <span className="p8-stat-card-label">Credit forecast</span>
                    <span className="p8-stat-card-value">{creditForecastCopy(walletData)}</span>
                    <span className="p8-stat-card-meta">
                      Days of credit left is estimated from recent average daily charges.
                    </span>
                  </div>
                </div>
                {costEmpty ? (
                  <EmptyState title="No charges in this range." />
                ) : viewFor('report-cost') === 'table' ? (
                  <div className="p8-table-wrap">
                    <table className="p8-table p8-table--cards">
                      <thead>
                        <tr>
                          <th scope="col">Date</th>
                          <th scope="col">Daily spend (₹)</th>
                          <th scope="col">Billed calls</th>
                          <th scope="col">Average cost per call (₹)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dailySpend.map((row, index) => (
                          <tr key={`${row && row.date ? row.date : 'day'}-${index}`}>
                            <td data-label="Date" data-primary="true">
                              {formatDateLabel(row && row.date)}
                            </td>
                            <td data-label="Daily spend (₹)" className="p8-numeric">
                              {formatRupees(row && row.amount)}
                            </td>
                            <td data-label="Billed calls" className="p8-numeric">
                              {Number(row && row.billed_calls) || 0}
                            </td>
                            <td data-label="Average cost per call (₹)" className="p8-numeric">
                              {row && row.avg_charge !== null && row.avg_charge !== undefined
                                ? formatRupees(row.avg_charge)
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <SingleLineChart
                    items={spendLineItems}
                    ariaLabel="Daily client-rate charges in rupees"
                    formatValue={(value) => formatRupees(value)}
                  />
                )}
                <p className="p8-meta">
                  <Link href="/credit">Open Credit</Link>
                </p>
              </>
            ) : null}
          </section>
        ) : null}

        {access.capacity ? (
          <section className="p8-card" id="report-limit" hidden={currentView !== 'costs'} aria-labelledby="report-limit-title">
            <div className="p8-card-head">
              <h2 className="p8-title" id="report-limit-title">
                {QUESTION_LIMIT}
              </h2>
              <div className="p8-inline-list">
                {capacityLimitValue !== null ? (
                  <ViewToggle
                    label="Are we near the call limit? view"
                    options={[
                      { label: 'Chart', value: 'chart' },
                      { label: 'Table', value: 'table' },
                    ]}
                    value={viewFor('report-limit')}
                    onChange={(value) => setCardView('report-limit', value)}
                  />
                ) : null}
                <ExportButton
                  question={QUESTION_LIMIT}
                  disabled={cardIsBusy(capacityState)}
                  onExport={() => {
                    if (capacityLimitValue !== null) {
                      const limit = capacityLimitValue;
                      const weekRows = capacityWeeks.map((week) => ({
                        view: 'week',
                        period: `${formatDateLabel(week && week.week_start)} – ${formatDateLabel(week && week.week_end)}`,
                        peak: Number(week && week.peak_concurrent) || 0,
                        peak_time: week && week.peak_at ? formatDateTime(week.peak_at) : '—',
                        share: formatShare(Number(week && week.peak_concurrent) || 0, limit),
                        status:
                          capacityStatus(Number(week && week.peak_concurrent) || 0, limit).label,
                      }));
                      const dayRows = capacityDailyPeaks.map((row) => ({
                        view: 'day',
                        period: formatDateLabel(row && row.date),
                        peak: Number(row && row.peak_concurrent) || 0,
                        peak_time: '',
                        share: '',
                        status: '',
                      }));
                      handleExport(
                        'report-limit.csv',
                        [
                          { key: 'view', label: 'View' },
                          { key: 'period', label: 'Date or week (IST)' },
                          { key: 'peak', label: 'Peak concurrent' },
                          { key: 'peak_time', label: 'Peak time' },
                          { key: 'share', label: 'Share of limit' },
                          { key: 'status', label: 'Status' },
                        ],
                        [...dayRows, ...weekRows],
                      );
                    } else {
                      handleExport(
                        'report-limit.csv',
                        [
                          { key: 'scenario', label: 'Scenario' },
                          { key: 'average', label: 'Average call length' },
                          { key: 'peak_hour', label: 'Peak-hour calls' },
                          { key: 'estimated', label: 'Estimated average simultaneous callers' },
                        ],
                        ['50 calls/day', '150 calls/day', '300 calls/day'].map((scenario) => ({
                          scenario,
                          average: '3 min — planning assumption',
                          peak_hour: 'Not yet supplied by the client',
                          estimated: 'Not calculated',
                        })),
                      );
                    }
                  }}
                />
              </div>
            </div>
            <p className="p8-muted">
              Estimated peak simultaneous inbound calls from overlapping start and end times,
              compared with 70% of the plan limit. Weekly peaks cover the last 8 weeks ending on the
              selected To date.
            </p>
            {cardStatusView(capacityState, QUESTION_LIMIT, () => retryCard('capacity'))}
            {capacityData && !capacityState.error ? (
              capacityLimitValue === null ? (
                <p className="p8-banner p8-banner-info">
                  The call limit is not configured, so peak calls cannot be compared with the plan
                  limit.
                </p>
              ) : capacityEmpty ? (
                <EmptyState title="No calls in this range." />
              ) : viewFor('report-limit') === 'table' ? (
                <div className="p8-detail-stack">
                  <dl className="p8-dl">
                    <div>
                      <dt>Purchased limit</dt>
                      <dd className="p8-numeric">{capacityLimitValue}</dd>
                    </div>
                    <div>
                      <dt>70% threshold</dt>
                      <dd className="p8-numeric">{capacityThresholdValue ?? '—'}</dd>
                    </div>
                  </dl>
                  <div className="p8-table-wrap">
                    <table className="p8-table p8-table--cards">
                      <thead>
                        <tr>
                          <th scope="col">Date</th>
                          <th scope="col">Peak simultaneous calls</th>
                        </tr>
                      </thead>
                      <tbody>
                        {capacityDailyPeaks.map((row) => (
                          <tr key={row.date}>
                            <td data-label="Date" data-primary="true">
                              {formatDateLabel(row.date)}
                            </td>
                            <td data-label="Peak simultaneous calls" className="p8-numeric">
                              {Number(row.peak_concurrent) || 0}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="p8-table-wrap">
                    <table className="p8-table p8-table--cards">
                      <thead>
                        <tr>
                          <th scope="col">Week (IST)</th>
                          <th scope="col">Peak concurrent</th>
                          <th scope="col">Peak time</th>
                          <th scope="col">Share of limit</th>
                          <th scope="col">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {capacityWeeks.map((week, index) => {
                          const weekPeak = Number(week && week.peak_concurrent) || 0;
                          const weekStatus = capacityStatus(weekPeak, capacityLimitValue);
                          return (
                            <tr key={`${week && week.week_start ? week.week_start : 'week'}-${index}`}>
                              <td data-label="Week (IST)" data-primary="true">
                                {formatDateLabel(week && week.week_start)} –{' '}
                                {formatDateLabel(week && week.week_end)}
                              </td>
                              <td data-label="Peak concurrent" className="p8-numeric">
                                {weekPeak}
                              </td>
                              <td data-label="Peak time">
                                {week && week.peak_at ? formatDateTime(week.peak_at) : '—'}
                              </td>
                              <td data-label="Share of limit" className="p8-numeric">
                                {formatShare(weekPeak, capacityLimitValue)}
                              </td>
                              <td data-label="Status">
                                <StatusChip status={weekStatus.label} tone={weekStatus.tone} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="p8-detail-stack">
                  {capacityStatusResult ? (
                    <div className="p8-inline-list">
                      <StatusChip
                        status={capacityStatusResult.label}
                        tone={capacityStatusResult.tone}
                      />
                      <span className="p8-meta">
                        Peak {capacityPeakConcurrent} of {capacityLimitValue} plan limit
                      </span>
                    </div>
                  ) : null}
                  {capacityStatusResult &&
                  (capacityStatusResult.status === 'near' ||
                    capacityStatusResult.status === 'at_limit') ? (
                    <p className="p8-banner p8-banner-warning" role="status">
                      Peak calls are at or above 70% of the plan limit ({capacityPeakConcurrent} of{' '}
                      {capacityLimitValue}). Confirm the Sarvam limit before launch; callers above
                      the limit are rejected and the missed-call check follows up.
                    </p>
                  ) : null}
                  {capacityPeak ? (
                    <p className="p8-meta">
                      Peak: {capacityPeakConcurrent} simultaneous calls at{' '}
                      {formatDateTime(capacityPeak.at)}
                    </p>
                  ) : null}
                  <CapacityLineChart
                    dailyPeaks={capacityDailyPeaks}
                    limit={capacityLimitValue}
                    thresholdValue={capacityThresholdValue ?? 0}
                  />
                </div>
              )
            ) : null}
            <div className="p8-detail-stack">
              <div className="p8-table-wrap">
                <table className="p8-table p8-table--cards">
                  <thead>
                    <tr>
                      <th scope="col">Scenario</th>
                      <th scope="col">Average call length</th>
                      <th scope="col">Peak-hour calls</th>
                      <th scope="col">Estimated average simultaneous callers</th>
                    </tr>
                  </thead>
                  <tbody>
                    {['50 calls/day', '150 calls/day', '300 calls/day'].map((scenario) => (
                      <tr key={scenario}>
                        <td data-label="Scenario" data-primary="true">
                          {scenario}
                        </td>
                        <td data-label="Average call length">3 min — planning assumption</td>
                        <td data-label="Peak-hour calls">Not yet supplied by the client</td>
                        <td data-label="Estimated average simultaneous callers">Not calculated</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="p8-muted">{HONESTY_CAPACITY}</p>
              <p className="p8-meta">
                Measured peak calls are the authoritative check against the plan limit. A
                4-concurrent PAYG plan rejects the 5th simultaneous caller; the missed-call check
                follows up.
              </p>
            </div>
          </section>
        ) : null}

        <section className="p8-detail-stack" hidden={currentView !== 'quality'} aria-labelledby="report-more-heading">
          <h2 className="p8-section-title" id="report-more-heading">
            More caller detail
          </h2>

          <section className="p8-card" id="report-quotes" aria-labelledby="report-quotes-title">
            <div className="p8-card-head">
              <div>
                <h3 className="p8-title" id="report-quotes-title">
                  {TITLE_QUOTES}
                </h3>
                <p className="p8-label">{QUESTION_QUOTES}</p>
              </div>
              <ExportButton
                question={QUESTION_QUOTES}
                disabled={cardIsBusy(productsState)}
                onExport={() =>
                  handleExport(
                    'report-quotes.csv',
                    [
                      { key: 'call', label: 'Call' },
                      { key: 'brand_series', label: 'Brand / series' },
                      { key: 'quoted', label: 'What was quoted' },
                      { key: 'version', label: 'Price list version on call' },
                      { key: 'reason', label: 'Review reason' },
                    ],
                    exportRowsQuotes(mismatchRows.slice(0, 50)),
                  )
                }
              />
            </div>
            <p className="p8-muted">
              Calls with a price enquiry or quoted items. A missing or differing price flags the
              call for review. Staff review it on the call page; the dashboard never auto-corrects.
            </p>
            {cardStatusView(productsState, QUESTION_QUOTES, () => retryCard('products'))}
            {productsData && !productsState.error ? (
              <>
                <div className="p8-kpi-grid">
                  <div className="p8-stat-card">
                    <span className="p8-stat-card-label">Price enquiries</span>
                    <span className="p8-big-number p8-numeric">{priceEnquiries}</span>
                  </div>
                  <div className="p8-stat-card">
                    <span className="p8-stat-card-label">Calls with quoted items</span>
                    <span className="p8-big-number p8-numeric">{quotedCalls}</span>
                  </div>
                  <div className="p8-stat-card">
                    <span className="p8-stat-card-label">Quoted-price mismatches</span>
                    <span className="p8-big-number p8-numeric">{mismatchCount}</span>
                  </div>
                </div>
                {mismatchDiscrepancy ? (
                  <p className="p8-banner p8-banner-warning" role="status">
                    Mismatch list unavailable — open flagged calls{' '}
                    <Link href="/calls?flagged=yes">View flagged calls</Link>
                  </p>
                ) : null}
                <p className="p8-meta">
                  <Link href="/calls?flagged=yes">View flagged calls</Link>
                </p>
                {mismatchRows.length === 0 ? (
                  mismatchDiscrepancy ? null : (
                    <EmptyState title="No quoted-price mismatches in this range." />
                  )
                ) : (
                  <div className="p8-table-wrap">
                    <table className="p8-table p8-table--cards">
                      <thead>
                        <tr>
                          <th scope="col">Call</th>
                          <th scope="col">Brand / series</th>
                          <th scope="col">What was quoted</th>
                          <th scope="col">Price list version on call</th>
                          <th scope="col">Review reason</th>
                          <th scope="col">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {mismatchRows.slice(0, 50).map((row, index) => (
                          <tr key={`${row.call_id || 'mismatch'}-${index}`}>
                            <td data-label="Call" data-primary="true">
                              <Link href={`/call?id=${row.call_id}`}>
                                Call · {formatDateTime(row.started_at)}
                              </Link>
                            </td>
                            <td data-label="Brand / series">
                              {[row.brand, row.series].filter(Boolean).join(' / ') || '—'}
                            </td>
                            <td data-label="What was quoted">
                              <span
                                className="p8-clip-2 p8-quote-text"
                                lang={isTeluguText(row.quoted_items) ? 'te' : undefined}
                                title={typeof row.quoted_items === 'string' ? row.quoted_items : ''}
                              >
                                {row.quoted_items || '—'}
                              </span>
                            </td>
                            <td data-label="Price list version on call">
                              {row.catalog_version !== null &&
                              row.catalog_version !== undefined &&
                              row.catalog_version !== ''
                                ? row.catalog_version
                                : '—'}
                            </td>
                            <td data-label="Review reason">
                              {MISMATCH_REASON_LABELS[row.reason] || 'Quoted price needs review'}
                            </td>
                            <td data-label="Action">
                              <Link href={`/call?id=${row.call_id}`}>Open call</Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : null}
          </section>

          <section className="p8-card" id="report-aht" aria-labelledby="report-aht-title">
            <div className="p8-card-head">
              <div>
                <h3 className="p8-title" id="report-aht-title">
                  {TITLE_AHT}
                </h3>
                <p className="p8-label">{QUESTION_AHT}</p>
              </div>
              <ExportButton
                question={QUESTION_AHT}
                disabled={cardIsBusy(outcomesState)}
                onExport={() =>
                  handleExport(
                    'report-aht.csv',
                    [
                      { key: 'metric', label: 'Metric' },
                      { key: 'value', label: 'Value' },
                    ],
                    [
                      { metric: 'Average handling time', value: formatAht(ahtAverage) },
                      { metric: 'Calls included', value: ahtIncluded },
                      { metric: 'Total talk time', value: formatAht(ahtTotal) },
                    ],
                  )
                }
              />
            </div>
            <p className="p8-muted">
              Average handling time = mean duration of connected calls in the range, excluding
              abandoned and spam outcomes.
            </p>
            {cardStatusView(outcomesState, QUESTION_AHT, () => retryCard('outcomes'))}
            {outcomesData && !outcomesState.error ? (
              ahtEmpty ? (
                <EmptyState title="No connected calls with a duration in this range." />
              ) : (
                <>
                  <p className="p8-big-number p8-numeric">
                    <span title={`${ahtAverage} seconds`}>{formatAht(ahtAverage)}</span>
                    <span className="p8-sr-only">{ahtAverage} seconds</span>
                  </p>
                  <dl className="p8-dl">
                    <div>
                      <dt>Calls included</dt>
                      <dd className="p8-numeric">{ahtIncluded}</dd>
                    </div>
                    <div>
                      <dt>Total talk time</dt>
                      <dd className="p8-numeric">{formatAht(ahtTotal)}</dd>
                    </div>
                  </dl>
                </>
              )
            ) : null}
          </section>

          <section
            className="p8-card"
            id="report-sentiment"
            aria-labelledby="report-sentiment-title"
          >
            <div className="p8-card-head">
              <h3 className="p8-title" id="report-sentiment-title">
                {TITLE_SENTIMENT}
              </h3>
              <ExportButton
                question={QUESTION_SENTIMENT}
                disabled={cardIsBusy(outcomesState)}
                onExport={() =>
                  handleExport(
                    'report-sentiment.csv',
                    [
                      { key: 'sentiment', label: 'Sentiment' },
                      { key: 'calls', label: 'Calls' },
                      { key: 'share', label: 'Share' },
                    ],
                    exportRowsSentiment(outcomesData),
                  )
                }
              />
            </div>
            <p className="p8-muted">
              Caller sentiment from the extracted call. Not recorded means no stored sentiment.
            </p>
            {cardStatusView(outcomesState, QUESTION_SENTIMENT, () => retryCard('outcomes'))}
            {outcomesData && !outcomesState.error ? (
              sentimentEmpty ? (
                <EmptyState
                  title="No calls in this range."
                  body="Choose a wider date range or change the date chips."
                />
              ) : (
                <>
                  <div className="p8-table-wrap">
                    <table className="p8-table p8-table--cards">
                      <thead>
                        <tr>
                          <th scope="col">Sentiment</th>
                          <th scope="col">Calls</th>
                          <th scope="col">Share</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sentimentRows.map((row) => (
                          <tr key={row.sentiment}>
                            <td data-label="Sentiment" data-primary="true">
                              {row.label}
                            </td>
                            <td data-label="Calls" className="p8-numeric">
                              {row.count}
                            </td>
                            <td data-label="Share" className="p8-numeric">
                              {formatShare(row.count, sentimentTotal)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {negativeCount > 0 ? (
                    <p className="p8-meta">
                      <Link href="/calls?sentiment=negative">View negative calls</Link>
                    </p>
                  ) : null}
                </>
              )
            ) : null}
          </section>

          <section className="p8-card" id="report-repeat" aria-labelledby="report-repeat-title">
            <div className="p8-card-head">
              <h3 className="p8-title" id="report-repeat-title">
                {TITLE_REPEAT}
              </h3>
              <ExportButton
                question={QUESTION_REPEAT}
                disabled={cardIsBusy(outcomesState)}
                onExport={() =>
                  handleExport(
                    'report-repeat.csv',
                    [
                      { key: 'metric', label: 'Metric' },
                      { key: 'value', label: 'Value' },
                    ],
                    [
                      { metric: 'Repeat callers', value: repeatCallers },
                      { metric: 'Calls from repeat callers', value: callsFromRepeat },
                      {
                        metric: 'Share of callers',
                        value: formatShare(repeatCallers, totalCallers),
                      },
                    ],
                  )
                }
              />
            </div>
            <p className="p8-muted">
              Callers with two or more inbound calls in the selected range. Withheld or anonymous
              numbers are excluded because each is a one-off anonymous caller. No phone numbers are
              shown on this report.
            </p>
            {cardStatusView(outcomesState, QUESTION_REPEAT, () => retryCard('outcomes'))}
            {outcomesData && !outcomesState.error ? (
              repeatEmpty ? (
                <EmptyState title="No repeat callers in this range." />
              ) : (
                <div className="p8-kpi-grid">
                  <div className="p8-stat-card">
                    <span className="p8-stat-card-label">Repeat callers</span>
                    <span className="p8-big-number p8-numeric">{repeatCallers}</span>
                  </div>
                  <div className="p8-stat-card">
                    <span className="p8-stat-card-label">Calls from repeat callers</span>
                    <span className="p8-big-number p8-numeric">{callsFromRepeat}</span>
                  </div>
                  <div className="p8-stat-card">
                    <span className="p8-stat-card-label">Share of callers</span>
                    <span className="p8-big-number p8-numeric">
                      {formatShare(repeatCallers, totalCallers)}
                    </span>
                  </div>
                </div>
              )
            ) : null}
          </section>
        </section>

        {safetyEnabled ? (
          <section className="p8-detail-stack" id="safety-net" hidden={currentView !== 'safety'} aria-labelledby="safety-net-heading">
            <div className="p8-card">
              <div className="p8-card-head">
                <h2 className="p8-title" id="safety-net-heading">
                  Safety net & exports
                </h2>
                <div className="p8-inline-list">
                  {safetyLoadedAt ? (
                    <time
                      className="p8-meta"
                      dateTime={safetyLoadedAt}
                      title={formatDateTime(safetyLoadedAt)}
                    >
                      <span tabIndex={0}>
                        {`Updated ${formatRelativeTime(safetyLoadedAt, Date.now())}`}
                      </span>
                    </time>
                  ) : null}
                  <button
                    type="button"
                    className="p8-btn p8-btn-secondary"
                    onClick={() => loadSafetyNet()}
                    disabled={safetyLoading}
                  >
                    Refresh job status
                  </button>
                </div>
              </div>
              <p className="p8-muted">{HONESTY_EXTERNAL_MONITOR}</p>
              {safetyLoading || !safetyLoadedOnce ? (
                <>
                  <div className="p8-skeleton p8-skeleton-card" aria-hidden="true" />
                  <p role="status" aria-live="polite">
                    Loading job status…
                  </p>
                </>
              ) : null}
              {safetyError ? (
                <div className="p8-banner p8-banner-danger" role="alert">
                  <p>{safetyError}</p>
                  <button
                    type="button"
                    className="p8-btn p8-btn-secondary"
                    onClick={() => loadSafetyNet()}
                    disabled={safetyLoading}
                  >
                    Retry
                  </button>
                </div>
              ) : null}
              {safetyLoadedOnce && !safetyLoading && !safetyError && jobHealth
                ? jobHealth.notices.map((notice, index) => (
                    <p
                      key={`${notice.tone}-${index}`}
                      className={
                        notice.tone === 'success'
                          ? 'p8-banner p8-banner-success'
                          : 'p8-banner p8-banner-warning'
                      }
                      role={notice.tone === 'success' ? 'status' : 'alert'}
                    >
                      {notice.text}
                    </p>
                  ))
                : null}
            </div>

            <section className="p8-card" id="safety-jobs" aria-labelledby="safety-jobs-title">
              <h3 className="p8-title" id="safety-jobs-title">
                Job status
              </h3>
              <p className="p8-note">{HONESTY_JOB_STATUS}</p>
              <p className="p8-muted">
                Schedules run from pg_cron in UTC and are shown in IST. Jobs with a work guard run
                only when work exists; 'Waiting for work' is not a failure.
              </p>
              <p className="p8-meta">{HONESTY_DIGEST}</p>
              <p className="p8-meta">{HONESTY_EMAIL}</p>
              <p className="p8-meta">Alert WhatsApp: Not available yet.</p>
              {safetyLoadedOnce && !safetyLoading && !safetyError && jobHealth ? (
                <>
                  <div className="p8-table-wrap">
                    <table className="p8-table p8-table--cards">
                      <thead>
                        <tr>
                          <th scope="col">Job</th>
                          <th scope="col">Schedule (IST)</th>
                          <th scope="col">Gate</th>
                          <th scope="col">Last run</th>
                          <th scope="col">Result</th>
                          <th scope="col">Detail</th>
                        </tr>
                      </thead>
                      <tbody>
                        {jobHealth.rows.map((row) => {
                          const scheduleLabel =
                            row.gate === 'digest' && row.digestTime
                              ? `Daily at ${row.digestTime} IST`
                              : row.schedule;
                          const rawIdVisible =
                            canRawJobId && isSystemTermVisible(role, row.job);
                          return (
                            <tr key={row.job}>
                              <td data-label="Job" data-primary="true">
                                <span>{jobLabel(row.job) || row.label}</span>
                                {rawIdVisible ? (
                                  <span className="p8-job-raw">{row.job}</span>
                                ) : null}
                              </td>
                              <td data-label="Schedule (IST)">{scheduleLabel}</td>
                              <td data-label="Gate">
                                <span>{row.gateLabel || '—'}</span>
                                {row.gate === 'sla' && !row.gateOpen ? (
                                  <p className="p8-meta">
                                    <Link href="/settings#settings-sla">Set due times in Settings</Link>
                                  </p>
                                ) : null}
                                {row.gate === 'digest' ? (
                                  <p className="p8-meta">
                                    <Link href="/settings#settings-notifications">
                                      Manage daily summary in Settings
                                    </Link>
                                  </p>
                                ) : null}
                              </td>
                              <td data-label="Last run">
                                {row.lastRunAt ? (
                                  <time
                                    dateTime={row.lastRunAt}
                                    title={formatDateTime(row.lastRunAt)}
                                    tabIndex={0}
                                  >
                                    {formatRelativeTime(row.lastRunAt, Date.now())}
                                  </time>
                                ) : (
                                  <span>No run recorded</span>
                                )}
                              </td>
                              <td data-label="Result">
                                <StatusChip status={row.status} tone={row.statusTone} />
                                {row.status === 'Not configured' ? (
                                  <p className="p8-meta">
                                    Provider configuration is incomplete; no calls were checked.
                                  </p>
                                ) : null}
                              </td>
                              <td data-label="Detail">{row.detail || 'Detail not available.'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {jobHealth.rows.every((row) => !row.lastRunAt) ? (
                    <EmptyState
                      title="No job runs recorded yet."
                      body="Scheduled jobs will appear here after their first run; a missing run is never shown as success."
                    />
                  ) : null}
                </>
              ) : null}
            </section>

            <section
              className="p8-card"
              id="safety-lost-call"
              aria-labelledby="safety-lost-call-title"
            >
              <h3 className="p8-title" id="safety-lost-call-title">
                Missed-call check & weekly upload fallback
              </h3>
              <p className="p8-note">{HONESTY_LOST_CALL_PRIMARY}</p>
              <p className="p8-muted">
                Unmatched inbound records become missed-call callbacks; matched rows are skipped. No
                calls are overwritten.
              </p>
              {lostCallRow ? (
                <div className="p8-note">
                  <StatusChip status={lostCallRow.status} tone={lostCallRow.statusTone} />
                  <p className="p8-meta">
                    {lostCallRow.lastRunAt
                      ? `Last run ${formatRelativeTime(lostCallRow.lastRunAt, Date.now())}`
                      : 'No run recorded'}
                  </p>
                  <p>{lostCallRow.detail || 'Detail not available.'}</p>
                </div>
              ) : (
                <p className="p8-muted">No run recorded</p>
              )}
              <div className="p8-field">
                <label className="p8-label" htmlFor="lost-call-file">
                  Weekly call report (CSV)
                </label>
                <p className="p8-field-hint" id="lost-call-file-hint">
                  Fallback only. CSV up to 5 MB. The file is read in the browser only to send it to
                  the server for matching; it is not stored in browser storage and its rows are
                  never displayed on screen.
                </p>
                <input
                  id="lost-call-file"
                  ref={fileInputRef}
                  className="p8-file-input"
                  type="file"
                  accept=".csv,text/csv"
                  aria-describedby="lost-call-file-hint"
                  onChange={handleFileChange}
                  disabled={!online || uploading}
                />
              </div>
              {uploadValidationError ? (
                <p className="p8-banner p8-banner-danger" role="alert">
                  {uploadValidationError}
                </p>
              ) : null}
              {uploadError ? (
                <p className="p8-banner p8-banner-danger" role="alert">
                  {uploadError}
                </p>
              ) : null}
              <div className="p8-inline-list">
                <button
                  type="button"
                  ref={uploadOpenerRef}
                  className="p8-btn p8-btn-secondary"
                  onClick={openUploadDialog}
                  disabled={!online || uploading || !uploadFile}
                >
                  {uploading ? 'Uploading…' : 'Upload lost-call report'}
                </button>
                {!online ? (
                  <p className="p8-muted">Changes are turned off while offline.</p>
                ) : null}
              </div>
              {uploadResult ? (
                <p
                  className={
                    uploadResult.tone === 'warning'
                      ? 'p8-banner p8-banner-warning'
                      : 'p8-banner p8-banner-success'
                  }
                  role="status"
                >
                  {uploadResult.text}
                </p>
              ) : null}
            </section>

            <section className="p8-card" id="safety-archive" aria-labelledby="safety-archive-title">
              <h3 className="p8-title" id="safety-archive-title">
                Audio archive & eviction
              </h3>
              <p className="p8-muted">
                Audio mode: {archiveInfo.audioModeLabel} · Archive cap: {audioCapMb} MB
              </p>
              {audioMode === 'on_demand' ? (
                <p>
                  On demand (default) — nothing is archived. Playback streams from Sarvam when staff
                  press Play.
                </p>
              ) : null}
              {audioMode === 'flagged_only' ? (
                <p>
                  Flagged calls only — complaints, negative sentiment, urgent and starred calls are
                  archived within the cap.
                </p>
              ) : null}
              {audioMode === 'all' ? (
                <p className="p8-banner p8-banner-warning" role="status">
                  {HONESTY_ARCHIVE_ALL}
                </p>
              ) : null}
              <p className="p8-muted">
                {`Archive stays under the cap (${audioCapMb} MB); the oldest unstarred archived audio is evicted first. Evicted calls are marked evicted and are not re-archived or re-selected as pending.`}
              </p>
              {audioMode === 'on_demand' ? (
                <p className="p8-muted">Audio archive job is idle in on-demand mode.</p>
              ) : latestArchiveRun ? (
                <dl className="p8-dl">
                  <div>
                    <dt>Archived count</dt>
                    <dd className="p8-numeric">
                      {archiveInfo.archived_count !== null ? archiveInfo.archived_count : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>Archive bytes</dt>
                    <dd className="p8-numeric">
                      {archiveInfo.archive_bytes !== null
                        ? `${formatBytes(archiveInfo.archive_bytes)} (${archiveInfo.archive_bytes} bytes)`
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>Cap usage</dt>
                    <dd className="p8-numeric">
                      {archiveInfo.cap_usage_percent !== null
                        ? `${archiveInfo.cap_usage_percent}%`
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>Evicted count</dt>
                    <dd className="p8-numeric">
                      {archiveInfo.evicted_count !== null ? archiveInfo.evicted_count : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>Pending count</dt>
                    <dd className="p8-numeric">
                      {archiveInfo.pending_count !== null ? archiveInfo.pending_count : '—'}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="p8-muted">No audio-archive run recorded yet.</p>
              )}
              <p className="p8-meta">
                <Link href="/settings#settings-audio">
                  Audio mode and cap are edited in Settings
                </Link>
              </p>
            </section>

            <section
              className="p8-card"
              id="safety-retention"
              aria-labelledby="safety-retention-title"
            >
              <h3 className="p8-title" id="safety-retention-title">
                Retention & storage
              </h3>
              <p>
                Raw incoming call payloads older than 7 days and old job records are deleted daily at
                03:00 IST. Database and file storage alert at 80% of the free-plan limits (500 MB
                database, 1 GB file storage). The free plan has no automatic backups; weekly backup
                is the safeguard.
              </p>
              {maintenanceInfo.warning80 ? (
                <p className="p8-banner p8-banner-warning" role="status">
                  Storage is at or above 80% of the free-plan limit. Cleanup alerts have been
                  raised; check the runbook.
                </p>
              ) : null}
              {latestMaintenanceRun ? (
                <dl className="p8-dl">
                  <div>
                    <dt>Raw payloads purged (last run)</dt>
                    <dd className="p8-numeric">
                      {maintenanceInfo.raw_payloads_purged !== null
                        ? maintenanceInfo.raw_payloads_purged
                        : 'Detail not available yet.'}
                    </dd>
                  </div>
                  <div>
                    <dt>Job records purged (last run)</dt>
                    <dd className="p8-numeric">
                      {maintenanceInfo.job_logs_purged !== null
                        ? maintenanceInfo.job_logs_purged
                        : 'Detail not available yet.'}
                    </dd>
                  </div>
                  <div>
                    <dt>Database usage</dt>
                    <dd className="p8-numeric">
                      {maintenanceInfo.db_percent !== null
                        ? `${maintenanceInfo.db_percent}% of 500 MB`
                        : 'Detail not available yet.'}
                    </dd>
                  </div>
                  <div>
                    <dt>File storage usage</dt>
                    <dd className="p8-numeric">
                      {maintenanceInfo.storage_percent !== null
                        ? `${maintenanceInfo.storage_percent}% of 1 GB`
                        : 'Detail not available yet.'}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="p8-muted">No daily-cleanup run recorded yet.</p>
              )}
              <p className="p8-muted">
                Oldest transcripts are trimmed under a client-chosen retention period when the
                database nears its limit.
              </p>
              {maintenanceInfo.transcript_retention_days !== null ? (
                <p>
                  Transcript retention period: {maintenanceInfo.transcript_retention_days} days.
                </p>
              ) : (
                <p>
                  Transcript retention period: Not configured — no transcripts are trimmed until a
                  period is chosen.
                </p>
              )}
              {maintenanceInfo.transcript_trimmed !== null &&
              maintenanceInfo.transcript_trimmed > 0 ? (
                <p>Transcripts trimmed (last run): {maintenanceInfo.transcript_trimmed}.</p>
              ) : null}
            </section>

            <section className="p8-card" id="safety-export" aria-labelledby="safety-export-title">
              <h3 className="p8-title" id="safety-export-title">
                Weekly backup & manual backup
              </h3>
              <p className="p8-note">{HONESTY_WEEKLY_BACKUP}</p>
              {latestExportRun ? (
                <dl className="p8-dl">
                  <div>
                    <dt>Last run</dt>
                    <dd>
                      <time
                        dateTime={latestExportRun.started_at}
                        title={formatDateTime(latestExportRun.started_at)}
                        tabIndex={0}
                      >
                        {formatRelativeTime(latestExportRun.started_at, Date.now())}
                      </time>
                    </dd>
                  </div>
                  <div>
                    <dt>Result</dt>
                    <dd>
                      {jobHealthRow('weekly-export') ? (
                        <StatusChip
                          status={jobHealthRow('weekly-export').status}
                          tone={jobHealthRow('weekly-export').statusTone}
                        />
                      ) : (
                        '—'
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Copies kept</dt>
                    <dd>{exportInfo.copiesLabel}</dd>
                  </div>
                  <div>
                    <dt>Storage copy</dt>
                    <dd>{exportInfo.storageCopyLabel}</dd>
                  </div>
                  <div>
                    <dt>Off-project email copy</dt>
                    <dd>{exportInfo.emailCopyLabel}</dd>
                  </div>
                </dl>
              ) : (
                <p className="p8-muted">No weekly backup run recorded yet.</p>
              )}
              {exportInfo.emailWarning ? (
                <p className="p8-banner p8-banner-warning" role="status">
                  {exportInfo.warningCopy}
                </p>
              ) : null}
              <p className="p8-muted">
                Manual backup is available before major changes. It creates a new backup copy and
                requests an off-project email copy to the developer. The dashboard cannot confirm
                inbox delivery.
              </p>
              <div className="p8-inline-list">
                <button
                  type="button"
                  ref={backupOpenerRef}
                  className="p8-btn p8-btn-secondary"
                  onClick={openBackupDialog}
                  disabled={!online || backupSaving}
                >
                  {backupSaving ? 'Creating backup…' : 'Create manual backup'}
                </button>
                {!online ? (
                  <p className="p8-muted">Changes are turned off while offline.</p>
                ) : null}
              </div>
              {backupResult ? (
                <p
                  className={
                    backupResult.tone === 'warning'
                      ? 'p8-banner p8-banner-warning'
                      : 'p8-banner p8-banner-success'
                  }
                  role="status"
                >
                  {backupResult.text}
                </p>
              ) : null}
              {backupError ? (
                <p className="p8-banner p8-banner-danger" role="alert">
                  {backupError}
                </p>
              ) : null}
            </section>

            <dialog
              className="p8-dialog"
              ref={uploadDialogRef}
              aria-labelledby="upload-report-title"
              onCancel={handleUploadCancelEvent}
              onKeyDown={(event) =>
                handleDialogKeyDown(
                  event,
                  uploadDialogRef,
                  uploadSavingRef.current,
                  closeUploadDialog,
                )
              }
            >
              <div className="p8-dialog-body">
                <h2 className="p8-dialog-title" id="upload-report-title">
                  Upload this call report?
                </h2>
                <p>
                  Unmatched inbound records become missed-call callbacks; matched and duplicate rows
                  are skipped.
                </p>
                {uploadError ? (
                  <p className="p8-banner p8-banner-danger" role="alert">
                    {uploadError}
                  </p>
                ) : null}
                <div className="p8-dialog-actions">
                  <button
                    type="button"
                    className="p8-btn p8-btn-secondary"
                    onClick={closeUploadDialog}
                    disabled={uploading}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    ref={uploadConfirmRef}
                    className="p8-btn p8-btn-primary"
                    onClick={confirmUpload}
                    disabled={uploading || !online}
                  >
                    {uploading ? (
                      <>
                        <span className="p8-spinner" aria-hidden="true" /> Uploading…
                      </>
                    ) : (
                      'Upload report'
                    )}
                  </button>
                </div>
              </div>
            </dialog>

            <dialog
              className="p8-dialog"
              ref={backupDialogRef}
              aria-labelledby="backup-confirm-title"
              onCancel={handleBackupCancelEvent}
              onKeyDown={(event) =>
                handleDialogKeyDown(
                  event,
                  backupDialogRef,
                  backupSavingRef.current,
                  closeBackupDialog,
                )
              }
            >
              <div className="p8-dialog-body">
                <h2 className="p8-dialog-title" id="backup-confirm-title">
                  Create a backup copy now?
                </h2>
                <p>
                  Creates a new backup copy and requests an off-project email to the developer. This
                  cannot be undone.
                </p>
                {backupSlow ? (
                  <p className="p8-muted">
                    Still creating backup… you can refresh job status later; the backup may finish
                    on the server.
                  </p>
                ) : null}
                {backupError ? (
                  <p className="p8-banner p8-banner-danger" role="alert">
                    {backupError}
                  </p>
                ) : null}
                <div className="p8-dialog-actions">
                  <button
                    type="button"
                    className="p8-btn p8-btn-secondary"
                    onClick={closeBackupDialog}
                    disabled={backupSaving}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    ref={backupConfirmRef}
                    className="p8-btn p8-btn-primary"
                    onClick={confirmBackup}
                    disabled={backupSaving || !online}
                  >
                    {backupSaving ? (
                      <>
                        <span className="p8-spinner" aria-hidden="true" /> Creating backup…
                      </>
                    ) : (
                      'Create backup'
                    )}
                  </button>
                </div>
              </div>
            </dialog>
          </section>
        ) : null}

        {footer}
      </main>
    </>
  );
}


