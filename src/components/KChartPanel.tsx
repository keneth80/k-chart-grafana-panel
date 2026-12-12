import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DashboardCursorSync, GrafanaTheme2, LoadingState, PanelProps, TimeRange } from '@grafana/data';
import type { TimeZone } from '@grafana/schema';
import { PanelDataErrorView } from '@grafana/runtime';
import {
  Alert,
  Button,
  DataLinksContextMenu,
  ErrorBoundaryAlert,
  LoadingPlaceholder,
  usePanelContext,
  useStyles2,
  useTheme2,
} from '@grafana/ui';
import { css } from '@emotion/css';
import { createKChart } from '@keneth80/k-chart/core/create-kchart';
import type {
  KChartAxis,
  KChartController,
  KChartSeries,
  KChartSeriesTooltipContext,
} from '@keneth80/k-chart/core/contracts';
import { createCanvasCandlestickSeries } from '@keneth80/k-chart/series/canvas-candlestick';
import { createCanvasLineSeries } from '@keneth80/k-chart/series/canvas-line';
import { createCanvasPointSeries } from '@keneth80/k-chart/series/canvas-point';
import { createAreaSeries } from '@keneth80/k-chart/series/svg-area';
import { createGroupedColumnSeries } from '@keneth80/k-chart/series/svg-bar';
import { createLineSeries } from '@keneth80/k-chart/series/svg-line';
import { createScatterSeries } from '@keneth80/k-chart/series/svg-scatter';
import { createWebglLineSeries } from '@keneth80/k-chart/series/webgl-line';
import { createWebglPointSeries } from '@keneth80/k-chart/series/webgl-point';
import {
  candlestickFieldError,
  resolveCandlestickMetrics,
  type KChartCandlestickFieldMapping,
} from '../kchart/chartTypes';
import {
  buildKChartDataModel,
  findNearestMetricPoint,
  getMetricPointIndex,
  KCHART_BASELINE_FIELD,
  type KChartDataModel,
  type KChartMetric,
  type KChartPanelPoint,
} from '../kchart/dataFrame';
import {
  dataLinkTargetKey,
  resolveDataLinkMenuTriggerProps,
  resolveDataLinks,
  type KChartDataLinkTarget,
} from '../kchart/dataLinks';
import { resolveDownsampleOptions } from '../kchart/downsample';
import {
  formatConfiguredValue,
  formatXAxisValue,
  resolveAxisBounds,
  resolveThresholdGuideLines,
  sharedYAxisWarning,
} from '../kchart/fieldConfig';
import {
  KCHART_COLUMN_GAP,
  KCHART_COLUMN_GROUP_WIDTH_RATIO,
  fitGuideLinesToChartWidth,
  resolveChartLeftMargin,
  resolveColumnRenderData,
  resolveColumnXAxisBounds,
} from '../kchart/layout';
import {
  assertWebglRenderSurface,
  readableError,
  rendererForChartType,
  renderWithRendererFallback,
  supportsWebglFallback,
  type KChartRenderPhase,
} from '../kchart/renderRecovery';
import { connectSharedCursor, isSharedCursorMode } from '../kchart/sharedCursor';
import { timeRangeFromDomain } from '../kchart/timeRange';
import { legendStatisticOptions, type KChartPanelOptions } from '../types';
import { LegendSummary } from './LegendSummary';

interface Props extends PanelProps<KChartPanelOptions> {}

const useAvailablePanelContext = typeof usePanelContext === 'function' ? usePanelContext : () => undefined;

const getStyles = (theme: GrafanaTheme2) => ({
  wrapper: css`
    position: relative;
    overflow: hidden;
    color: ${theme.colors.text.primary};
    font-family: ${theme.typography.fontFamily};

    .kchart-svg {
      display: block;
      overflow: visible;
    }

    .kchart-axis text,
    .kchart-axis-title,
    .kchart-legend text {
      fill: ${theme.colors.text.secondary};
      font-family: ${theme.typography.fontFamily};
      font-size: 12px;
    }

    .kchart-axis path,
    .kchart-axis line {
      stroke: ${theme.colors.border.medium};
    }

    .kchart-grid line {
      stroke: ${theme.colors.border.weak};
      stroke-opacity: 0.55;
    }

    .kchart-tooltip {
      position: absolute;
      z-index: 10;
      pointer-events: none;
      padding: 8px 10px;
      color: ${theme.colors.text.primary};
      background: ${theme.colors.background.primary};
      border: 1px solid ${theme.colors.border.medium};
      border-radius: 4px;
      box-shadow: ${theme.shadows.z2};
      font-size: 12px;
    }
  `,
  empty: css`
    display: grid;
    width: 100%;
    height: 100%;
    place-items: center;
    color: ${theme.colors.text.secondary};
  `,
  state: css`
    position: absolute;
    z-index: 11;
    inset: 0;
    display: grid;
    width: 100%;
    height: 100%;
    padding: ${theme.spacing(2)};
    place-items: center;
    background: ${theme.colors.background.canvas};

    > * {
      width: min(520px, 100%);
    }
  `,
  chart: css`
    position: absolute;
    inset: 0;
  `,
  sharedCrosshair: css`
    position: absolute;
    z-index: 5;
    width: 1px;
    background: ${theme.colors.text.secondary};
    pointer-events: none;
  `,
  warning: css`
    position: absolute;
    z-index: 8;
    top: 6px;
    right: 8px;
    max-width: min(420px, calc(100% - 16px));
    padding: 4px 8px;
    color: ${theme.colors.warning.text};
    background: ${theme.colors.warning.transparent};
    border: 1px solid ${theme.colors.warning.border};
    border-radius: 4px;
    font-size: 11px;
    pointer-events: none;
  `,
  fallback: css`
    position: absolute;
    z-index: 8;
    top: 6px;
    left: 8px;
    max-width: min(420px, calc(100% - 16px));
    padding: 4px 8px;
    color: ${theme.colors.warning.text};
    background: ${theme.colors.warning.transparent};
    border: 1px solid ${theme.colors.warning.border};
    border-radius: 4px;
    font-size: 11px;
  `,
  loading: css`
    position: absolute;
    z-index: 8;
    top: 8px;
    left: 8px;
    padding: 4px 8px;
    color: ${theme.colors.text.secondary};
    background: ${theme.colors.background.primary};
    border: 1px solid ${theme.colors.border.weak};
    border-radius: 4px;
    font-size: 11px;

    > div {
      margin: 0;
    }
  `,
  runtimeError: css`
    position: absolute;
    z-index: 12;
    inset: 0;
    display: grid;
    padding: ${theme.spacing(2)};
    place-items: center;
    background: ${theme.colors.background.canvas};

    > * {
      width: min(560px, 100%);
    }
  `,
  dataLink: css`
    display: inline-flex;
    align-items: center;
    min-height: 28px;
    padding: 4px 9px;
    color: ${theme.colors.text.primary};
    background: ${theme.colors.background.primary};
    border: 1px solid ${theme.colors.border.medium};
    border-radius: 4px;
    box-shadow: ${theme.shadows.z2};
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
  `,
  dataLinkPosition: css`
    position: absolute;
    z-index: 9;
    right: 8px;
    bottom: 8px;
  `,
});

