'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useDashboardSession } from '../lib/session-context.jsx';
import { buildTodayViewModel } from '../lib/today.mjs';
import { formatIst } from '../lib/ist.mjs';
import { formatIstDate, formatIstTime, toIstDateString } from '../lib/ist.mjs';
import { fetchAllRows } from '../lib/paging.mjs';
import { useLiveRefresh } from '../lib/use-live-refresh.mjs';
import FollowupActions from '../components/FollowupActions.jsx';
import Icon from '../components/Icon.jsx';

const rupeeFormatter = new Intl.NumberFormat('en-IN');
const formatCurrency = (value) => `₹${rupeeFormatter.format(value)}`;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const SECTION_DESCRIPTIONS = {
  estimate_requests: 'Estimate requests waiting for staff follow-up.',
  complaints_urgent: 'Complaints and urgent or high-priority tickets.',
  planned_visits: 'Callers who planned a branch visit in the last 14 days.',
  due_callbacks: 'Scheduled callbacks that are due now or have no set time.',
  flagged_calls: 'Calls flagged for negative sentiment in the last 7 days.',
  missed_lost_calls: 'Abandoned calls and missed-call follow-ups.',
  failed_transfers: 'Transferred calls without a confirmed answer or with a quick re-ring.',
  unanswered_questions: 'Callers with an unanswered question in the last 7 days.',
  low_balance: 'Prepaid wallet balance at or below the configured alert threshold.',
  due_tickets: 'Active tickets nearing or past their due time.',
};

const TRANSFER_REASON_LABELS = {
  marked_not_answered: 'Marked not answered',
  rerang_within_30m: 'Caller rang again within 30 minutes',
};

const PRIORITY_TONES = {
  urgent: 'red',
  high: 'amber',
  normal: 'neutral',
  low: 'neutral',
};

function badgeToneForOutcome(outcome) {
  if (outcome === 'ticket_created') return 'blue';
  if (outcome === 'visit_planned') return 'green';
  if (outcome === 'abandoned' || outcome === 'spam') return 'red';
  return 'neutral';
}

function formatLongDate(value) {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date(value));
  } catch {
    return 'Operations overview';
  }
}

function formatClock12(hhmm) {
  if (typeof hhmm !== 'string' || !/^\d{2}:\d{2}$/.test(hhmm)) return '';
  const [hourText, minute] = hhmm.split(':');
  const hour = Number(hourText);
  if (!Number.isFinite(hour)) return '';
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve}:${minute} ${suffix}`;
}

function relativeTimeLabel(iso, nowMs) {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const diffMinutes = Math.floor((nowMs - then) / 60000);
  if (diffMinutes < 1) return 'Just now';
  if (diffMinutes < 60) return `${diffMinutes} min ago`;
  const thenDay = formatIstDate(iso);
  const nowDay = formatIstDate(nowMs);
  const yesterdayKey = toIstDateString(nowMs - DAY_MS);
  const clock = formatClock12(formatIstTime(iso));
  if (thenDay === nowDay) {
    const diffHours = Math.floor(diffMinutes / 60);
    return `${diffHours} hr ago`;
  }
  if (thenDay === yesterdayKey) return `Yesterday, ${clock}`;
  const parts = String(thenDay).split('-');
  if (parts.length === 3) {
    const month = MONTHS_SHORT[Number(parts[1]) - 1] || '';
    return `${Number(parts[2])} ${month}, ${clock}`;
  }
  return formatIst(iso);
}

function formatDuration(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return '—';
  const whole = Math.round(value);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function humanise(value) {
  return value ? String(value).replace(/_/g, ' ') : '';
}

function dayShortLabel(dateKey) {
  const parsed = Date.parse(`${dateKey}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return '';
  return WEEKDAYS[new Date(parsed).getUTCDay()] || '';
}

