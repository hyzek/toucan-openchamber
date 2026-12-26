import { Check, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  HISTORY_GROUPS,
  STATS_RANGES,
  getStatsDataset,
  type HistoryGroup,
  type StatsDataset,
  type StatsRange,
} from '../../data/stats';
import { useScrollEdges } from '../../lib/hooks';
import { ScrollOverlay } from '../OverlayScroll';
import { Segmented } from '../Segmented';
import {
  formatCompact,
  formatCost,
  formatDecimal,
  formatPercent,
  formatTokens,
  formatUpdatedAt,
} from '../../lib/format';

type ActivityMetric = 'steps' | 'tokens';
type ModelMetric = 'tokens' | 'cost' | 'steps';

const TOKEN_COLORS = {
  input: '#4da3e0',
  output: '#5bb98b',
  cacheRead: '#d6a044',
  cacheWrite: '#d97757',
};

const RANGE_DAYS: Record<StatsRange, string> = {
  today: 'today',
  '7d': 'the last 7 days',
  '30d': 'the last 30 days',
  '90d': 'the last 90 days',
};

function niceMax(value: number): number {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const scaled = value / magnitude;
  const step = scaled <= 1.2 ? 1.2 : scaled <= 2 ? 2 : scaled <= 2.5 ? 2.5 : scaled <= 5 ? 5 : 10;
  return step * magnitude;
}

interface ChartProps {
  values: number[];
  labels: string[];
  tickFormatter: (value: number) => string;
  axis: [string, string];
  color?: string;
  label: string;
}

function BarChart({
  values,
  labels,
  tickFormatter,
  axis,
  color = '#4da3e0',
  label,
}: ChartProps) {
  const [active, setActive] = useState<number | null>(null);
  const max = niceMax(Math.max(...values, 0));
  const ticks = [1, 0.75, 0.5, 0.25, 0].map((ratio) => ({
    pct: ratio * 100,
    label: tickFormatter(max * ratio),
  }));
  const dense = values.length > 12;

  return (
    <div className="chart" role="group" aria-label={label}>
      <div className="chart__y" aria-hidden="true">
        {ticks.map((tick) => (
          <span key={tick.pct}>{tick.label}</span>
        ))}
      </div>
      <div className="chart__main">
        <div className="chart__plot">
          <div className="chart__grid" aria-hidden="true">
            {ticks.map((tick) => (
              <span key={tick.pct} style={{ bottom: `${tick.pct}%` }} />
            ))}
          </div>
          <div
            className={`chart__bars ${dense ? 'is-dense' : ''}`}
            onMouseLeave={() => setActive(null)}
          >
            {values.map((value, index) => (
              <span
                key={index}
                className={`chart__bar ${active === index ? 'is-active' : ''}`}
                style={{
                  height: `${Math.max(2, (value / max) * 100)}%`,
                  background: color,
                }}
                role="img"
                aria-label={`${labels[index] ?? index + 1}: ${tickFormatter(value)}`}
                onMouseEnter={() => setActive(index)}
              />
            ))}
          </div>
          {active !== null && values[active] !== undefined && (
            <div
              className="chart__tooltip"
              role="status"
              style={{
                left: `clamp(56px, ${((active + 0.5) / values.length) * 100}%, calc(100% - 56px))`,
                bottom: `${Math.min(84, Math.max(8, (values[active] / max) * 100 + 4))}%`,
              }}
            >
              <span>{labels[active] ?? `#${active + 1}`}</span>
              <strong>{tickFormatter(values[active])}</strong>
            </div>
          )}
        </div>
        <div className="chart__x" aria-hidden="true">
          <span>{axis[0]}</span>
          <span>{axis[1]}</span>
        </div>
      </div>
    </div>
  );
}

interface StatsPageProps {
  live?: boolean;
  dataset?: StatsDataset | null;
  range?: StatsRange;
  onRangeChange?: (range: StatsRange) => void;
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
}