const palette = ['blue', 'green', 'orange', 'red', 'purple', 'yellow', 'light-blue', 'semi-dark-green'];

const seriesColor = (metric: KChartMetric, index: number, theme: GrafanaTheme2): string => {
  if (metric.colorMode === 'fixed' && metric.color) {
    return theme.visualization.getColorByName(metric.color);
  }

  // The data model caches by-value statistics. Palette modes use a stable value
  // without scanning series data during style resolution.
  const colorValue = metric.colorValue ?? 0;
  let displayColor: string | undefined;
  try {
    displayColor = metric.display?.(colorValue)?.color;
  } catch {
    // A third-party display processor must not prevent the panel from rendering.
  }
  return theme.visualization.getColorByName(displayColor ?? metric.color ?? palette[index % palette.length]);
};

const comparableX = (value: Date | number): number => (value instanceof Date ? value.getTime() : value);

const indexedTooltip = (metric: KChartMetric, context: KChartSeriesTooltipContext<KChartPanelPoint>) => {
  const xScale = context.scales.find((scale) => scale.field === '__x')?.scale;
  const yScale = (
    context.scales.find((scale) => scale.field === metric.key) ??
    context.scales.find((scale) => scale.placement === 'left' || scale.placement === 'right')
  )?.scale;
  if (!xScale || !yScale || typeof xScale.invert !== 'function' || context.data.length === 0) {
    return undefined;
  }

  const pointIndex = getMetricPointIndex(context.data, metric.key) ?? metric.pointIndex;
  if (!pointIndex || pointIndex.finitePoints.length === 0) {
    return undefined;
  }

  const inverted = xScale.invert(context.mouseX) as Date | number;
  const target = comparableX(inverted);
  const nearest = findNearestMetricPoint(
    pointIndex,
    metric.key,
    target,
    context.mouseX,
    context.mouseY,
    xScale,
    yScale
  );

  return nearest
    ? {
        ...nearest,
        color: context.color,
      }
    : undefined;
};

const resolveSeriesStyleKey = (model: KChartDataModel, options: KChartPanelOptions, theme: GrafanaTheme2): string => {
  if ((options.chartType ?? 'line') === 'candlestick') {
    return 'candlestick';
  }
  return JSON.stringify(model.metrics.map((metric, index) => seriesColor(metric, index, theme)));
};

type TooltipTargetHandler = (metric: KChartMetric | undefined, data: KChartPanelPoint) => void;
type TooltipContext = { model: KChartDataModel; options: KChartPanelOptions; timeZone: TimeZone };
const metricIdentity = ({ key, fieldName, displayName, sourceIdentity }: KChartMetric) =>
  [key, fieldName, displayName, sourceIdentity] as const;
const metricSeriesSelector = (index: number) => `kchart-grafana-series-${index}`;

const createMetricSeries = (
  metric: KChartMetric,
  index: number,
  options: KChartPanelOptions,
  theme: GrafanaTheme2
): KChartSeries<KChartPanelPoint> => {
  const chartType = options.chartType ?? 'line';
  const common = {
    selector: metricSeriesSelector(index),
    displayName: metric.displayName,
    xField: '__x' as const,
    yField: metric.key,
    color: seriesColor(metric, index, theme),
    downsample: resolveDownsampleOptions(
      options.downsample,
      options.downsampleStrategy,
      options.downsamplePointsPerPixel,
      chartType
    ),
  };

  let series: KChartSeries<KChartPanelPoint>;
  if (chartType === 'area') {
    series = createAreaSeries<KChartPanelPoint>({
      ...common,
      curve: options.curve,
      fillOpacity: 0.16,
      strokeWidth: options.lineWidth,
    });
  } else if (chartType === 'scatter' && options.renderer === 'canvas') {
    series = createCanvasPointSeries<KChartPanelPoint>({
      ...common,
      radius: 3.5,
    });
  } else if (chartType === 'scatter' && options.renderer === 'webgl') {
    series = createWebglPointSeries<KChartPanelPoint>({
      ...common,
      pointSize: 7,
    });
  } else if (chartType === 'scatter') {
    series = createScatterSeries<KChartPanelPoint>({
      ...common,
      radius: 3.5,
      stroke: theme.colors.background.primary,
      strokeWidth: 1,
    });
  } else if (options.renderer === 'canvas') {
    series = createCanvasLineSeries<KChartPanelPoint>({
      ...common,
      lineWidth: options.lineWidth,
    });
  } else if (options.renderer === 'webgl') {
    series = createWebglLineSeries<KChartPanelPoint>({
      ...common,
      lineWidth: options.lineWidth,
    });
  } else {
    series = createLineSeries<KChartPanelPoint>({
      ...common,
      curve: options.curve,
      strokeWidth: options.lineWidth,
    });
  }

  return series;
};