function dateShortLabel(dateKey) {
  const parsed = Date.parse(`${dateKey}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return dateKey || '';
  const date = new Date(parsed);
  return `${date.getUTCDate()} ${MONTHS_SHORT[date.getUTCMonth()] || ''}`.trim();
}

function buildChartBuckets(rows, range, nowMs, customFrom, customTo) {
  const buckets = [];
  if (range === 'today') {
    const todayKey = toIstDateString(nowMs);
    for (let hour = 0; hour < 24; hour += 1) {
      const hh = String(hour).padStart(2, '0');
      buckets.push({
        key: `h${hh}`,
        label: `${hh}:00`,
        axis: hour % 6 === 0 || hour === 23 ? hh : '',
        inbound: 0,
        outbound: 0,
      });
    }
    for (const row of rows) {
      if (toIstDateString(row.started_at) !== todayKey) continue;
      const hour = Number(formatIstTime(row.started_at).slice(0, 2));
      if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue;
      if (row.direction === 'outbound') buckets[hour].outbound += 1;
      else buckets[hour].inbound += 1;
    }
    return { buckets, valid: true };
  }
  let days = range === '30' ? 30 : 7;
  if (range === 'custom') {
    if (!customFrom || !customTo || customFrom > customTo) return { buckets: [], valid: false };
    const start = Date.parse(`${customFrom}T00:00:00Z`);
    const end = Date.parse(`${customTo}T00:00:00Z`);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return { buckets: [], valid: false };
    days = Math.floor((end - start) / DAY_MS) + 1;
    if (days < 1 || days > 92) return { buckets: [], valid: false };
  }
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const key = toIstDateString(nowMs - offset * DAY_MS);
    buckets.push({
      key,
      label: dateShortLabel(key),
      axis: dayShortLabel(key),
      inbound: 0,
      outbound: 0,
    });
  }
  const indexByKey = new Map();
  buckets.forEach((bucket, index) => indexByKey.set(bucket.key, index));
  for (const row of rows) {
    const key = toIstDateString(row.started_at);
    const index = indexByKey.get(key);
    if (index === undefined) continue;
    if (row.direction === 'outbound') buckets[index].outbound += 1;
    else buckets[index].inbound += 1;
  }
  return { buckets, valid: true };
}

function scheduleTimeLabel(item, isCallbacks) {
  if (isCallbacks && item.due_at) return formatClock12(formatIstTime(item.due_at));
  if (isCallbacks) return 'Not set';
  return item.visit_time_text ? 'Requested' : 'Not set';
}

function TodayItem({ sectionKey, item, view, client, profile, onChanged }) {
  if (!item) return null;
  if (item.kind === 'ticket') return <TicketItem item={item} view={view} />;
  if (item.kind === 'followup') {
    return <FollowupItem item={item} client={client} profile={profile} onChanged={onChanged} />;
  }
  if (item.kind === 'balance') return <BalanceItem item={item} />;
  return <CallItem item={item} sectionKey={sectionKey} />;
}

function TicketItem({ item, view }) {
  return (
    <div className="stack">
      <div className="row">
        <Link href="/tickets">{item.ticket_number}</Link>
        {item.type ? <span className="pill">{humanise(item.type)}</span> : null}
        {item.priority ? <span className={`pill pill-${item.priority}`}>{item.priority}</span> : null}
        {item.status ? <span className={`pill pill-${item.status}`}>{humanise(item.status)}</span> : null}
        {view.slaConfigured && item.due_at ? (
          <span className="pill pill-warm">Due {formatIst(item.due_at)}</span>
        ) : null}
        {view.slaConfigured && item.due_at && item.overdue ? (
          <span className="pill pill-urgent">Overdue</span>
        ) : null}
      </div>
      {item.summary ? <p className="clip-2">{item.summary}</p> : null}
    </div>
  );
}

function CallItem({ item, sectionKey }) {
  return (
    <div className="stack">
      <div className="row">
        <Link href={`/call?id=${item.id}`}>Call · {formatIst(item.started_at)}</Link>
        {item.contact_id ? <Link href={`/contacts?id=${item.contact_id}`}>Contact</Link> : null}
        {sectionKey === 'missed_lost_calls' && item.source === 'abandoned_call' ? (
          <span className="pill pill-warm">Abandoned call</span>
        ) : null}
        {item.sentiment ? <span className="pill pill-cold">Sentiment: {item.sentiment}</span> : null}
      </div>
      {item.summary ? <p className="clip-2">{item.summary}</p> : null}
      {item.visit_branch || item.visit_time_text ? (
        <p className="muted">
          Visit: {item.visit_branch || 'Branch not specified'} ·{' '}
          {item.visit_time_text || 'Time not specified'}
        </p>
      ) : null}
      {sectionKey === 'failed_transfers' ? (
        <p className="muted">
          Possible failed transfer: {TRANSFER_REASON_LABELS[item.reason] || 'Review the call'}
        </p>
      ) : null}
      {item.unanswered_question ? <p>Unanswered: {item.unanswered_question}</p> : null}
    </div>
  );
}

function FollowupItem({ item, client, profile, onChanged }) {
  const isMissedCall = item.source === 'missed_call' || item.kind === 'missed_call';
  return (
    <div className="stack">
      <div className="row">
        {item.contact_id ? <Link href={`/contacts?id=${item.contact_id}`}>Contact</Link> : null}
        <span className="pill">{isMissedCall ? 'Missed call' : 'Callback'}</span>
        {item.mode ? <span className="muted">{item.mode === 'auto' ? 'Auto' : 'Manual'}</span> : null}
        {item.due_at ? (
          <span className="pill pill-warm">Due {formatIst(item.due_at)}</span>
        ) : (
          <span className="muted">No time set</span>
        )}
      </div>
      {item.requested_text ? <p className="clip-2">{item.requested_text}</p> : null}
      <FollowupActions
        client={client}
        profile={profile}
        followup={item}
        onChanged={onChanged}
      />
    </div>
  );
}

function BalanceItem({ item }) {
  return (
    <p>
      Wallet balance {formatCurrency(item.balance)} is at or below the alert threshold{' '}
      {formatCurrency(item.threshold)}.
    </p>
  );
}

function TodaySection({ section, view, client, profile, onChanged }) {
  const isCallbacks = section.key === 'due_callbacks';
  const timedItems = isCallbacks ? section.items.filter((item) => Boolean(item.due_at)) : [];
  const untimedItems = isCallbacks
    ? section.items.filter((item) => !item.due_at)
    : section.items;
  const untimedLabel = isCallbacks ? 'Needs a time' : 'Time not specified';
  return (
    <section
      className="today-section-card schedule-section"
      data-section={section.key}
      aria-labelledby={`today-${section.key}`}
    >
      <div className="schedule-group-head">
        <h2 id={`today-${section.key}`} className="section-title">
          {section.title} <span className="count-badge">{section.count}</span>
        </h2>
      </div>
      {section.items.length === 0 ? (
        <div className="empty-state empty-state--compact today-section-empty">
          <div className="empty-state__icon" aria-hidden="true">
            <Icon name={isCallbacks ? 'calendar-clock' : 'store'} size={20} />
          </div>
          <div className="empty-state__title">
            {isCallbacks ? 'No callbacks due' : 'No visits planned'}
          </div>
          <p className="empty-state__text">
            {isCallbacks
              ? 'Scheduled callbacks will appear here automatically.'
              : 'Customer visit intentions will appear here.'}
          </p>
          <Link
            className="btn btn--sm btn--secondary mt-2"
            href={isCallbacks ? '/followups' : '/calls'}
          >
            {isCallbacks ? 'View follow-ups' : 'View calls'}{' '}
            <Icon name="arrow-right" size={13} />
          </Link>
        </div>
      ) : (
        <>
          {timedItems.length > 0 ? (
            <ul className="today-list">
              {timedItems.map((item, index) => (
                <li
                  key={`${section.key}-${item.id ?? item.kind ?? index}`}
                  className="today-item"
                >
                  <div className="event-time">{scheduleTimeLabel(item, isCallbacks)}</div>
                  <div className="event-line" aria-hidden="true">
                    <div className={isCallbacks ? 'event-dot' : 'event-dot neutral'} />
                  </div>
                  <div className="event-content">
                    <TodayItem
                      sectionKey={section.key}
                      item={item}
                      view={view}
                      client={client}
                      profile={profile}
                      onChanged={onChanged}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
          {untimedItems.length > 0 ? (
            <div className="schedule-untimed">
              <div className="schedule-untimed__label">{untimedLabel}</div>
              <ul className="today-list">
                {untimedItems.map((item, index) => (
                  <li
                    key={`${section.key}-u-${item.id ?? item.kind ?? index}`}
                    className="today-item"
                  >
                    <div className="event-time">{scheduleTimeLabel(item, isCallbacks)}</div>
                    <div className="event-line" aria-hidden="true">
                      <div className="event-dot neutral" />
                    </div>
                    <div className="event-content">
                      <TodayItem
                        sectionKey={section.key}
                        item={item}
                        view={view}
                        client={client}
                        profile={profile}
                        onChanged={onChanged}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

function Waveform() {
  const bars = [18, 34, 26, 46, 30, 22, 42, 28, 16, 38, 24, 32, 20, 44, 30, 18, 36, 26, 40, 22];
  return (
    <div className="agent-wave" aria-hidden="true">
      {bars.map((height, index) => (
        <span key={`wave-${index}`} style={{ height: `${height}px` }} />
      ))}
    </div>
  );
}

function AgentCard({ agentSettings, balance, setupMode = false }) {
  const statusValue =
    agentSettings && typeof agentSettings.deployment_status === 'string'
      ? agentSettings.deployment_status.trim()
      : '';
  const statusVerified = statusValue.length > 0;
  const active = statusVerified && statusValue === 'active';
  const version = agentSettings ? agentSettings.deployment_app_version : null;
  const hasVersion = version !== null && version !== undefined && String(version).trim() !== '';
  const hasBalance = Number.isFinite(balance);
  const showSetup = setupMode && !statusVerified;
  return (
    <section className="agent-card" aria-labelledby="agent-card-title">
      <div className="agent-card__top">
        <h2 id="agent-card-title" className="agent-card__title">
          <Icon name="audio-lines" size={16} /> AI receptionist
        </h2>
        <Link className="agent-card__open" href="/agent" aria-label="Open AI agent">
          <Icon name="arrow-up-right" size={15} />
        </Link>
      </div>
      {statusVerified ? (
        <>
          <div className={active ? 'agent-card__status is-active' : 'agent-card__status'}>
            <span className="agent-card__dot" aria-hidden="true" />{' '}
            {active ? 'Active' : statusValue === 'paused' ? 'Paused' : humanise(statusValue)}
          </div>
          <Waveform />
          <div className="agent-card__meta">
            <b>Sarvam</b>
            <span>
              {active ? 'Production' : 'Deployment'} ·{' '}
              {hasVersion ? `Version ${version}` : 'Version not reported'}
            </span>
          </div>
        </>
      ) : showSetup ? (
        <>
          <div className="agent-card__status is-setup">
            <span className="agent-card__dot" aria-hidden="true" /> Setup in progress
          </div>
          <Waveform />
          <div className="agent-card__meta">
            <b>Not ready for launch</b>
            <span>Complete the remaining verification steps before enabling production.</span>
          </div>
        </>
      ) : (
        <>
          <div className="agent-card__status is-unknown">
            <span className="agent-card__dot" aria-hidden="true" /> Status unavailable
          </div>
          <Waveform />
          <div className="agent-card__meta">
            <b>Unable to verify deployment</b>
            <Link className="agent-card__check" href="/agent">
              Check connection
            </Link>
          </div>
        </>
      )}
      <div className="agent-card__divider" />
      <div className="agent-card__balance">
        <span>Available balance</span>
        <strong className="numeric">{hasBalance ? formatCurrency(balance) : '—'}</strong>
      </div>
      <Link className="agent-card__manage" href="/agent">
        Manage agent <Icon name="arrow-right" size={14} />
      </Link>
    </section>
  );
}

function CallActivityChart({
  rows,
  nowMs,
  range,
  onRangeChange,
  customFrom,
  customTo,
  onCustomFrom,
  onCustomTo,
}) {
  const [activeIndex, setActiveIndex] = useState(-1);
  const { buckets, valid } = buildChartBuckets(rows, range, nowMs, customFrom, customTo);
  const inboundTotal = buckets.reduce((sum, bucket) => sum + bucket.inbound, 0);
  const outboundTotal = buckets.reduce((sum, bucket) => sum + bucket.outbound, 0);
  const total = inboundTotal + outboundTotal;
  const rawMax = Math.max(1, ...buckets.map((bucket) => Math.max(bucket.inbound, bucket.outbound)));
  const maxValue = rawMax <= 2 ? 2 : rawMax;
  const W = 640;
  const H = 236;
  const padL = 34;
  const padR = 14;
  const padT = 16;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const count = buckets.length;
  const xFor = (index) =>
    count <= 1 ? padL + plotW / 2 : padL + (index * plotW) / (count - 1);
  const yFor = (value) => padT + plotH - (value / maxValue) * plotH;
  const smoothPath = (key) => {
    if (count === 0) return '';
    let d = `M ${xFor(0).toFixed(1)} ${yFor(buckets[0][key]).toFixed(1)}`;
    for (let index = 1; index < count; index += 1) {
      const x0 = xFor(index - 1);
      const y0 = yFor(buckets[index - 1][key]);
      const x1 = xFor(index);
      const y1 = yFor(buckets[index][key]);
      const midX = (x0 + x1) / 2;
      d += ` C ${midX.toFixed(1)} ${y0.toFixed(1)}, ${midX.toFixed(1)} ${y1.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
    }
    return d;
  };
  const baselineY = padT + plotH;
  const areaPath =
    count > 0
      ? `${smoothPath('inbound')} L ${xFor(count - 1).toFixed(1)} ${baselineY} L ${xFor(0).toFixed(1)} ${baselineY} Z`
      : '';
  const yTicks = [1, 0.5, 0].map((fraction) => ({
    value: Math.round(maxValue * fraction),
    y: yFor(maxValue * fraction),
  }));
  const axisIndexes = [];
  if (count <= 7) {
    for (let index = 0; index < count; index += 1) axisIndexes.push(index);
  } else if (range === 'today') {
    [0, 6, 12, 18, 23].forEach((index) => {
      if (index < count) axisIndexes.push(index);
    });
  } else {
    [0, Math.floor((count - 1) / 2), count - 1].forEach((index) => {
      if (!axisIndexes.includes(index)) axisIndexes.push(index);
    });
  }
  const activeBucket =
    activeIndex >= 0 && activeIndex < count ? buckets[activeIndex] : null;
  const activePct = activeIndex >= 0 && count > 0 ? (xFor(activeIndex) / W) * 100 : 50;

  return (
    <section className="card dash-chart" aria-labelledby="call-activity-title">
      <div className="dash-card-head chart-head">
        <div>
          <h2 id="call-activity-title" className="card__title">
            Call activity
          </h2>
          <div className="chart-total">
            <strong className="numeric">{total}</strong>
            <span>Total calls</span>
          </div>
        </div>
        <div className="chart-controls">
          <label className="sr-only" htmlFor="chart-range">
            Date range
          </label>
          <select
            id="chart-range"
            className="select select--sm chart-range"
            value={range}
            onChange={(event) => onRangeChange(event.target.value)}
          >
            <option value="today">Today</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="custom">Custom range</option>
          </select>
        </div>
      </div>
      {range === 'custom' ? (
        <div className="chart-custom">
          <label className="sr-only" htmlFor="chart-from">
            From date
          </label>
          <input
            id="chart-from"
            type="date"
            className="input input--sm"
            value={customFrom}
            max={customTo || undefined}
            onChange={(event) => onCustomFrom(event.target.value)}
          />
          <span className="muted small">to</span>
          <label className="sr-only" htmlFor="chart-to">
            To date
          </label>
          <input
            id="chart-to"
            type="date"
            className="input input--sm"
            value={customTo}
            min={customFrom || undefined}
            onChange={(event) => onCustomTo(event.target.value)}
          />
        </div>
      ) : null}
      <div className="chart-legend" aria-hidden="true">
        <span>
          <i className="legend-dot legend-dot--inbound" /> Inbound{' '}
          <b className="numeric">{inboundTotal}</b>
        </span>
        <span>
          <i className="legend-dot legend-dot--outbound" /> Outbound{' '}
          <b className="numeric">{outboundTotal}</b>
        </span>
      </div>
      {!valid ? (
        <div className="chart-empty">
          <div className="empty-state__icon" aria-hidden="true">
            <Icon name="chart" size={20} />
          </div>
          <div className="empty-state__title">Choose a date range</div>
          <p className="empty-state__text">
            Pick a start and end date to plot real call activity.
          </p>
        </div>
      ) : (
        <div className="chart-plot">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="chart-svg"
            role="img"
            aria-label={`Call activity chart with ${total} total calls`}
          >
            <defs>
              <linearGradient id="overviewChartGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgba(102, 88, 218, 0.18)" />
                <stop offset="100%" stopColor="rgba(102, 88, 218, 0)" />
              </linearGradient>
            </defs>
            {yTicks.map((tick) => (
              <g key={`tick-${tick.value}-${tick.y}`}>
                <line
                  x1={padL}
                  x2={W - padR}
                  y1={tick.y}
                  y2={tick.y}
                  className="chart-gridline"
                />
                <text x={padL - 8} y={tick.y + 4} textAnchor="end" className="chart-axis-text">
                  {tick.value}
                </text>
              </g>
            ))}
            {total === 0 ? (
              <line
                x1={padL}
                x2={W - padR}
                y1={baselineY}
                y2={baselineY}
                className="chart-baseline"
              />
            ) : (
              <>
                <path d={areaPath} className="chart-area" fill="url(#overviewChartGradient)" />
                <path d={smoothPath('inbound')} className="chart-line chart-line--inbound" />
                {outboundTotal > 0 ? (
                  <path
                    d={smoothPath('outbound')}
                    className="chart-line chart-line--outbound"
                  />
                ) : null}
                {activeBucket ? (
                  <g>
                    <line
                      x1={xFor(activeIndex)}
                      x2={xFor(activeIndex)}
                      y1={padT}
                      y2={baselineY}
                      className="chart-cursor"
                    />
                    <circle
                      cx={xFor(activeIndex)}
                      cy={yFor(activeBucket.inbound)}
                      r="4"
                      className="chart-point"
                    />
                    {outboundTotal > 0 ? (
                      <circle
                        cx={xFor(activeIndex)}
                        cy={yFor(activeBucket.outbound)}
                        r="4"
                        className="chart-point chart-point--outbound"
                      />
                    ) : null}
                  </g>
                ) : null}
              </>
            )}
            {axisIndexes.map((index) => (
              <text
                key={`axis-${buckets[index].key}`}
                x={xFor(index)}
                y={H - 8}
                textAnchor="middle"
                className="chart-axis-text"
              >
                {range === 'today' ? buckets[index].axis : buckets[index].axis}
              </text>
            ))}
          </svg>
          {total === 0 ? (
            <div className="chart-empty chart-empty--overlay">
              <div className="empty-state__icon" aria-hidden="true">
                <Icon name="chart" size={20} />
              </div>
              <div className="empty-state__title">No calls recorded in this period</div>
              <p className="empty-state__text">
                Real call activity will appear here once your AI receptionist receives calls.
              </p>
            </div>
          ) : (
            <>
              <div
                className="chart-hits"
                style={{
                  left: `${(padL / W) * 100}%`,
                  right: `${(padR / W) * 100}%`,
                  top: `${(padT / H) * 100}%`,
                  bottom: `${(padB / H) * 100}%`,
                  gridTemplateColumns: `repeat(${Math.max(count, 1)}, minmax(0, 1fr))`,
                }}
              >
                {buckets.map((bucket, index) => (
                  <button
                    key={`hit-${bucket.key}`}
                    type="button"
                    className="chart-hit"
                    aria-label={`${bucket.label}: ${bucket.inbound} inbound, ${bucket.outbound} outbound`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onMouseLeave={() => setActiveIndex(-1)}
                    onFocus={() => setActiveIndex(index)}
                    onBlur={() => setActiveIndex(-1)}
                  />
                ))}
              </div>
              {activeBucket ? (
                <div
                  className="chart-tooltip"
                  role="status"
                  style={{ left: `clamp(78px, ${activePct}%, calc(100% - 78px))` }}
                >
                  <b>{activeBucket.label}</b>
                  <span>
                    <i className="legend-dot legend-dot--inbound" /> Inbound{' '}
                    <strong className="numeric">{activeBucket.inbound}</strong>
                  </span>
                  <span>
                    <i className="legend-dot legend-dot--outbound" /> Outbound{' '}
                    <strong className="numeric">{activeBucket.outbound}</strong>
                  </span>
                </div>
              ) : null}
            </>
          )}
        </div>
      )}
      {valid && buckets.length > 0 ? (
        <details className="chart-table">
          <summary>View data table</summary>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Period</th>
                  <th scope="col" className="right">
                    Inbound
                  </th>
                  <th scope="col" className="right">
                    Outbound
                  </th>
                </tr>
              </thead>
              <tbody>
                {buckets.map((bucket) => (
                  <tr key={`row-${bucket.key}`}>
                    <td>{bucket.label}</td>
                    <td className="right numeric">{bucket.inbound}</td>
                    <td className="right numeric">{bucket.outbound}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
    </section>
  );
}

function InboundSparkline({ buckets }) {
  const values = buckets.map((bucket) => bucket.inbound);
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) {
    return (
      <div className="kpi-sparkline kpi-sparkline--empty" aria-hidden="true">
        <span className="kpi-baseline" />
      </div>
    );
  }
  const max = Math.max(1, ...values);
  const W = 170;
  const H = 54;
  const pad = 6;
  const step = values.length > 1 ? (W - pad * 2) / (values.length - 1) : 0;
  const points = values.map((value, index) => ({
    x: pad + index * step,
    y: H - pad - (value / max) * (H - pad * 2),
  }));
  let line = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    const midX = (previous.x + current.x) / 2;
    line += ` C ${midX.toFixed(1)} ${previous.y.toFixed(1)}, ${midX.toFixed(1)} ${current.y.toFixed(1)}, ${current.x.toFixed(1)} ${current.y.toFixed(1)}`;
  }
  const area = `${line} L ${points[points.length - 1].x.toFixed(1)} ${H - pad} L ${points[0].x.toFixed(1)} ${H - pad} Z`;
  return (
    <svg
      className="kpi-sparkline"
      viewBox={`0 0 ${W} ${H}`}
      aria-hidden="true"
      focusable="false"
    >
      <path d={area} className="kpi-sparkline__area" />
      <path d={line} className="kpi-sparkline__line" />
    </svg>
  );
}

export default function TodayPage() {
  const { client, profile, status } = useDashboardSession();
  const [view, setView] = useState(null);
  const [callRows, setCallRows] = useState([]);
  const [setupState, setSetupState] = useState(null);
  const [attentionTab, setAttentionTab] = useState('all');
  const [scheduleTab, setScheduleTab] = useState('all');
  const [chartRange, setChartRange] = useState('7');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState(null);
  const requestSeqRef = useRef(0);
  const loadedRef = useRef(false);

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
      const now = new Date();
      const cutoffIso = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const [
        ticketsRes,
        callsRes,
        followupsRes,
        walletRes,
        settingsRes,
        agentSettingsRes,
        branchesRes,
        catalogRes,
      ] = await Promise.all([
        fetchAllRows(() =>
          client
            .from('tickets')
            .select('id, number, type, priority, status, summary, due_at, created_at, updated_at')
            .in('status', ['open', 'in_progress', 'waiting_customer'])
            .order('created_at', { ascending: true })
            .order('id', { ascending: true }),
        ),
        fetchAllRows(() =>
          client
            .from('v_calls_masked')
            .select('id, contact_id, direction, started_at, duration_sec, intent, sentiment, review_flags, outcome, transferred, transfer_answered, unanswered_question, visit_planned, visit_branch, visit_time_text, summary')
            .gte('started_at', cutoffIso)
            .order('started_at', { ascending: false })
            .order('id', { ascending: true }),
        ),
        fetchAllRows(() =>
          client
            .from('v_followups_masked')
            .select('id, contact_id, ticket_id, kind, status, mode, requested_text, due_at, created_at')
            .in('kind', ['callback', 'missed_call'])
            .in('status', ['scheduled', 'needs_review'])
            .order('created_at', { ascending: false })
            .order('id', { ascending: true }),
        ),
        client.from('v_wallet').select('balance').maybeSingle(),
        client.from('settings').select('sla_hours, low_balance_amount').eq('id', 1).maybeSingle(),
        client
          .from('settings')
          .select(
            'deployment_status, deployment_app_version, languages, catalog_version, published_catalog_version',
          )
          .eq('id', 1)
          .maybeSingle(),
        fetchAllRows(() =>
          client
            .from('branches')
            .select('id, needs_confirmation, address, landmark, active')
            .order('id', { ascending: true }),
        ),
        fetchAllRows(() =>
          client
            .from('catalog_items')
            .select('id, needs_confirmation, active')
            .order('id', { ascending: true }),
        ),
      ]);
      if (seq !== requestSeqRef.current) return;
      if (
        ticketsRes?.error ||
        callsRes?.error ||
        followupsRes?.error ||
        walletRes?.error ||
        settingsRes?.error
      ) {
        throw new Error('load_failed');
      }
      const rows = Array.isArray(callsRes?.data) ? callsRes.data : [];
      setCallRows(rows);
      const nextView = buildTodayViewModel(
        {
          tickets: ticketsRes?.data ?? [],
          calls: rows,
          followups: followupsRes?.data ?? [],
          walletBalance: walletRes?.data?.balance ?? null,
          settings: settingsRes?.data ?? {},
        },
        { now: new Date() },
      );
      setView(nextView);
      setSetupState({
        settings:
          agentSettingsRes && !agentSettingsRes.error && agentSettingsRes.data
            ? agentSettingsRes.data
            : {},
        branches:
          branchesRes && !branchesRes.error && Array.isArray(branchesRes.data)
            ? branchesRes.data
            : [],
        catalog:
          catalogRes && !catalogRes.error && Array.isArray(catalogRes.data)
            ? catalogRes.data
            : [],
      });
      loadedRef.current = true;
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      if (!loadedRef.current) {
        setLoading(false);
        setError('Could not load Today. Please try again.');
      }
    }
  }, [client, status]);

  useEffect(() => {
    if (status === 'active' && client) {
      load();
    }
  }, [status, client, load]);

  useEffect(() => {
    return () => {
      requestSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  useLiveRefresh(client, ['calls', 'tickets', 'followups', 'wallet_entries'], load);

  if (status !== 'active') {
    return (
      <main className="page">
        <p role="status" aria-live="polite">
          Checking session…
        </p>
      </main>
    );
  }

  const lowBalanceAlarm =
    Boolean(view) &&
    Number.isFinite(view.balance) &&
    Number.isFinite(view.lowBalanceThreshold) &&
    view.balance <= view.lowBalanceThreshold;

  const sectionMap = {};
  if (view) {
    for (const section of view.sections) {
      sectionMap[section.key] = section;
    }
  }
  const nowMs = view ? new Date(view.now).getTime() : Date.now();
  const todayKey = view ? formatIst(view.now).slice(0, 10) : '';
  const countFor = (key) => sectionMap[key]?.count ?? 0;

  const recentCalls = callRows.slice(0, 6);
  const inboundTodayRows = callRows.filter(
    (row) => toIstDateString(row.started_at) === todayKey && row.direction !== 'outbound',
  );
  const yesterdayKey = toIstDateString(nowMs - DAY_MS);
  const nowClock = formatIstTime(view ? view.now : nowMs);
  const inboundYesterdayRows = callRows.filter(
    (row) =>
      toIstDateString(row.started_at) === yesterdayKey &&
      row.direction !== 'outbound' &&
      formatIstTime(row.started_at) <= nowClock,
  );
  const inboundToday = inboundTodayRows.length;
  const inboundYesterday = inboundYesterdayRows.length;
  let compareText = 'No calls recorded today';
  let compareTone = 'neutral';
  if (inboundToday > 0 && inboundYesterday > 0) {
    const pct = Math.round(((inboundToday - inboundYesterday) / inboundYesterday) * 100);
    if (pct > 0) {
      compareText = `↑ ${pct}% vs yesterday`;
      compareTone = 'up';
    } else if (pct < 0) {
      compareText = `↓ ${Math.abs(pct)}% vs yesterday`;
      compareTone = 'down';
    } else {
      compareText = 'Same as yesterday';
    }
  } else if (inboundToday > 0) {
    compareText = 'No calls yesterday';
    compareTone = 'up';
  } else if (inboundYesterday > 0) {
    compareText = 'No calls yet today';
  }
  const sevenDay = buildChartBuckets(callRows, '7', nowMs, '', '');
  const sparkBuckets = sevenDay.buckets;

  const estimateSection = sectionMap.estimate_requests;
  const estimateHighCount =
    estimateSection && Array.isArray(estimateSection.items)
      ? estimateSection.items.filter(
          (item) => item.priority === 'high' || item.priority === 'urgent',
        ).length
      : 0;
  const callbackSection = sectionMap.due_callbacks;
  const callbackItems = callbackSection && Array.isArray(callbackSection.items)
    ? callbackSection.items
    : [];
  const callbacksDueNow = callbackItems.filter((item) => Boolean(item.due_at)).length;
  const callbacksNeedingTime = callbackItems.filter((item) => !item.due_at).length;
  const visitSection = sectionMap.planned_visits;
  const visitItems = visitSection && Array.isArray(visitSection.items)
    ? visitSection.items
    : [];
  const visitBranches = new Set(
    visitItems.map((item) => item.visit_branch).filter((branch) => Boolean(branch)),
  );
  const visitBranchCount = visitBranches.size;

  const kpis = [
    {
      key: 'inbound_calls',
      label: 'Inbound calls',
      value: inboundToday,
      sub: compareText,
      icon: 'trending-up',
      href: `/calls?date=${todayKey}`,
    },
    {
      key: 'estimates',
      label: 'Estimates waiting',
      value: countFor('estimate_requests'),
      sub: estimateHighCount > 0 ? `${estimateHighCount} high priority` : 'No high priority',
      icon: 'file',
      href: '/tickets',
    },
    {
      key: 'callbacks',
      label: 'Callbacks',
      value: countFor('due_callbacks'),
      sub:
        callbackItems.length === 0
          ? 'No callbacks due'
          : callbacksNeedingTime > 0 && callbacksDueNow > 0
            ? `${callbacksDueNow} due now · ${callbacksNeedingTime} need a time`
            : callbacksNeedingTime > 0
              ? `${callbacksNeedingTime} need a time`
              : `${callbacksDueNow} due now`,
      meta: 'Scheduled callbacks due',
      icon: 'calendar-clock',
      href: '/followups',
    },
    {
      key: 'visits',
      label: 'Planned visits',
      value: countFor('planned_visits'),
      sub:
        visitItems.length === 0
          ? 'No visits planned'
          : visitBranchCount > 0
            ? `Across ${visitBranchCount} branch${visitBranchCount === 1 ? '' : 'es'}`
            : 'Branch not specified',
      icon: 'store',
      href: '#today-planned_visits',
    },
  ];

  const attentionSections = ['complaints_urgent', 'estimate_requests', 'due_tickets']
    .map((key) => sectionMap[key])
    .filter(Boolean);
  const allAttentionItems = [];
  for (const section of attentionSections) {
    for (const item of section.items) {
      allAttentionItems.push({ ...item, attentionSection: section.key });
    }
  }
  const attentionCounts = {
    all: allAttentionItems.length,
    urgent: allAttentionItems.filter(
      (item) =>
        item.priority === 'urgent' ||
        item.attentionSection === 'complaints_urgent',
    ).length,
    estimates: allAttentionItems.filter(
      (item) => item.type === 'estimate_request' || item.attentionSection === 'estimate_requests',
    ).length,
    complaints: allAttentionItems.filter(
      (item) =>
        item.type === 'complaint' ||
        (item.attentionSection === 'complaints_urgent' && item.type !== 'estimate_request'),
    ).length,
  };
  const attentionItems = allAttentionItems
    .filter((item) => {
      if (attentionTab === 'urgent') {
        return (
          item.priority === 'urgent' || item.attentionSection === 'complaints_urgent'
        );
      }
      if (attentionTab === 'estimates') {
        return (
          item.type === 'estimate_request' || item.attentionSection === 'estimate_requests'
        );
      }
      if (attentionTab === 'complaints') {
        return (
          item.type === 'complaint' ||
          (item.attentionSection === 'complaints_urgent' && item.type !== 'estimate_request')
        );
      }
      return true;
    })
    .slice(0, 5);
  const hasUrgentAttention = allAttentionItems.some(
    (item) => item.priority === 'urgent' || item.type === 'complaint',
  );

  const missedCount = countFor('missed_lost_calls') + countFor('failed_transfers');
  const unansweredSection = sectionMap.unanswered_questions;
  const topUnanswered =
    unansweredSection && unansweredSection.items.length > 0
      ? unansweredSection.items[0].unanswered_question
      : null;
  const qualityCounts = {
    review: countFor('flagged_calls'),
    missed: missedCount,
    unanswered: countFor('unanswered_questions'),
  };
  const qualityTotal = qualityCounts.review + qualityCounts.missed + qualityCounts.unanswered;

  const agentSettings = setupState?.settings || {};
  const setupBranches = setupState?.branches || [];
  const setupCatalog = setupState?.catalog || [];
  const branchesLoaded = setupBranches.length > 0;
  const branchesConfirmed =
    branchesLoaded &&
    setupBranches.every(
      (branch) =>
        branch.needs_confirmation === false &&
        Boolean(branch.address || branch.landmark),
    );
  const catalogLoaded = setupCatalog.length > 0;
  const pricesConfirmed =
    catalogLoaded &&
    setupCatalog.every(
      (row) =>
        row.needs_confirmation === false ||
        (!row.active && row.needs_confirmation === undefined),
    );
  const languagesConfigured =
    typeof agentSettings.languages === 'string' && agentSettings.languages.trim() !== '';
  const agentReleased =
    agentSettings.deployment_status === 'active' &&
    agentSettings.deployment_app_version !== null &&
    agentSettings.deployment_app_version !== undefined;
  const pendingChanges =
    Number.isInteger(agentSettings.catalog_version) &&
    Number.isInteger(agentSettings.published_catalog_version) &&
    agentSettings.catalog_version !== agentSettings.published_catalog_version;
  const setupItems = [
    {
      title: 'Business number connected',
      text: agentReleased
        ? `Deployment is active on agent version ${agentSettings.deployment_app_version}.`
        : 'Inbound number and deployment are not active yet.',
      done: agentReleased,
      href: '/agent',
    },
    {
      title: 'Branch information imported',
      text: branchesLoaded
        ? `${setupBranches.length} branch${setupBranches.length === 1 ? '' : 'es'} loaded from the database.`
        : 'No branch information has been added yet.',
      done: branchesLoaded,
      href: '/branches',
    },
    {
      title: 'Product catalog imported',
      text: catalogLoaded
        ? `${setupCatalog.length} catalog item${setupCatalog.length === 1 ? '' : 's'} loaded.`
        : 'No product catalog items have been added yet.',
      done: catalogLoaded,
      href: '/catalog',
    },
    {
      title: 'Confirm branch details',
      text: branchesConfirmed
        ? 'Every branch has confirmed contact details and landmarks.'
        : 'Confirm address and landmark so the agent shares only checked information.',
      done: branchesConfirmed,
      href: '/branches',
    },
    {
      title: 'Confirm product prices and units',
      text: pricesConfirmed
        ? 'Every catalog row has confirmed details and a price unit.'
        : 'Unconfirmed prices are excluded from quotes until the unit is confirmed.',
      done: pricesConfirmed,
      href: '/catalog',
    },
    {
      title: 'Configure and test languages',
      text: languagesConfigured
        ? 'Languages are named. Confirm a successful test call in each language before go-live.'
        : 'No calling languages are named yet.',
      done: languagesConfigured,
      href: '/settings',
    },
    {
      title: 'Test and release your AI agent',
      text:
        agentReleased && !pendingChanges
          ? 'The AI agent is live on the expected version.'
          : pendingChanges
            ? 'Catalog changes are waiting to be published to the agent.'
            : 'Prepare staging knowledge and release when the checklist passes.',
      done: agentReleased && !pendingChanges,
      href: '/publish',
    },
  ];
  const setupDoneCount = setupItems.filter((item) => item.done).length;
  const setupPercent = Math.round((setupDoneCount / setupItems.length) * 100);
  const setupComplete = setupDoneCount === setupItems.length;
  const isSetupMode = Boolean(setupState) && !setupComplete;
  const hasOperationalWork =
    allAttentionItems.length > 0 ||
    countFor('due_callbacks') > 0 ||
    countFor('planned_visits') > 0 ||
    recentCalls.length > 0;

  const attentionRow = view ? (
      <div className={hasUrgentAttention ? 'dash-row dash-row--attention-first' : 'dash-row'}>
        <section className="card inbox-card" aria-label="Needs attention">
          <div className="dash-card-head">
            <div className="dash-card-title-row">
              <h2 className="card__title">Needs attention</h2>
              {allAttentionItems.length > 0 ? (
                <span className="count-badge">{allAttentionItems.length}</span>
              ) : null}
            </div>
            <Link className="card__link" href="/tickets">
              View all <Icon name="arrow-right" size={13} />
            </Link>
          </div>
          <div className="inbox-tabs attention-tabs" role="tablist" aria-label="Attention filters">
            {[
              ['all', 'All'],
              ['urgent', 'Urgent'],
              ['estimates', 'Estimates'],
              ['complaints', 'Complaints'],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={attentionTab === key}
                className={attentionTab === key ? 'tab-btn is-active' : 'tab-btn'}
                onClick={() => setAttentionTab(key)}
              >
                {label} <span className="tab-btn__count">{attentionCounts[key]}</span>
              </button>
            ))}
          </div>
          {attentionItems.length === 0 ? (
            <div className="empty-state empty-state--compact today-section-empty">
              <div className="empty-state__icon" aria-hidden="true">
                <Icon name="check" size={20} />
              </div>
              <div className="empty-state__title">Nothing needs attention</div>
              <p className="empty-state__text">
                New complaints, urgent tickets and estimate requests will appear here.
              </p>
            </div>
          ) : (
            <div className="attention-list">
              {attentionItems.map((item) => (
                <Link
                  key={`${item.attentionSection}-${item.id ?? item.ticket_number}`}
                  className="attention-row"
                  href="/tickets"
                >
                  <span className="attention-row__icon" aria-hidden="true">
                    <Icon
                      name={
                        item.priority === 'urgent' || item.type === 'complaint'
                          ? 'alert-triangle'
                          : 'file'
                      }
                      size={16}
                    />
                  </span>
                  <div className="attention-row__main">
                    <div className="attention-row__title">
                      {item.summary || item.type || 'Ticket'}
                    </div>
                    <div className="attention-row__meta">
                      <span className="mono">{item.ticket_number}</span>
                      <span className="muted">·</span>
                      <span>{humanise(item.type || 'ticket')}</span>
                      {item.status ? (
                        <>
                          <span className="muted">·</span>
                          <span>{humanise(item.status)}</span>
                        </>
                      ) : null}
                      {view.slaConfigured && item.due_at ? (
                        <>
                          <span className="muted">·</span>
                          <span>Due {formatIst(item.due_at)}</span>
                        </>
                      ) : null}
                      {view.slaConfigured && item.due_at && item.overdue ? (
                        <span className="pill pill-urgent">Overdue</span>
                      ) : null}
                    </div>
                  </div>
                  <div className="attention-row__right">
                    {item.priority ? (
                      <span
                        className={`badge badge--${
                          PRIORITY_TONES[item.priority] || 'neutral'
                        }`}
                      >
                        {item.priority}
                      </span>
                    ) : null}
                    {item.created_at ? (
                      <span
                        className="attention-row__time"
                        title={formatIst(item.created_at)}
                      >
                        {relativeTimeLabel(item.created_at, nowMs)}
                      </span>
                    ) : null}
                    <Icon name="chevron-right" size={15} className="chevron" />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="card schedule-card" aria-label="Today's schedule">
          <div className="dash-card-head">
            <div className="dash-card-title-row">
              <h2 className="card__title">Today&apos;s schedule</h2>
            </div>
            <Link className="card__link" href="/followups">
              View schedule <Icon name="arrow-right" size={13} />
            </Link>
          </div>
          <div className="inbox-tabs" role="tablist" aria-label="Schedule filters">
            {[
              ['all', 'All', countFor('due_callbacks') + countFor('planned_visits')],
              ['callbacks', 'Callbacks', countFor('due_callbacks')],
              ['visits', 'Visits', countFor('planned_visits')],
            ].map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={scheduleTab === key}
                className={scheduleTab === key ? 'tab-btn is-active' : 'tab-btn'}
                onClick={() => setScheduleTab(key)}
              >
                {label} <span className="tab-btn__count">{count}</span>
              </button>
            ))}
          </div>
          {countFor('due_callbacks') + countFor('planned_visits') === 0 ? (
            <div className="empty-state empty-state--compact schedule-empty">
              <div className="empty-state__icon" aria-hidden="true">
                <Icon name="calendar-clock" size={20} />
              </div>
              <div className="empty-state__title">Nothing scheduled today</div>
              <p className="empty-state__text">
                Callbacks due and planned visits will appear here.
              </p>
              <Link className="btn btn--sm btn--secondary mt-2" href="/followups">
                View follow-ups <Icon name="arrow-right" size={13} />
              </Link>
            </div>
          ) : (
            <div className="schedule-groups">
              {view.sections.map((section) => (
                section.key === 'due_callbacks' &&
                (scheduleTab === 'all' || scheduleTab === 'callbacks') ? (
                  <TodaySection
                    key={section.key}
                    section={section}
                    view={view}
                    client={client}
                    profile={profile}
                    onChanged={load}
                  />
                ) : section.key === 'planned_visits' &&
                  (scheduleTab === 'all' || scheduleTab === 'visits') ? (
                  <TodaySection
                    key={section.key}
                    section={section}
                    view={view}
                    client={client}
                    profile={profile}
                    onChanged={load}
                  />
                ) : null
              ))}
            </div>
          )}
        </section>
      </div>
  ) : null;

  const qualitySection = view ? (
      <section
        className={
          qualityTotal === 0
            ? 'card panel dash-quality dash-quality--clear'
            : 'card panel dash-quality'
        }
        aria-label="AI quality and exceptions"
      >
        {qualityTotal === 0 ? (
          <>
            <div className="quality-clear">
              <span className="quality-clear__icon" aria-hidden="true">
                <Icon name="check" size={15} />
              </span>
              <span>No pending call reviews or exceptions</span>
            </div>
            <Link className="card__link" href="/reports">
              View reports <Icon name="arrow-up-right" size={14} />
            </Link>
          </>
        ) : (
          <>
            <div className="panel-head">
              <h2 className="panel-title">AI quality &amp; exceptions</h2>
              <Link className="card__link" href="/reports">
                View report <Icon name="arrow-up-right" size={14} />
              </Link>
            </div>
            <div className="quality-grid mt">
              <Link className="quality-item" href="/review">
                <span className="icon-box" aria-hidden="true">
                  <Icon name="list-checks" size={18} />
                </span>
                <span className="quality-item__body">
                  <span className="quality-item__label">Calls to review</span>
                  <strong className="numeric">{qualityCounts.review}</strong>
                </span>
                <Icon name="arrow-up-right" size={16} className="quality-item__arrow" />
              </Link>
              <Link className="quality-item" href="/calls">
                <span className="icon-box" aria-hidden="true">
                  <Icon name="audio-lines" size={18} />
                </span>
                <span className="quality-item__body">
                  <span className="quality-item__label">Missed &amp; transfers</span>
                  <strong className="numeric">{qualityCounts.missed}</strong>
                </span>
                <Icon name="arrow-up-right" size={16} className="quality-item__arrow" />
              </Link>
              <Link className="quality-item" href="/reports">
                <span className="icon-box" aria-hidden="true">
                  <Icon name="file" size={18} />
                </span>
                <span className="quality-item__body">
                  <span className="quality-item__label">Unanswered questions</span>
                  <strong className="numeric">{qualityCounts.unanswered}</strong>
                </span>
                <Icon name="arrow-up-right" size={16} className="quality-item__arrow" />
              </Link>
            </div>
          </>
        )}
      </section>
  ) : null;

  const conversationsSection = view ? (
      <section className="card card--flush conversations-card" aria-labelledby="today-recent-calls">
        <div className="dash-card-head">
          <div>
            <h2 className="card__title" id="today-recent-calls">
              Recent conversations
            </h2>
          </div>
          <Link className="card__link" href="/calls">
            View all <Icon name="arrow-up-right" size={14} />
          </Link>
        </div>
        {recentCalls.length === 0 ? (
          <div className="empty-state empty-state--compact conversations-empty">
            <div className="empty-state__icon" aria-hidden="true">
              <Icon name="audio-lines" size={20} />
            </div>
            <div className="empty-state__title">No conversations yet</div>
            <p className="empty-state__text">
              Completed calls will appear here once your AI receptionist starts receiving calls.
            </p>
            <Link className="btn btn--sm btn--secondary mt-2" href="/agent">
              Check agent setup <Icon name="arrow-right" size={13} />
            </Link>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table conversations-table">
              <thead>
                <tr>
                  <th scope="col">Caller</th>
                  <th scope="col">Enquiry</th>
                  <th scope="col">Outcome</th>
                  <th scope="col" className="right">
                    Duration
                  </th>
                  <th scope="col" className="right">
                    Time
                  </th>
                  <th scope="col" aria-label="Open call" />
                </tr>
              </thead>
              <tbody>
                {recentCalls.map((row) => (
                  <tr key={row.id} className="is-clickable">
                    <td>
                      <div className="conv-caller">
                        <span className="conv-avatar" aria-hidden="true">
                          <Icon name={row.contact_id ? 'user' : 'audio-lines'} size={15} />
                        </span>
                        <div className="conv-caller__text">
                          <Link className="cell-main" href={`/call?id=${row.id}`}>
                            {row.contact_id ? 'Customer' : 'Unknown caller'}
                          </Link>
                          {row.contact_id ? (
                            <Link
                              className="cell-sub"
                              href={`/contacts?id=${row.contact_id}`}
                            >
                              Contact
                            </Link>
                          ) : (
                            <span className="cell-sub">
                              {row.direction === 'outbound' ? 'Outbound call' : 'Inbound call'}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="cell-main clip-1">
                        {row.intent ? humanise(row.intent) : '—'}
                      </div>
                      {row.summary ? (
                        <div className="cell-sub clip-1">{row.summary}</div>
                      ) : null}
                    </td>
                    <td>
                      <span className={`badge badge--${badgeToneForOutcome(row.outcome)}`}>
                        {row.outcome ? humanise(row.outcome) : '—'}
                      </span>
                    </td>
                    <td className="right numeric muted">{formatDuration(row.duration_sec)}</td>
                    <td className="right numeric muted" title={formatIst(row.started_at)}>
                      {formatIstTime(row.started_at)}
                    </td>
                    <td className="right">
                      <Link
                        className="conv-open"
                        href={`/call?id=${row.id}`}
                        aria-label="Open conversation"
                      >
                        <Icon name="chevron-right" size={15} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
  ) : null;

  const chartRow = view ? (
    <div className="dash-row dash-row--chart">
      <CallActivityChart
        rows={callRows}
        nowMs={nowMs}
        range={chartRange}
        onRangeChange={setChartRange}
        customFrom={customFrom}
        customTo={customTo}
        onCustomFrom={setCustomFrom}
        onCustomTo={setCustomTo}
      />
      <AgentCard agentSettings={agentSettings} balance={view.balance} />
    </div>
  ) : null;

  const operationalQueues = view ? (
    <>
      {attentionRow}
      {qualitySection}
      {conversationsSection}
    </>
  ) : null;

  return (
    <main className="page dash-page">
      {!online ? (
        <div className="notice notice-warn online-notice" role="status">
          <div>
            <strong>Live updates are temporarily unavailable.</strong> Showing the last loaded
            information. The AI calling line is not affected by this dashboard connection issue.
          </div>
          <button type="button" className="btn btn--sm" onClick={() => load()}>
            Retry
          </button>
        </div>
      ) : null}

      {lowBalanceAlarm ? (
        <div className="notice notice-warn" role="status">
          <Icon name="alert-triangle" />
          <div className="banner__body">
            <span className="banner__title">Low balance:</span> {formatCurrency(view.balance)}{' '}
            is at or below the alert threshold {formatCurrency(view.lowBalanceThreshold)}.
            <div className="banner__actions">
              <Link className="btn btn--sm" href="/credit">
                View billing
              </Link>
            </div>
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="dash-skeleton" role="status" aria-live="polite">
          <span className="sr-only">Loading Today…</span>
          <div className="dash-skeleton__kpis">
            <span className="skeleton" />
            <span className="skeleton" />
            <span className="skeleton" />
            <span className="skeleton" />
          </div>
          <div className="dash-skeleton__row">
            <span className="skeleton" />
            <span className="skeleton" />
          </div>
        </div>
      ) : error ? (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn" onClick={() => load()}>
            Retry
          </button>
        </div>
      ) : view ? (
        isSetupMode ? (
          <>
            <header className="page-head dash-head">
              <div>
                <h1 className="page-title">Welcome to CallDesk</h1>
                <p className="page-sub">
                  Let&apos;s get your AI receptionist ready.{' '}
                  <span className="dash-head__date">
                    {formatLongDate(view.now)} ·{' '}
                    <span title="Times shown in IST">IST</span>
                  </span>
                </p>
              </div>
              <div className="page-actions">
                <Link className="btn btn--primary" href="/tickets">
                  <Icon name="plus" size={15} /> Open tickets
                </Link>
              </div>
            </header>

            <div className="setup-dash-grid">
              <section className="card setup-dash-card" aria-labelledby="setup-dash-title">
                <div className="setup-dash-card__head">
                  <div>
                    <h2 id="setup-dash-title" className="card__title">
                      Complete your setup
                    </h2>
                    <p className="card__sub">
                      {setupDoneCount} of {setupItems.length} sections completed
                    </p>
                  </div>
                  <strong className="setup-dash-card__percent numeric">{setupPercent}%</strong>
                </div>
                <div
                  className="setup-progress__bar"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={setupPercent}
                  aria-label="Setup progress"
                >
                  <span style={{ width: `${setupPercent}%` }} />
                </div>
                <ul className="setup-dash-list">
                  {setupItems.map((item) => (
                    <li
                      className={item.done ? 'setup-dash-row is-done' : 'setup-dash-row'}
                      key={item.title}
                    >
                      <span className="setup-row__icon" aria-hidden="true">
                        {item.done ? <Icon name="check" size={12} /> : null}
                      </span>
                      <div className="setup-dash-row__body">
                        <Link className="setup-dash-row__title" href={item.href}>
                          {item.title}
                        </Link>
                        <div className="setup-dash-row__text">{item.text}</div>
                      </div>
                      {item.done ? (
                        <span className="badge badge--green">
                          <Icon name="check" size={11} /> Done
                        </span>
                      ) : (
                        <Link className="btn btn--sm btn--secondary" href={item.href}>
                          Review <Icon name="arrow-right" size={12} />
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
                <div className="setup-dash-card__foot">
                  <Link className="btn btn--primary" href="/setup">
                    Continue setup <Icon name="arrow-right" size={14} />
                  </Link>
                </div>
              </section>

              <div className="stack setup-side">
                <AgentCard agentSettings={agentSettings} balance={view.balance} setupMode />
                <section className="card panel launch-req" aria-labelledby="overview-launch-req">
                  <h2 id="overview-launch-req" className="panel-title">
                    Launch requirements
                  </h2>
                  <div className="mt-2">
                    {[
                      { label: 'Business information', done: agentReleased },
                      { label: 'Language testing', done: languagesConfigured },
                      {
                        label: 'Knowledge verification',
                        done: branchesConfirmed && pricesConfirmed,
                      },
                      {
                        label: 'Provider checks',
                        done: agentReleased && !pendingChanges,
                      },
                    ].map((requirement) => (
                      <div className="info-row" key={requirement.label}>
                        <span>{requirement.label}</span>
                        <span
                          className={
                            requirement.done ? 'badge badge--green' : 'badge badge--amber'
                          }
                        >
                          {requirement.done ? 'Done' : 'Pending'}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </div>

            <section className="explore-strip" aria-label="Explore your workspace">
              <h2 className="section-label">Explore your workspace</h2>
              <div className="explore-strip__grid">
                <Link className="explore-card" href="/catalog">
                  <span className="explore-card__icon" aria-hidden="true">
                    <Icon name="package" size={17} />
                  </span>
                  <span>
                    <b>Manage products</b>
                    <small>Confirm prices, units and knowledge</small>
                  </span>
                  <Icon name="arrow-right" size={14} />
                </Link>
                <Link className="explore-card" href="/agent">
                  <span className="explore-card__icon" aria-hidden="true">
                    <Icon name="audio-lines" size={17} />
                  </span>
                  <span>
                    <b>Configure agent</b>
                    <small>Deployment status and behaviour</small>
                  </span>
                  <Icon name="arrow-right" size={14} />
                </Link>
                <Link className="explore-card" href="/staff-hours">
                  <span className="explore-card__icon" aria-hidden="true">
                    <Icon name="users" size={17} />
                  </span>
                  <span>
                    <b>Invite staff</b>
                    <small>Roles, hours and transfers</small>
                  </span>
                  <Icon name="arrow-right" size={14} />
                </Link>
              </div>
            </section>

            {hasOperationalWork ? (
              <div className="setup-work">
                <h2 className="section-heading">Work already arriving</h2>
                {operationalQueues}
              </div>
            ) : null}
          </>
        ) : (
          <>
            <header className="page-head dash-head">
              <div>
                <h1 className="page-title">Overview</h1>
                <p className="page-sub">
                  {formatLongDate(view.now)} ·{' '}
                  <span title="Times shown in IST">IST</span>
                </p>
              </div>
              <div className="page-actions">
                <Link className="btn btn--ghost" href="/setup">
                  <Icon name="list-checks" size={15} /> Setup
                </Link>
                <Link className="btn" href={`/calls?date=${todayKey}`}>
                  <Icon name="calendar" size={15} /> Today
                </Link>
                <Link className="btn btn--primary" href="/tickets">
                  <Icon name="plus" size={15} /> New ticket
                </Link>
              </div>
            </header>

            <section className="dash-kpis" aria-label="Today overview">
              {kpis.map((stat) => (
                <Link
                  className={
                    stat.key === 'inbound_calls'
                      ? 'card kpi dash-kpi dash-kpi--primary'
                      : 'card kpi dash-kpi'
                  }
                  key={stat.key}
                  href={stat.href}
                >
                  <div className="kpi__top">
                    <span className="kpi__label">
                      <Icon name={stat.icon} size={15} /> {stat.label}
                    </span>
                    <span className="kpi__arrow" aria-hidden="true">
                      <Icon name="trending-up" size={15} />
                    </span>
                  </div>
                  <div className="dash-kpi__body">
                    <div className="kpi__value">{stat.value}</div>
                    {stat.key === 'inbound_calls' ? (
                      <InboundSparkline buckets={sparkBuckets} />
                    ) : null}
                  </div>
                  <div
                    className={
                      stat.key === 'inbound_calls'
                        ? `kpi__sub kpi__sub--${compareTone}`
                        : 'kpi__sub'
                    }
                  >
                    {stat.sub}
                  </div>
                </Link>
              ))}
            </section>

            {hasUrgentAttention ? (
              <>
                {attentionRow}
                {chartRow}
              </>
            ) : (
              <>
                {chartRow}
                {attentionRow}
              </>
            )}
            {qualitySection}
            {conversationsSection}
          </>
        )
      ) : null}
    </main>
  );
}