export function StatsPage({
  live = false,
  dataset: liveDataset,
  range: controlledRange,
  onRangeChange,
  loading = false,
  error = null,
  onRefresh,
}: StatsPageProps = {}) {
  const pageRef = useScrollEdges<HTMLDivElement>();
  const [internalRange, setInternalRange] = useState<StatsRange>('30d');
  const [activityMetric, setActivityMetric] = useState<ActivityMetric>('steps');
  const [historyGroup, setHistoryGroup] = useState<HistoryGroup>('provider');
  const [modelMetric, setModelMetric] = useState<ModelMetric>('tokens');
  const [showTools, setShowTools] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(() => formatUpdatedAt(new Date()));
  const range = controlledRange ?? internalRange;
  const setRange = (next: StatsRange) => {
    if (controlledRange === undefined) setInternalRange(next);
    onRangeChange?.(next);
  };

  const dataset = useMemo(
    () => (live ? liveDataset ?? null : getStatsDataset(range)),
    [live, liveDataset, range],
  );
  if (live && !dataset) {
    return (
      <>
        <div ref={pageRef} className="page page--narrow stats-page">
          <header className="page-head">
            <div>
              <h1>Statistics</h1>
              <p>Usage recorded by OpenCode across local sessions.</p>
            </div>
          </header>
          <div className="empty-state">
            <strong>{error ? 'Statistics unavailable' : 'Loading statistics…'}</strong>
            <p>
              {error
                ? error
                : 'Reading live session aggregates from the local OpenCode service.'}
            </p>
            {error && onRefresh ? (
              <button type="button" className="btn btn--ghost btn--sm" onClick={onRefresh}>
                Try again
              </button>
            ) : null}
          </div>
        </div>
        <ScrollOverlay targetRef={pageRef} />
      </>
    );
  }
  if (!dataset) return null;

  const cacheTotal =
    dataset.tokensIn + dataset.tokensOut + dataset.tokensCacheRead + dataset.tokensCacheWrite;
  const compositionPct = (value: number) => (cacheTotal === 0 ? 0 : (value / cacheTotal) * 100);
  const cacheHitPct =
    dataset.tokensIn + dataset.tokensCacheRead + dataset.tokensCacheWrite === 0
      ? 0
      : (dataset.tokensCacheRead /
          (dataset.tokensIn + dataset.tokensCacheRead + dataset.tokensCacheWrite)) *
        100;

  const effectiveActivityMetric: ActivityMetric = live ? 'steps' : activityMetric;
  const activityValues = dataset.activity.map((point) =>
    effectiveActivityMetric === 'steps' ? point.steps : point.tokens,
  );
  const activityCaption =
    effectiveActivityMetric === 'steps' ? 'Model steps per day' : 'Tokens processed per day';

  const historyValues = dataset.history.map((point) => point.cost);
  const modelMax = Math.max(
    ...dataset.models.map((model) =>
      modelMetric === 'tokens' ? model.tokens : modelMetric === 'cost' ? model.cost : model.steps,
    ),
    1,
  );
  const toolMax = Math.max(...dataset.tools.map((tool) => tool.calls), 1);

  const metrics = [
    {
      label: 'Sessions',
      value: dataset.sessions.toLocaleString('en-US'),
      sub: `${dataset.subagents.toLocaleString('en-US')} subagents`,
    },
    {
      label: 'Prompts',
      value: dataset.prompts.toLocaleString('en-US'),
      sub: 'Messages sent by you',
    },
    {
      label: 'Tokens',
      value: formatTokens(dataset.tokensTotal),
      sub: `In ${formatTokens(dataset.tokensIn)} · Out ${formatTokens(dataset.tokensOut)} · Cache ${formatTokens(dataset.tokensCacheRead)}`,
    },
    {
      label: 'Cost',
      value: formatCost(dataset.cost),
      sub: 'Billed and estimated',
    },
    {
      label: 'Active days',
      value: dataset.activeDays.toLocaleString('en-US'),
      sub: `Active across ${RANGE_DAYS[range]}`,
    },
    {
      label: 'Longest streak',
      value: dataset.longestStreak.toLocaleString('en-US'),
      sub: 'Days in a row',
    },
  ];

  const composition = [
    { key: 'input', label: 'Input', value: dataset.tokensIn, color: TOKEN_COLORS.input },
    {
      key: 'output',
      label: 'Output + reasoning',
      value: dataset.tokensOut,
      color: TOKEN_COLORS.output,
    },
    {
      key: 'cacheRead',
      label: 'Cache reads',
      value: dataset.tokensCacheRead,
      color: TOKEN_COLORS.cacheRead,
    },
    {
      key: 'cacheWrite',
      label: 'Cache writes',
      value: dataset.tokensCacheWrite,
      color: TOKEN_COLORS.cacheWrite,
    },
  ];

  const efficiency = [
    { label: 'Cache hit rate', value: formatPercent(cacheHitPct, 1) },
    {
      label: 'Cost / session',
      value: dataset.sessions === 0 ? '—' : formatCost(dataset.cost / dataset.sessions),
    },
    {
      label: 'Cost per 1M tokens',
      value: dataset.tokensTotal === 0 ? '—' : formatCost(dataset.cost / (dataset.tokensTotal / 1e6)),
    },
    {
      label: 'Tokens / session',
      value:
        dataset.sessions === 0 ? '—' : formatCompact(dataset.tokensTotal / dataset.sessions),
    },
    { label: 'Steps / session', value: formatDecimal(dataset.stepsPerSession, 1) },
    { label: 'Reasoning share', value: formatPercent(dataset.reasoningSharePct, 1) },
  ];

  const modelValue = (tokens: number, cost: number, steps: number) => {
    if (modelMetric === 'cost') return formatCost(cost);
    if (modelMetric === 'steps') return formatCompact(steps);
    return formatTokens(tokens);
  };
  const modelWidth = (tokens: number, cost: number, steps: number) => {
    const value = modelMetric === 'tokens' ? tokens : modelMetric === 'cost' ? cost : steps;
    return Math.max(1.5, (value / modelMax) * 100);
  };

  return (
    <>
      <div ref={pageRef} className="page page--narrow stats-page">
      <header className="page-head">
        <div>
          <h1>
            Statistics {!live && <span className="demo-tag">Demo data</span>}
          </h1>
          <p>Usage recorded by OpenCode across local sessions.</p>
        </div>
      </header>

      <div className="stats-toolbar">
        <Segmented
          label="Time range"
          size="sm"
          options={STATS_RANGES.map((item) => ({ id: item.id, label: item.label }))}
          value={range}
          onChange={setRange}
        />
        <div className="stats-toolbar__right">
          <span className="muted">
            {loading ? 'Refreshing…' : `Updated ${updatedAt}`}
          </span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              setUpdatedAt(formatUpdatedAt(new Date()));
              onRefresh?.();
            }}
            disabled={loading}
            aria-label="Refresh stats"
            title={live ? 'Refresh live statistics' : 'Refresh timestamp'}
          >
            <RefreshCw size={14} strokeWidth={1.8} className={loading ? 'is-spinning' : ''} />
          </button>
        </div>
      </div>

      <section className="metric-grid" aria-label="Summary metrics">
        {metrics.map((metric) => (
          <div key={metric.label} className="stat-card">
            <span className="stat-card__label">{metric.label}</span>
            <strong className="stat-card__value">{metric.value}</strong>
            <span className="stat-card__sub">{metric.sub}</span>
          </div>
        ))}
      </section>

      <section className="chart-card">
        <div className="chart-card__head">
          <div>
            <h2>Daily activity</h2>
            <p>{activityCaption}</p>
          </div>
          {!live && (
            <Segmented
              label="Activity metric"
              options={[
                { id: 'steps', label: 'Steps' },
                { id: 'tokens', label: 'Tokens' },
              ]}
              value={activityMetric}
              onChange={setActivityMetric}
            />
          )}
        </div>
        <BarChart
          values={activityValues}
          labels={dataset.activity.map((point) => point.label)}
          axis={dataset.activityAxis}
          tickFormatter={formatCompact}
          label="Daily activity"
        />
      </section>

      <section className="chart-card">
        <div className="chart-card__head">
          <div>
            <h2>History</h2>
            <p>
              {live
                ? 'Cost per day from local session records'
                : 'Cost per day, estimates included'}
            </p>
          </div>
          <Segmented
            label="History grouping"
            options={HISTORY_GROUPS.map((group) => ({ id: group.id, label: group.label }))}
            value={historyGroup}
            onChange={setHistoryGroup}
          />
        </div>
        <div className="history-summary">
          <span>
            Billed <strong>{formatCost(dataset.cost)}</strong>
          </span>
          <span>
            Tokens <strong>{formatTokens(dataset.tokensTotal)}</strong>
          </span>
          <span>
            Prompts <strong>{dataset.prompts.toLocaleString('en-US')}</strong>
          </span>
        </div>
        <BarChart
          values={historyValues}
          labels={dataset.history.map((point) => point.label)}
          axis={dataset.historyAxis}
          tickFormatter={formatCost}
          label="Cost history"
        />
        <ul className="legend-list">
          {dataset.historyLegends[historyGroup].map((item) => (
            <li key={item.label}>
              <span className="legend-dot" style={{ background: item.color }} />
              <span className="legend-list__label">{item.label}</span>
              <span className="legend-list__value">
                {formatTokens(item.tokens)} tokens · {formatCost(item.cost)}
              </span>
            </li>
          ))}
        </ul>
        <p className="chart-note">
          {live
            ? 'OpenCode session aggregates for this range · local project records'
            : 'Kept on this machine, deleted sessions included · demo values'}
        </p>
      </section>

      <section className="chart-card">
        <div className="chart-card__head">
          <div>
            <h2>Token composition</h2>
            <p>How the context window was spent</p>
          </div>
        </div>
        <div className="composition-bar" aria-hidden="true">
          {composition
            .filter((part) => part.value > 0)
            .map((part) => (
              <span
                key={part.key}
                title={`${part.label}: ${formatTokens(part.value)} (${formatPercent(compositionPct(part.value), 1)})`}
                style={{
                  width: `${Math.max(compositionPct(part.value), 0.6)}%`,
                  background: part.color,
                }}
              />
            ))}
        </div>
        <ul className="composition-legend">
          {composition.map((part) => (
            <li key={part.key}>
              <span className="legend-dot" style={{ background: part.color }} />
              <span className="composition-legend__label">{part.label}</span>
              <strong>{formatTokens(part.value)}</strong>
              <span className="muted">{formatPercent(compositionPct(part.value), 1)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Efficiency">
        <h2 className="section-heading">Efficiency</h2>
        <div className="metric-grid metric-grid--small">
          {efficiency.map((item) => (
            <div key={item.label} className="stat-card stat-card--small">
              <span className="stat-card__label">{item.label}</span>
              <strong className="stat-card__value">{item.value}</strong>
            </div>
          ))}
        </div>
      </section>

      <section aria-label="Models">
        <div className="section-head-row">
          <h2 className="section-heading">Models</h2>
          <Segmented
            label="Model metric"
            options={[
              { id: 'tokens', label: 'Tokens' },
              { id: 'cost', label: 'Cost' },
              { id: 'steps', label: 'Steps' },
            ]}
            value={modelMetric}
            onChange={setModelMetric}
          />
        </div>
        <div className="model-list">
          {dataset.models.map((model) => (
            <div
              key={model.id}
              className="model-row"
              title={`${model.name} · ${model.variant} · ${model.provider}: ${modelValue(model.tokens, model.cost, model.steps)}`}
            >
              <div className="model-row__top">
                <span className="model-row__dot" style={{ background: model.color }} />
                <span className="model-row__name">{model.name}</span>
                <span className="model-row__meta">
                  {model.variant} · {model.provider}
                </span>
                <span className="model-row__value">
                  {modelValue(model.tokens, model.cost, model.steps)}
                </span>
              </div>
              <div className="model-row__bar" aria-hidden="true">
                <span
                  style={{
                    width: `${modelWidth(model.tokens, model.cost, model.steps)}%`,
                    background: model.color,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section aria-label="Tool calls">
        <div className="section-head-row">
          <h2 className="section-heading">Tool calls</h2>
          <button
            type="button"
            className="btn btn--subtle btn--sm"
            onClick={() => setShowTools((value) => !value)}
            aria-expanded={showTools}
          >
            {showTools ? 'Hide tool calls' : 'Show tool calls'}
          </button>
        </div>
        {showTools ? (
          <div className="tool-usage-list">
            {dataset.tools.map((tool) => (
              <div
                key={tool.name}
                className="tool-usage-row"
                title={`${tool.name}: ${tool.calls.toLocaleString('en-US')} calls`}
              >
                <span className="tool-usage-row__name">{tool.name}</span>
                <div className="tool-usage-row__bar" aria-hidden="true">
                  <span style={{ width: `${(tool.calls / toolMax) * 100}%` }} />
                </div>
                <span className="tool-usage-row__value">{tool.calls.toLocaleString('en-US')}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="chart-note chart-note--left">
            Counting reads every message in the selected period, so tool calls load on
            request.
          </p>
        )}
      </section>

        <p className="page-footnote">
          <Check size={13} strokeWidth={2} />{' '}
          {live
            ? 'Live statistics from the local OpenCode service'
            : 'Demo stats · OpenCode usage wiring lands with the live read path'}
        </p>
      </div>
      <ScrollOverlay targetRef={pageRef} />
    </>
  );
}