const createChartSeries = (
  model: KChartDataModel,
  options: KChartPanelOptions,
  theme: GrafanaTheme2,
  getTooltipContext: () => TooltipContext,
  onTooltipTarget: TooltipTargetHandler
): Array<KChartSeries<KChartPanelPoint>> => {
  const chartType = options.chartType ?? 'line';

  if (chartType === 'column') {
    const segments = model.metrics.map((metric, index) => ({
      field: metric.key,
      // KChart reports segment identity only in the tooltip HTML. Put the
      // token first so a display name cannot imitate another segment's prefix.
      label: `kchart-metric-${index}:${metric.displayName}`,
      color: seriesColor(metric, index, theme),
    }));
    const tooltipPrefixes = segments.map(({ label }) => [
      `<strong>${label}</strong>`,
      `<strong>${escapeHtml(label)}</strong>`,
    ]);
    const grouped = createGroupedColumnSeries<KChartPanelPoint>({
      selector: 'kchart-grafana-columns',
      displayName: 'Values',
      xField: '__x',
      segments,
      groupWidthRatio: KCHART_COLUMN_GROUP_WIDTH_RATIO,
      gap: KCHART_COLUMN_GAP,
      radius: 2,
    });
    const groupedTooltip = grouped.tooltip;
    return [
      {
        ...grouped,
        tooltip: (context) => {
          const hit = groupedTooltip?.(context);
          if (!hit) {
            return hit;
          }
          const metricIndex = tooltipPrefixes.findIndex((prefixes) =>
            prefixes.some((prefix) => hit.html?.startsWith(prefix))
          );
          const { model, options, timeZone } = getTooltipContext();
          const metric = model.metrics[metricIndex];
          if (!metric) {
            onTooltipTarget(undefined, hit.data);
            return undefined;
          }
          onTooltipTarget(metric, hit.data);
          return {
            ...hit,
            html: `<strong style="color:${escapeHtml(hit.color)}">${escapeHtml(metric.displayName)}</strong><br/>x: ${escapeHtml(
              formatXAxisValue(hit.data.__x, options.xAxisFormat ?? 'auto', model.xField, timeZone, model.xType)
            )}<br/>y: ${escapeHtml(formatConfiguredValue(metric, hit.data[metric.key]))}`,
          };
        },
      },
    ];
  }

  if (chartType === 'candlestick') {
    const metrics = resolveCandlestickMetrics(model.metrics, {
      openField: options.openField,
      highField: options.highField,
      lowField: options.lowField,
      closeField: options.closeField,
    });
    if (!metrics) {
      return [];
    }
    const {
      open: { key: openKey },
      high: { key: highKey },
      low: { key: lowKey },
      close: { key: closeKey },
    } = metrics;

    const candlestick = createCanvasCandlestickSeries<KChartPanelPoint>({
      selector: 'kchart-grafana-candlestick',
      displayName: 'OHLC',
      xField: '__x',
      openField: openKey,
      highField: highKey,
      lowField: lowKey,
      closeField: closeKey,
      colorMode: 'open-close',
      upColor: theme.visualization.getColorByName('green'),
      downColor: theme.visualization.getColorByName('red'),
      neutralColor: theme.colors.text.secondary,
      wickColor: theme.colors.text.secondary,
      borderColor: theme.colors.border.strong,
      minCandleWidth: 3,
      maxCandleWidth: 22,
    });
    const candlestickTooltip = candlestick.tooltip;
    return [
      {
        ...candlestick,
        tooltip: (context) => {
          const hit = candlestickTooltip?.(context);
          if (!hit) {
            return hit;
          }
          const { model, options, timeZone } = getTooltipContext();
          const currentMetric = (key: string) => model.metrics.find((metric) => metric.key === key);
          const close = currentMetric(closeKey);
          if (close) {
            onTooltipTarget(close, hit.data);
          }
          return {
            ...hit,
            html: [
              `<strong style="color:${escapeHtml(hit.color)}">OHLC</strong>`,
              `x: ${escapeHtml(
                formatXAxisValue(hit.data.__x, options.xAxisFormat ?? 'auto', model.xField, timeZone, model.xType)
              )}`,
              `open: ${escapeHtml(formatConfiguredValue(currentMetric(openKey), hit.data[openKey]))}`,
              `high: ${escapeHtml(formatConfiguredValue(currentMetric(highKey), hit.data[highKey]))}`,
              `low: ${escapeHtml(formatConfiguredValue(currentMetric(lowKey), hit.data[lowKey]))}`,
              `close: ${escapeHtml(formatConfiguredValue(close, hit.data[closeKey]))}`,
            ].join('<br/>'),
          };
        },
      },
    ];
  }

  return model.metrics.map((metric, index) => {
    const { key } = metric;
    return {
      ...createMetricSeries(metric, index, options, theme),
      tooltip: (context) => {
        const currentMetric = getTooltipContext().model.metrics[index];
        return currentMetric?.key === key ? indexedTooltip(currentMetric, context) : undefined;
      },
    };
  });
};

const escapeHtml = (value: unknown): string =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

const createAxes = (
  model: KChartDataModel,
  domainMetrics: KChartMetric[],
  chartType: KChartPanelOptions['chartType'],
  width: number,
  height: number,
  timeRange: TimeRange,
  timeZone: TimeZone,
  options: KChartPanelOptions,
  leftMargin: number
): Array<KChartAxis<KChartPanelPoint>> => {
  const bounds = resolveAxisBounds(domainMetrics);
  const xAxisFormat = options.xAxisFormat ?? 'auto';
  const xTickFormat = (value: unknown) => formatXAxisValue(value, xAxisFormat, model.xField, timeZone, model.xType);
  const columnBounds =
    chartType === 'column'
      ? resolveColumnXAxisBounds(model, timeRange.from.valueOf(), timeRange.to.valueOf(), {
          plotWidth: Math.max(1, width - leftMargin - 24),
          segmentCount: domainMetrics.length,
        })
      : undefined;

  return [
    {
      field: '__x',
      type: model.xType === 'time' ? 'time' : 'number',
      placement: 'bottom',
      min: columnBounds?.min ?? (model.xType === 'time' ? new Date(timeRange.from.valueOf()) : undefined),
      max: columnBounds?.max ?? (model.xType === 'time' ? new Date(timeRange.to.valueOf()) : undefined),
      tickCount: Math.max(2, Math.floor(width / 110)),
      tickFormat: xTickFormat,
      title: options.xAxisTitle?.trim() || undefined,
    },
    {
      field: domainMetrics[0].key,
      domainFields:
        chartType === 'column'
          ? [...domainMetrics.map((metric) => metric.key), KCHART_BASELINE_FIELD]
          : domainMetrics.map((metric) => metric.key),
      type: 'number',
      placement: 'left',
      tickCount: Math.max(2, Math.floor(height / 70)),
      min: bounds.min,
      max: bounds.max,
      tickFormat: (value: unknown) => formatConfiguredValue(domainMetrics[0], value),
      title: options.yAxisTitle?.trim() || undefined,
    },
  ];
};

const candlestickMapping = (options: KChartPanelOptions): KChartCandlestickFieldMapping => ({
  openField: options.openField,
  highField: options.highField,
  lowField: options.lowField,
  closeField: options.closeField,
});

interface RuntimeIssue {
  phase: KChartRenderPhase;
  message: string;
}

const runtimeIssueMessage = (phase: KChartRenderPhase): string => {
  if (phase === 'update') {
    return 'KChart could not apply the latest data. Retry the render or choose another renderer.';
  }
  if (phase === 'resize') {
    return 'KChart could not resize this panel. Retry after the panel size is stable.';
  }
  return 'KChart could not render this panel. Retry or choose another renderer.';
};

const logRuntimeError = (phase: KChartRenderPhase | 'react', renderer: string, error: unknown): void => {
  console.error('[KChart Panel] rendering failure', {
    phase,
    renderer,
    message: readableError(error),
    error,
  });
};

const KChartPanelContent: React.FC<Props> = ({
  options,
  data,
  width,
  height,
  fieldConfig,
  id,
  timeRange,
  timeZone,
  onChangeTimeRange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<KChartController<KChartPanelPoint> | null>(null);
  const sharedCrosshairRef = useRef<HTMLDivElement>(null);
  const sharedCursorRef = useRef<ReturnType<typeof connectSharedCursor>>();
  const renderedDataRef = useRef<KChartPanelPoint[] | null>(null);
  const renderedAxesKeyRef = useRef<string>();
  const renderedGuideLinesKeyRef = useRef<string>();
  const renderedSeriesIdentitiesRef = useRef(new Map<string, string>());
  const hiddenSeriesRef = useRef(new Set<string>());
  const renderedSeriesStyleKeyRef = useRef<string>();
  const activeRendererRef = useRef(options.renderer);
  const recoveringRef = useRef(false);
  const rendererOverrideRef = useRef<KChartPanelOptions['renderer']>();
  const rendererSelectionKeyRef = useRef(`${options.chartType ?? 'line'}:${options.renderer}`);
  const activeDataLinkKeyRef = useRef<string>();
  const [dataLinkTarget, setDataLinkTarget] = useState<KChartDataLinkTarget>();
  const [activeRenderer, setActiveRenderer] = useState(options.renderer);
  const [fallbackNotice, setFallbackNotice] = useState<string>();
  const [runtimeIssue, setRuntimeIssue] = useState<RuntimeIssue>();
  const [retryGeneration, setRetryGeneration] = useState(0);
  const [summaryHidden, setSummaryHidden] = useState<ReadonlySet<string>>(() => new Set());
  const theme = useTheme2();
  const styles = useStyles2(getStyles);
  const panelContext = useAvailablePanelContext();
  const readCursorSync = panelContext?.sync;
  const cursorSyncMode = readCursorSync?.();
  const chartType = options.chartType ?? 'line';
  const rendererSelectionKey = `${chartType}:${options.renderer}`;
  const legendColumns = useMemo(
    () =>
      legendStatisticOptions
        .map(({ value }) => value)
        .filter((value) => Array.isArray(options.legendStats) && options.legendStats.includes(value)),
    [options.legendStats]
  );
  const collectLegendStats = chartType === 'line' && options.showLegend && legendColumns.length > 0;
  const statsFrom = collectLegendStats ? (data.timeRange ?? timeRange).from.valueOf() : undefined;
  const statsTo = collectLegendStats ? (data.timeRange ?? timeRange).to.valueOf() : undefined;
  const model = useMemo(() => {
    // Grafana may update field overrides without replacing data.series.
    void fieldConfig;
    return buildKChartDataModel(
      data.series,
      options.nullMode,
      {
        xField: options.xField,
        yField: chartType === 'candlestick' ? undefined : options.yField,
        seriesField: chartType === 'candlestick' ? undefined : options.seriesField,
        preserveDuplicateX: chartType === 'scatter',
      },
      statsFrom !== undefined && statsTo !== undefined ? { from: statsFrom, to: statsTo } : undefined
    );
  }, [
    chartType,
    data.series,
    fieldConfig,
    options.nullMode,
    options.seriesField,
    options.xField,
    options.yField,
    statsFrom,
    statsTo,
  ]);
  const sharedCursorBus =
    model.xType === 'time' && isSharedCursorMode(cursorSyncMode) ? panelContext?.eventBus : undefined;
  const renderModel = useMemo(() => {
    if (chartType !== 'column') {
      return model;
    }
    const renderData = resolveColumnRenderData(
      model.data,
      model.xType,
      timeRange.from.valueOf(),
      timeRange.to.valueOf()
    );
    return renderData === model.data ? model : { ...model, data: renderData };
  }, [chartType, model, timeRange]);
  const candlestickMetrics = useMemo(
    () =>
      chartType === 'candlestick'
        ? resolveCandlestickMetrics(model.metrics, {
            openField: options.openField,
            highField: options.highField,
            lowField: options.lowField,
            closeField: options.closeField,
          })
        : undefined,
    [chartType, model.metrics, options.closeField, options.highField, options.lowField, options.openField]
  );
  const chartError =
    model.error ?? (chartType === 'candlestick' && !candlestickMetrics ? candlestickFieldError : undefined);
  const showSummary =
    collectLegendStats &&
    model.xType === 'time' &&
    (model.hasFiniteData || Boolean(model.legendStats?.size)) &&
    !chartError &&
    data.state !== LoadingState.Error;
  const summaryHeight = showSummary ? Math.min(144, Math.floor(height * 0.4), 1 + 28 * (model.metrics.length + 1)) : 0;
  const chartHeight = height - summaryHeight;
  const showChartLegend = options.showLegend && !showSummary;
  const summaryRows = useMemo(
    () =>
      showSummary
        ? model.metrics.map((metric, index) => ({
            selector: metricSeriesSelector(index),
            metric,
            color: seriesColor(metric, index, theme),
            statistics: model.legendStats?.get(metric.key),
          }))
        : [],
    [model, showSummary, theme]
  );
  const axisWarning = sharedYAxisWarning(model.metrics);
  const handleTooltipTarget = useCallback<TooltipTargetHandler>((metric, point) => {
    if (!metric?.getLinks) {
      activeDataLinkKeyRef.current = undefined;
      setDataLinkTarget(undefined);
      return;
    }
    const target = { metricKey: metric.key, data: point };
    const targetKey = dataLinkTargetKey(target);
    if (activeDataLinkKeyRef.current !== targetKey) {
      activeDataLinkKeyRef.current = targetKey;
      setDataLinkTarget(target);
    }
  }, []);
  const activeDataLinks = useMemo(
    () => resolveDataLinks(model.metrics, dataLinkTarget),
    [dataLinkTarget, model.metrics]
  );
  const metricIdentities = model.metrics.map(metricIdentity);
  const ohlcIdentities = candlestickMetrics ? Object.values(candlestickMetrics).map(metricIdentity) : undefined;
  const domainMetrics = useMemo(
    () =>
      candlestickMetrics
        ? [candlestickMetrics.open, candlestickMetrics.high, candlestickMetrics.low, candlestickMetrics.close]
        : renderModel.metrics,
    [candlestickMetrics, renderModel.metrics]
  );
  const showThresholds = options.showThresholds !== false;
  const thresholdGuides = useMemo(
    () => (showThresholds ? resolveThresholdGuideLines(renderModel, domainMetrics, theme) : []),
    [domainMetrics, renderModel, showThresholds, theme]
  );
  const thresholdGuideLines = useMemo(
    () => fitGuideLinesToChartWidth(thresholdGuides, width),
    [thresholdGuides, width]
  );
  const guideLines = useMemo(
    () => ({ visible: showThresholds, y: thresholdGuideLines }),
    [showThresholds, thresholdGuideLines]
  );
  const guideLinesKey = useMemo(() => JSON.stringify(guideLines), [guideLines]);
  // Remember space for longer labels across refreshes, not across layout edits.
  // Key on threshold definitions rather than values calculated from each response.
  const leftMarginKey = JSON.stringify([
    width,
    options.yAxisTitle,
    showThresholds,
    chartType,
    metricIdentities,
    ohlcIdentities,
    showThresholds
      ? domainMetrics.map(
          ({ thresholds }) =>
            thresholds && [thresholds.mode, thresholds.steps.map(({ color, value }) => [color, value])]
        )
      : [],
  ]);
  const [leftMarginHistory, setLeftMarginHistory] = useState(() => ({
    key: leftMarginKey,
    left: resolveChartLeftMargin(options.yAxisTitle, thresholdGuideLines, width),
  }));
  const left = resolveChartLeftMargin(
    options.yAxisTitle,
    thresholdGuideLines,
    width,
    leftMarginHistory.key === leftMarginKey ? leftMarginHistory.left : undefined
  );
  if (leftMarginHistory.key !== leftMarginKey || left > leftMarginHistory.left) {
    setLeftMarginHistory({ key: leftMarginKey, left });
  }
  const { margin, axes } = useMemo(() => {
    return {
      margin: {
        top: showChartLegend ? 54 : 20,
        right: 24,
        bottom: options.xAxisTitle?.trim() ? 64 : 48,
        left,
      },
      axes:
        !chartError && renderModel.hasFiniteData && domainMetrics.length
          ? createAxes(renderModel, domainMetrics, chartType, width, chartHeight, timeRange, timeZone, options, left)
          : [],
    };
  }, [
    chartError,
    chartHeight,
    chartType,
    domainMetrics,
    left,
    options,
    renderModel,
    showChartLegend,
    timeRange,
    timeZone,
    width,
  ]);
  // Axis geometry and formatting options can change independently of the data.
  // The callbacks read the latest display processors without relying on their identity.
  const axesKey = JSON.stringify([
    axes,
    options.xAxisFormat ?? 'auto',
    timeZone,
    model.xField?.unit,
    model.xField?.decimals,
    domainMetrics[0]?.unit,
    domainMetrics[0]?.decimals,
  ]);
  const renderContext = {
    model: renderModel,
    options,
    theme,
    width,
    height: chartHeight,
    showChartLegend,
    showSummary,
    timeZone,
    onChangeTimeRange,
    margin,
    guideLines,
    guideLinesKey,
    axes,
    axesKey,
    metricIdentities,
    ohlcIdentities,
  };
  const renderContextRef = useRef(renderContext);
  const failedContextRef = useRef<typeof renderContext>();
  const readRenderContext = useCallback(() => renderContextRef.current, []);
  const readAxes = useCallback(() => {
    const axes = renderContextRef.current.axes;
    return axes.map((axis, index) => ({
      ...axis,
      tickFormat: (value: unknown) => renderContextRef.current.axes[index]?.tickFormat?.(value) ?? String(value),
    }));
  }, []);
  const renderedSizeRef = useRef({ width, height: chartHeight });
  const seriesStyleKey = useMemo(
    () => resolveSeriesStyleKey(renderModel, options, theme),
    [options, renderModel, theme]
  );

  useLayoutEffect(() => {
    renderContextRef.current = renderContext;
  });

  useLayoutEffect(() => {
    if (rendererSelectionKeyRef.current !== rendererSelectionKey) {
      rendererSelectionKeyRef.current = rendererSelectionKey;
      rendererOverrideRef.current = undefined;
    }
  }, [rendererSelectionKey]);

  const structureKey = JSON.stringify({
    chartType,
    // Chart types can force a renderer. Fallback/Retry changes are tracked by retryGeneration.
    renderer: rendererForChartType(chartType, options.renderer),
    curve: options.curve,
    lineWidth: options.lineWidth,
    downsample: options.downsample,
    downsampleStrategy: options.downsampleStrategy,
    downsamplePointsPerPixel: options.downsamplePointsPerPixel,
    showLegend: showChartLegend,
    showSummary,
    showGrid: options.showGrid,
    showTooltip: options.showTooltip,
    enableTimeRangeZoom: options.enableTimeRangeZoom,
    animation: options.animation,
    ohlc: chartType === 'candlestick' ? candlestickMapping(options) : undefined,
    ohlcIdentities,
    xType: model.xType,
    hasFiniteData: model.hasFiniteData,
    metrics: metricIdentities,
    theme: theme.isDark,
    retryGeneration,
    // Margins are fixed for a controller. Key on their resolved values so
    // guide and size changes only recreate the chart when its margins change.
    margin,
  });
  const destroyCurrentController = useCallback(() => {
    sharedCursorRef.current?.dispose();
    sharedCursorRef.current = undefined;
    const controller = controllerRef.current;
    controllerRef.current = null;
    if (controller) {
      try {
        try {
          const identities = renderedSeriesIdentitiesRef.current;
          hiddenSeriesRef.current = new Set(
            Array.from(controller.getState().hiddenSeries, (selector) => identities.get(selector)).filter(
              (identity): identity is string => identity !== undefined
            )
          );
        } finally {
          controller.destroy();
        }
      } catch (error) {
        logRuntimeError('render', activeRendererRef.current, error);
      }
    }
    containerRef.current?.replaceChildren();
  }, []);

  const recoverFromLifecycleFailure = useCallback(
    (phase: KChartRenderPhase, error: unknown) => {
      if (recoveringRef.current) {
        return;
      }
      recoveringRef.current = true;
      failedContextRef.current = renderContextRef.current;
      const failedRenderer = activeRendererRef.current;
      destroyCurrentController();
      logRuntimeError(phase, failedRenderer, error);

      if (supportsWebglFallback(chartType, failedRenderer)) {
        rendererOverrideRef.current = 'canvas';
        activeRendererRef.current = 'canvas';
        setActiveRenderer('canvas');
        setRuntimeIssue(undefined);
        setFallbackNotice(`WebGL failed during ${phase}. KChart switched to Canvas.`);
        setRetryGeneration((generation) => generation + 1);
        return;
      }

      setRuntimeIssue({ phase, message: runtimeIssueMessage(phase) });
    },
    [chartType, destroyCurrentController]
  );

  const retryRender = useCallback(() => {
    recoveringRef.current = false;
    failedContextRef.current = undefined;
    rendererOverrideRef.current = undefined;
    setRuntimeIssue(undefined);
    setFallbackNotice(undefined);
    setRetryGeneration((generation) => generation + 1);
  }, []);

  const toggleSummarySeries = useCallback(
    (selector: string) => {
      const controller = controllerRef.current;
      if (!controller) {
        return;
      }
      try {
        const hidden = new Set(controller.getState().hiddenSeries);
        if (hidden.has(selector)) {
          hidden.delete(selector);
        } else {
          hidden.add(selector);
        }
        controller.setHiddenSeries([...hidden]);
        setSummaryHidden(hidden);
        sharedCursorRef.current?.refresh();
      } catch (error) {
        recoverFromLifecycleFailure('update', error);
      }
    },
    [recoverFromLifecycleFailure]
  );

  useLayoutEffect(() => {
    let effectActive = true;
    const publishState = (update: () => void) => {
      queueMicrotask(() => {
        if (effectActive) {
          update();
        }
      });
    };
    const container = containerRef.current;
    const context = renderContextRef.current;
    if (!container || context.model.metrics.length === 0 || !context.model.hasFiniteData || chartError) {
      return undefined;
    }

    const contextChartType = context.options.chartType ?? 'line';
    const requestedRenderer = rendererOverrideRef.current ?? context.options.renderer;
    container.replaceChildren();

    let renderAttempt;
    try {
      renderAttempt = renderWithRendererFallback(
        contextChartType,
        requestedRenderer,
        (renderer) => {
          const renderOptions = { ...context.options, renderer };
          const series = createChartSeries(
            context.model,
            renderOptions,
            context.theme,
            readRenderContext,
            handleTooltipTarget
          );
          // Line, Area and Scatter share individual legend entries. Column and
          // Candlestick each hide an entire group with a different meaning.
          const legendKind =
            contextChartType === 'column' || contextChartType === 'candlestick' ? contextChartType : 'individual';
          const seriesIdentities = new Map(
            series.map(({ selector }, index) => {
              const metrics =
                context.ohlcIdentities ??
                (contextChartType === 'column' ? context.metricIdentities : context.metricIdentities[index]);
              return [selector, JSON.stringify([legendKind, metrics])];
            })
          );
          const hiddenSeries = [...seriesIdentities]
            .filter(([, identity]) => hiddenSeriesRef.current.has(identity))
            .map(([selector]) => selector);
          const chart = createKChart<KChartPanelPoint>({
            selector: container,
            data: context.model.data,
            width: context.width,
            height: context.height,
            margin: context.margin,
            axes: readAxes(),
            series,
            theme: {
              text: context.theme.colors.text.primary,
              muted: context.theme.colors.text.secondary,
              grid: context.theme.colors.border.medium,
            },
            grid: {
              visible: renderOptions.showGrid,
              x: false,
              y: renderOptions.showGrid,
              color: context.theme.colors.border.weak,
            },
            legend: {
              visible: context.showChartLegend,
              placement: 'top',
              selectable: true,
              hiddenSeries,
            },
            tooltip: {
              visible: renderOptions.showTooltip,
              formatter: ({ data, series: tooltipSeries, x, y, color, source }) => {
                const { model, options, timeZone } = readRenderContext();
                const selectorMatch = /^kchart-grafana-series-(\d+)$/.exec(tooltipSeries.selector);
                const isColumn = options.chartType === 'column';
                const metric = selectorMatch
                  ? model.metrics[Number(selectorMatch[1])]
                  : isColumn || source === 'external'
                    ? model.metrics.find((item) => item.key === tooltipSeries.yField)
                    : (model.metrics.find((item) => item.displayName === tooltipSeries.displayName) ??
                      model.metrics[0]);
                if (metric && source !== 'external') {
                  handleTooltipTarget(metric, data);
                }
                const label = (isColumn ? metric?.displayName : tooltipSeries.displayName) ?? tooltipSeries.selector;
                return `<strong style="color:${escapeHtml(color)}">${escapeHtml(label)}</strong><br/>x: ${escapeHtml(
                  formatXAxisValue(x, options.xAxisFormat ?? 'auto', model.xField, timeZone, model.xType)
                )}<br/>y: ${escapeHtml(formatConfiguredValue(metric, y))}`;
              },
            },
            guideLines: context.guideLines,
            zoom:
              renderOptions.enableTimeRangeZoom && context.model.xType === 'time'
                ? {
                    enabled: true,
                    mode: 'select',
                    direction: 'x',
                    onZoom: ({ xDomain }) => {
                      const selectedRange = timeRangeFromDomain(xDomain);
                      if (selectedRange) {
                        readRenderContext().onChangeTimeRange(selectedRange);
                      }
                    },
                  }
                : undefined,
            animation: renderOptions.animation,
            className: context.theme.isDark ? 'kchart-theme-dark' : 'kchart-theme-light',
          });
          try {
            const controller = chart.render();
            // KChart intentionally leaves no canvas when all series start hidden.
            if (renderer === 'webgl' && hiddenSeries.length < series.length) {
              assertWebglRenderSurface(container);
            }
            return { controller, seriesIdentities };
          } catch (error) {
            try {
              chart.destroy();
            } catch (destroyError) {
              logRuntimeError('render', renderer, destroyError);
            }
            throw error;
          }
        },
        () => container.replaceChildren()
      );
    } catch (error) {
      container.replaceChildren();
      failedContextRef.current = context;
      logRuntimeError('render', requestedRenderer, error);
      publishState(() => {
        setRuntimeIssue({ phase: 'render', message: runtimeIssueMessage('render') });
        setActiveRenderer(requestedRenderer);
      });
      return () => {
        effectActive = false;
      };
    }

    const { controller, seriesIdentities } = renderAttempt.value;
    const rendererWasOverridden = requestedRenderer !== context.options.renderer;
    activeRendererRef.current = renderAttempt.activeRenderer;
    recoveringRef.current = false;
    failedContextRef.current = undefined;
    rendererOverrideRef.current =
      renderAttempt.didFallback || rendererWasOverridden ? renderAttempt.activeRenderer : undefined;
    publishState(() => {
      setActiveRenderer(renderAttempt.activeRenderer);
      setRuntimeIssue(undefined);
      if (context.showSummary) {
        setSummaryHidden(new Set(controller.getState().hiddenSeries));
      }
      if (renderAttempt.didFallback) {
        setFallbackNotice(
          renderAttempt.primaryError
            ? 'WebGL render failed. KChart switched to Canvas.'
            : 'WebGL is unavailable. KChart switched to Canvas.'
        );
      } else if (!rendererWasOverridden) {
        setFallbackNotice(undefined);
      }
    });
    if (renderAttempt.primaryError) {
      logRuntimeError('render', renderAttempt.requestedRenderer, renderAttempt.primaryError);
    }

    controllerRef.current = controller;
    renderedSeriesIdentitiesRef.current = seriesIdentities;
    renderedDataRef.current = context.model.data;
    renderedAxesKeyRef.current = context.axesKey;
    renderedGuideLinesKeyRef.current = context.guideLinesKey;
    renderedSeriesStyleKeyRef.current = resolveSeriesStyleKey(context.model, context.options, context.theme);
    renderedSizeRef.current = { width: context.width, height: context.height };
    const handleWebglContextLost = (event: Event) => {
      if (
        !(event.target instanceof HTMLCanvasElement) ||
        !event.target.matches('canvas[class*="kchart-webgl-canvas"]')
      ) {
        return;
      }
      event.preventDefault();
      recoverFromLifecycleFailure('render', new Error('WebGL context was lost.'));
    };
    // A legend toggle can replace a series canvas. Capture loss events on the
    // container so the listener covers both the original and replacement nodes.
    if (renderAttempt.activeRenderer === 'webgl') {
      container.addEventListener('webglcontextlost', handleWebglContextLost, true);
    }

    return () => {
      effectActive = false;
      container.removeEventListener('webglcontextlost', handleWebglContextLost, true);
      if (controllerRef.current === controller) {
        destroyCurrentController();
      }
    };
  }, [
    chartError,
    destroyCurrentController,
    handleTooltipTarget,
    readAxes,
    readRenderContext,
    recoverFromLifecycleFailure,
    structureKey,
  ]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const controller = controllerRef.current;
    const line = sharedCrosshairRef.current;
    if (!sharedCursorBus || !container || !controller || !line) {
      return;
    }

    const connection = connectSharedCursor(container, line, sharedCursorBus, controller, () => {
      const mode = readCursorSync?.();
      return mode === DashboardCursorSync.Tooltip && !readRenderContext().options.showTooltip
        ? DashboardCursorSync.Crosshair
        : mode;
    });
    sharedCursorRef.current = connection;
    return () => {
      if (sharedCursorRef.current === connection) {
        sharedCursorRef.current = undefined;
        connection.dispose();
      }
    };
  }, [chartError, readCursorSync, readRenderContext, recoverFromLifecycleFailure, sharedCursorBus, structureKey]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) {
      const failed = failedContextRef.current;
      // Retry on new inputs, not on the state update that reported the failure.
      if (
        failed &&
        !chartError &&
        renderModel.hasFiniteData &&
        (failed.model.data !== renderModel.data ||
          failed.axesKey !== axesKey ||
          failed.guideLinesKey !== guideLinesKey ||
          failed.width !== width ||
          failed.height !== chartHeight)
      ) {
        failedContextRef.current = undefined;
        setRetryGeneration((generation) => generation + 1);
      }
      return;
    }

    let phase: KChartRenderPhase = 'resize';
    try {
      if (renderedSizeRef.current.width !== width || renderedSizeRef.current.height !== chartHeight) {
        controller.resize({ width, height: chartHeight });
        renderedSizeRef.current = { width, height: chartHeight };
      }

      phase = 'update';
      if (renderedAxesKeyRef.current !== axesKey) {
        controller.updateAxes(readAxes());
        renderedAxesKeyRef.current = axesKey;
      }
      if (renderedSeriesStyleKeyRef.current !== seriesStyleKey) {
        const context = readRenderContext();
        controller.updateSeries(
          createChartSeries(
            context.model,
            { ...context.options, renderer: activeRendererRef.current },
            context.theme,
            readRenderContext,
            handleTooltipTarget
          )
        );
        renderedSeriesStyleKeyRef.current = seriesStyleKey;
      }
      if (renderedGuideLinesKeyRef.current !== guideLinesKey) {
        controller.updateGuideLines(readRenderContext().guideLines);
        renderedGuideLinesKeyRef.current = guideLinesKey;
      }
      // Update data after layout and style changes so this refresh's series
      // animation isn't interrupted by an immediate redraw.
      if (renderedDataRef.current !== renderModel.data) {
        controller.updateData(renderModel.data);
        renderedDataRef.current = renderModel.data;
      }
      sharedCursorRef.current?.refresh();
    } catch (error) {
      recoverFromLifecycleFailure(phase, error);
    }
  }, [
    axesKey,
    chartError,
    cursorSyncMode,
    guideLinesKey,
    handleTooltipTarget,
    chartHeight,
    readAxes,
    readRenderContext,
    recoverFromLifecycleFailure,
    renderModel.data,
    renderModel.hasFiniteData,
    seriesStyleKey,
    width,
  ]);

  const waitingForInitialData =
    data.series.length === 0 &&
    (data.state === LoadingState.NotStarted ||
      data.state === LoadingState.Loading ||
      data.state === LoadingState.Streaming);

  const statusOverlay = waitingForInitialData ? (
    <div className={styles.state} data-testid="kchart-loading-state">
      <LoadingPlaceholder
        text={data.state === LoadingState.Streaming ? 'Waiting for stream data...' : 'Loading KChart data...'}
      />
    </div>
  ) : data.state === LoadingState.Error || data.series.length === 0 ? (
    <div className={styles.state} data-testid="kchart-data-error-state">
      <PanelDataErrorView fieldConfig={fieldConfig} panelId={id} data={data} />
    </div>
  ) : chartError ? (
    <div className={styles.state} data-testid="kchart-configuration-error">
      <Alert title="KChart configuration error" severity="warning">
        {chartError}
      </Alert>
    </div>
  ) : model.metrics.length === 0 ? (
    <div className={styles.state} data-testid="kchart-empty-state">
      <Alert title="No numeric fields" severity="info">
        Add at least one numeric field to render a KChart panel.
      </Alert>
    </div>
  ) : !model.hasFiniteData ? (
    <div
      className={styles.state}
      data-testid="kchart-empty-state"
      style={showSummary ? { height: chartHeight, overflow: 'auto' } : undefined}
    >
      <Alert title={showSummary ? 'No plottable values' : 'No numeric values'} severity="info">
        {showSummary
          ? 'No points remain after applying the chart data settings.'
          : 'The selected fields do not contain finite numeric values in the current range.'}
      </Alert>
    </div>
  ) : undefined;

  return (
    <div className={styles.wrapper} style={{ width, height }}>
      <div
        ref={containerRef}
        data-testid="kchart-panel"
        data-chart-type={chartType}
        data-renderer={activeRenderer}
        data-requested-renderer={options.renderer}
        data-downsample-strategy={options.downsample ? (options.downsampleStrategy ?? 'auto') : 'off'}
        data-time-range-zoom={Boolean(options.enableTimeRangeZoom && model.xType === 'time')}
        className={styles.chart}
        style={summaryHeight ? { bottom: summaryHeight } : undefined}
      />
      {showSummary && (
        <LegendSummary
          height={summaryHeight}
          columns={legendColumns}
          rows={summaryRows}
          hidden={summaryHidden}
          canToggle={model.hasFiniteData}
          onToggle={toggleSummarySeries}
        />
      )}
      {sharedCursorBus && (
        <div
          ref={sharedCrosshairRef}
          className={styles.sharedCrosshair}
          data-testid="kchart-shared-crosshair"
          hidden
          aria-hidden="true"
        />
      )}
      {statusOverlay}
      {!statusOverlay && data.state === LoadingState.Loading && !fallbackNotice && (
        <div className={styles.loading} data-testid="kchart-updating-state">
          <LoadingPlaceholder text="Updating..." />
        </div>
      )}
      {!statusOverlay && fallbackNotice && (
        <div className={styles.fallback} data-testid="kchart-renderer-fallback" role="status">
          {fallbackNotice}
        </div>
      )}
      {!statusOverlay && axisWarning && (
        <div className={styles.warning} data-testid="kchart-shared-axis-warning">
          {axisWarning}
        </div>
      )}
      {!statusOverlay && activeDataLinks.links.length > 0 && (
        <DataLinksContextMenu
          links={() => activeDataLinks.links}
          style={{ position: 'absolute', zIndex: 9, right: 8, bottom: summaryHeight + 8 }}
        >
          {({ openMenu, targetClassName, triggerProps }) => {
            const compatibleTriggerProps = resolveDataLinkMenuTriggerProps({ openMenu, triggerProps });
            return (
              <span
                {...compatibleTriggerProps}
                className={`${styles.dataLink} ${compatibleTriggerProps ? styles.dataLinkPosition : ''} ${targetClassName ?? ''}`}
                style={compatibleTriggerProps && summaryHeight ? { bottom: summaryHeight + 8 } : undefined}
                data-testid="kchart-data-links"
              >
                {activeDataLinks.links.length > 1 ? 'Data links' : 'Open data link'} ·{' '}
                {activeDataLinks.metric?.displayName}
              </span>
            );
          }}
        </DataLinksContextMenu>
      )}
      {!statusOverlay && runtimeIssue && (
        <div className={styles.runtimeError} data-testid="kchart-runtime-error">
          <Alert
            title={`KChart ${runtimeIssue.phase} error`}
            severity="error"
            action={
              <Button size="sm" variant="secondary" onClick={retryRender}>
                Retry
              </Button>
            }
          >
            {runtimeIssue.message}
          </Alert>
        </div>
      )}
    </div>
  );
};

export const KChartPanel: React.FC<Props> = (props) => (
  <ErrorBoundaryAlert
    boundaryName="kchart-panel"
    title="KChart panel failed"
    dependencies={[props.options, props.data, props.width, props.height]}
    errorLogger={(error) => logRuntimeError('react', props.options.renderer, error)}
  >
    <KChartPanelContent {...props} />
  </ErrorBoundaryAlert>
);
