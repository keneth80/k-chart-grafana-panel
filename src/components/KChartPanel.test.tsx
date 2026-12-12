import React from 'react';
import {
  applyFieldOverrides,
  createTheme,
  DashboardCursorSync,
  DataHoverClearEvent,
  DataHoverEvent,
  dateTime,
  EventBusSrv,
  FieldType,
  LoadingState,
  ThresholdsMode,
  toDataFrame,
  type FieldConfig,
  type FieldConfigSource,
  type GrafanaTheme2,
  type PanelData,
  type PanelProps,
} from '@grafana/data';
import { usePanelContext, useTheme2, type DataLinksContextMenuProps } from '@grafana/ui';
import type {
  KChartSeriesTooltipContext,
  KChartSeriesTooltipResult,
  KChartState,
} from '@keneth80/k-chart/core/contracts';
import { createKChart } from '@keneth80/k-chart/core/create-kchart';
import { createCanvasCandlestickSeries } from '@keneth80/k-chart/series/canvas-candlestick';
import { createCanvasLineSeries } from '@keneth80/k-chart/series/canvas-line';
import * as svgBar from '@keneth80/k-chart/series/svg-bar';
import { createLineSeries } from '@keneth80/k-chart/series/svg-line';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { KChartPanelPoint } from '../kchart/dataFrame';
import type { KChartPanelOptions } from '../types';
import { KChartPanel } from './KChartPanel';

jest.mock('@keneth80/k-chart/core/create-kchart', () => ({ createKChart: jest.fn() }));
jest.mock('@keneth80/k-chart/series/canvas-candlestick', () => ({
  createCanvasCandlestickSeries: jest.fn((options: object) => options),
}));
jest.mock('@keneth80/k-chart/series/canvas-line', () => ({
  createCanvasLineSeries: jest.fn((options: object) => options),
}));
jest.mock('@keneth80/k-chart/series/canvas-point', () => ({
  createCanvasPointSeries: jest.fn((options: object) => options),
}));
jest.mock('@keneth80/k-chart/series/svg-area', () => ({
  createAreaSeries: jest.fn((options: object) => options),
}));
jest.mock('@keneth80/k-chart/series/svg-line', () => ({
  createLineSeries: jest.fn((options: object) => options),
}));
jest.mock('@keneth80/k-chart/series/svg-scatter', () => ({
  createScatterSeries: jest.fn((options: object) => options),
}));
jest.mock('@keneth80/k-chart/series/webgl-line', () => ({
  createWebglLineSeries: jest.fn((options: object) => options),
}));
jest.mock('@keneth80/k-chart/series/webgl-point', () => ({
  createWebglPointSeries: jest.fn((options: object) => options),
}));

jest.mock('@grafana/runtime', () => ({ PanelDataErrorView: () => null }));
jest.mock('@grafana/ui', () => ({
  Alert: ({ title, children, action }: React.PropsWithChildren<{ title: string; action?: React.ReactNode }>) => (
    <div role="alert">
      <h2>{title}</h2>
      {children}
      {action}
    </div>
  ),
  Button: ({ children, onClick }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  ),
  DataLinksContextMenu: ({ children, links }: DataLinksContextMenuProps) => (
    <a href={links()[0].href}>{children({})}</a>
  ),
  ErrorBoundaryAlert: ({ children }: React.PropsWithChildren) => <>{children}</>,
  Icon: () => null,
  LoadingPlaceholder: () => null,
  usePanelContext: jest.fn(),
  useStyles2: (getStyles: (theme: GrafanaTheme2) => unknown) => getStyles(testTheme),
  useTheme2: jest.fn(),
}));

type Props = PanelProps<KChartPanelOptions>;

const testTheme = createTheme();
const initialFrom = Date.UTC(2026, 0, 1);
const initialTo = initialFrom + 15 * 60_000;
const timeRange = (shift = 0) => {
  const from = dateTime(initialFrom + shift);
  const to = dateTime(initialTo + shift);
  return { from, to, raw: { from, to } };
};
const defaultFieldConfig: FieldConfigSource = { defaults: {}, overrides: [] };
const replaceVariables = (value: string) => value;

type MetricField = { name: string; values: number[]; config: FieldConfig };

const metricFrame = (fields: MetricField[]) =>
  toDataFrame({
    refId: 'A',
    fields: [
      { name: 'Time', type: FieldType.time, values: [initialFrom + 10_000, initialFrom + 20_000] },
      ...fields.map((field) => ({ ...field, type: FieldType.number })),
    ],
  });

const panelDataWithFields = (fields: MetricField[]): PanelData => ({
  state: LoadingState.Done,
  timeRange: timeRange(),
  series: applyFieldOverrides({
    data: [metricFrame(fields)],
    fieldConfig: defaultFieldConfig,
    replaceVariables,
    theme: testTheme,
    timeZone: 'utc',
  }),
});

const panelData = (values = [10, 20], config: FieldConfig = {}): PanelData =>
  panelDataWithFields([{ name: 'Requests', values, config }]);

const ohlcPanelData = () =>
  panelDataWithFields([
    { name: 'Open', values: [10, 20], config: {} },
    { name: 'High', values: [20, 30], config: {} },
    { name: 'Low', values: [0, 10], config: {} },
    { name: 'Close', values: [15, 25], config: {} },
  ]);

const percentageThresholdData = (
  max: number,
  name = 'Requests',
  otherMetrics: MetricField[] = [],
  mode = ThresholdsMode.Percentage,
  step = 50
): PanelData => ({
  state: LoadingState.Done,
  timeRange: timeRange(),
  // Supply the effective thresholds on the frame without Grafana's editor registry.
  series: [
    metricFrame([
      {
        name,
        values: [10, max],
        config: {
          thresholds: {
            mode,
            steps: [
              { color: 'green', value: -Infinity },
              { color: 'red', value: step },
            ],
          },
        },
      },
      ...otherMetrics,
    ]),
  ],
});

const panelProps = (): Props => ({
  id: 1,
  title: 'Requests',
  data: panelData(),
  options: {
    chartType: 'line',
    renderer: 'svg',
    showLegend: true,
    showGrid: true,
    showTooltip: true,
    showThresholds: false,
    curve: false,
    animation: true,
    downsample: false,
    lineWidth: 2,
    nullMode: 'skip',
    xAxisFormat: 'auto',
  },
  width: 660,
  height: 280,
  fieldConfig: defaultFieldConfig,
  timeRange: timeRange(),
  timeZone: 'utc',
  transparent: false,
  renderCounter: 0,
  eventBus: new EventBusSrv(),
  replaceVariables,
  onOptionsChange: jest.fn(),
  onFieldConfigChange: jest.fn(),
  onChangeTimeRange: jest.fn(),
});

const mockCreateKChart = jest.mocked(createKChart<KChartPanelPoint>);
const mockUsePanelContext = jest.mocked(usePanelContext);
const mockUseTheme2 = jest.mocked(useTheme2);
const makeController = (initialHiddenSeries: string[] = []) => {
  const hiddenSeries = new Set(initialHiddenSeries);
  const controller = {
    render: jest.fn(),
    whenRenderComplete: jest.fn(),
    updateData: jest.fn(),
    updateAxes: jest.fn(),
    updateGuideLines: jest.fn(),
    updateSeries: jest.fn(),
    setHiddenSeries: jest.fn(),
    resize: jest.fn(),
    showTooltipAtX: jest.fn(() => true),
    hideTooltip: jest.fn(),
    destroy: jest.fn(),
    getState: jest.fn(() => ({ hiddenSeries }) as KChartState<KChartPanelPoint>),
  };
  for (const method of ['render', 'updateData', 'updateAxes', 'updateGuideLines', 'updateSeries', 'resize'] as const) {
    controller[method].mockReturnValue(controller);
  }
  controller.setHiddenSeries.mockImplementation((selectors: string[]) => {
    hiddenSeries.clear();
    selectors.forEach((selector) => hiddenSeries.add(selector));
    return controller;
  });
  return controller;
};

const controllers: Array<ReturnType<typeof makeController>> = [];

const cursorBuses = (mode?: DashboardCursorSync | (() => DashboardCursorSync)) => {
  const root = new EventBusSrv();
  const local = root.newScopedBus('kchart', { onlyLocal: false });
  const remote = root.newScopedBus('timeseries', { onlyLocal: false });
  mockUsePanelContext.mockReturnValue({
    eventsScope: 'dashboard',
    eventBus: local,
    sync: typeof mode === 'function' || mode === undefined ? mode : () => mode,
  });
  return { local, remote };
};

const timePlot = (controller: ReturnType<typeof makeController>, left = 40) => {
  const scale = Object.assign((date: Date) => (date.valueOf() - initialFrom) / 1000, {
    invert: (x: number) => new Date(initialFrom + x * 1000),
  });
  controller.getState.mockReturnValue({
    ...controller.getState(),
    size: { width: 660, height: 280 },
    margin: { left, top: 25, right: 20, bottom: 35 },
    plotSize: { width: 640 - left, height: 220 },
    scales: [{ field: '__x', type: 'time', placement: 'bottom', scale }],
  });
};

const moveCursor = (chart: HTMLElement, clientX: number, clientY: number) =>
  fireEvent(chart, new MouseEvent('pointermove', { clientX, clientY }));

const mockChartRect = (chart: HTMLElement) =>
  jest.spyOn(chart, 'getBoundingClientRect').mockReturnValue({
    x: 100,
    y: 200,
    left: 100,
    top: 200,
    right: 760,
    bottom: 480,
    width: 660,
    height: 280,
    toJSON: () => ({}),
  });

async function renderPanel(props = panelProps()) {
  const view = render(<KChartPanel {...props} />);
  await act(async () => {});
  return (changes: Partial<Props>) =>
    act(async () => {
      view.rerender(<KChartPanel {...props} {...changes} />);
    });
}

describe('KChartPanel controller lifecycle', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUsePanelContext.mockReset();
    mockUseTheme2.mockReturnValue(testTheme);
    controllers.length = 0;
    mockCreateKChart.mockImplementation(({ legend }) => {
      const controller = makeController(legend?.hiddenSeries);
      controllers.push(controller);
      return controller;
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it.each([DashboardCursorSync.Crosshair, DashboardCursorSync.Tooltip])(
    'publishes only the latest plot hover per frame and clears it on leave (mode %s)',
    async (mode) => {
      const { local } = cursorBuses(mode);
      const publish = jest.spyOn(local, 'publish');
      const frame = jest.spyOn(window, 'requestAnimationFrame').mockReturnValue(42);
      const cancel = jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
      await renderPanel();
      timePlot(controllers[0]);
      const chart = screen.getByTestId('kchart-panel');
      mockChartRect(chart);
      moveCursor(chart, 150, 300);
      moveCursor(chart, 250, 300);
      expect(frame).toHaveBeenCalledTimes(1);
      expect(publish).not.toHaveBeenCalled();

      frame.mock.calls[0][0](0);
      expect(publish).toHaveBeenCalledTimes(1);
      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({
          type: DataHoverEvent.type,
          origin: local,
          payload: { point: { time: initialFrom + 110_000, panelRelY: 75 / 220 } },
        })
      );
      expect(screen.getByTestId('kchart-shared-crosshair')).not.toBeVisible();

      moveCursor(chart, 350, 300);
      fireEvent(chart, new Event('pointerleave'));
      expect(cancel).toHaveBeenCalledWith(42);
      expect(publish).toHaveBeenCalledTimes(2);
      expect(publish).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: DataHoverClearEvent.type, origin: local })
      );
      frame.mock.calls[1][0](1);
      expect(publish).toHaveBeenCalledTimes(2);

      moveCursor(chart, 120, 300);
      frame.mock.calls[2][0](2);
      expect(publish).toHaveBeenCalledTimes(2);
    }
  );

  it('projects foreign hovers using the current plot and ignores its own hover and clear', async () => {
    const { local, remote } = cursorBuses(DashboardCursorSync.Crosshair);
    const rerender = await renderPanel();
    timePlot(controllers[0]);
    const line = screen.getByTestId('kchart-shared-crosshair');
    const hover = (time: number) => new DataHoverEvent({ point: { time } });
    local.publish(hover(initialFrom + 100_000));
    expect(line).not.toBeVisible();

    remote.publish(hover(initialFrom + 100_000));
    expect(line).toBeVisible();
    expect(line).toHaveStyle({ left: '140px', top: '25px', height: '220px' });
    local.publish(new DataHoverClearEvent());
    expect(line).toBeVisible();

    timePlot(controllers[0], 50);
    await rerender({ width: 680 });
    expect(line).toHaveStyle({ left: '150px' });
    remote.publish(hover(initialFrom - 1000));
    expect(line).not.toBeVisible();
    remote.publish(hover(initialFrom));
    expect(line).toBeVisible();
    remote.publish(new DataHoverClearEvent());
    expect(line).not.toBeVisible();
    expect(controllers[0].showTooltipAtX).not.toHaveBeenCalled();
    expect(controllers[0].hideTooltip).not.toHaveBeenCalled();
  });

  it('reapplies the external tooltip after data updates and clears it without publishing back', async () => {
    const { local, remote } = cursorBuses(DashboardCursorSync.Tooltip);
    const publish = jest.spyOn(local, 'publish');
    const rerender = await renderPanel();
    const [controller] = controllers;
    timePlot(controller);
    const line = screen.getByTestId('kchart-shared-crosshair');
    const time = initialFrom + 100_000;

    remote.publish(new DataHoverEvent({ point: { time } }));
    expect(line).toBeVisible();
    expect(controller.showTooltipAtX).toHaveBeenCalledWith(time);

    await rerender({ data: panelData([10, 40]) });
    expect(mockCreateKChart).toHaveBeenCalledTimes(1);
    expect(controller.showTooltipAtX).toHaveBeenCalledTimes(2);
    expect(controller.showTooltipAtX).toHaveBeenLastCalledWith(time);
    expect(controller.updateData.mock.invocationCallOrder[0]).toBeLessThan(
      controller.showTooltipAtX.mock.invocationCallOrder[1]
    );

    remote.publish(new DataHoverEvent({ point: { time: initialFrom - 1 } }));
    expect(line).not.toBeVisible();
    expect(controller.hideTooltip).toHaveBeenCalledTimes(1);
    remote.publish(new DataHoverEvent({ point: { time } }));
    remote.publish(new DataHoverClearEvent());
    expect(line).not.toBeVisible();
    expect(controller.hideTooltip).toHaveBeenCalledTimes(2);
    expect(publish).not.toHaveBeenCalled();
  });

  it('hides the external tooltip when the live mode changes and clears it on disposal', async () => {
    const sync = jest.fn(() => DashboardCursorSync.Tooltip);
    const { remote } = cursorBuses(sync);
    const props = panelProps();
    const view = render(<KChartPanel {...props} />);
    await act(async () => {});
    const [controller] = controllers;
    timePlot(controller);
    const time = initialFrom + 100_000;
    remote.publish(new DataHoverEvent({ point: { time } }));
    expect(controller.showTooltipAtX).toHaveBeenCalledTimes(1);

    sync.mockReturnValue(DashboardCursorSync.Crosshair);
    remote.publish(new DataHoverEvent({ point: { time } }));
    expect(controller.showTooltipAtX).toHaveBeenCalledTimes(1);
    expect(controller.hideTooltip).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('kchart-shared-crosshair')).toBeVisible();
    await act(async () => view.rerender(<KChartPanel {...props} />));

    sync.mockReturnValue(DashboardCursorSync.Tooltip);
    await act(async () => view.rerender(<KChartPanel {...props} />));
    expect(controller.showTooltipAtX).toHaveBeenCalledTimes(2);

    sync.mockReturnValue(DashboardCursorSync.Off);
    remote.publish(new DataHoverClearEvent());
    expect(controller.hideTooltip).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('kchart-shared-crosshair')).not.toBeVisible();

    sync.mockReturnValue(DashboardCursorSync.Tooltip);
    remote.publish(new DataHoverEvent({ point: { time } }));
    expect(controller.showTooltipAtX).toHaveBeenCalledTimes(3);
    view.unmount();
    expect(controller.hideTooltip).toHaveBeenCalledTimes(3);
    expect(controller.hideTooltip.mock.invocationCallOrder[2]).toBeLessThan(
      controller.destroy.mock.invocationCallOrder[0]
    );
  });

  it('keeps the shared crosshair but does not open tooltips when the panel has tooltips disabled', async () => {
    const { remote } = cursorBuses(DashboardCursorSync.Tooltip);
    const props = panelProps();
    await renderPanel({ ...props, options: { ...props.options, showTooltip: false } });
    const [controller] = controllers;
    timePlot(controller);

    remote.publish(new DataHoverEvent({ point: { time: initialFrom + 100_000 } }));
    expect(screen.getByTestId('kchart-shared-crosshair')).toBeVisible();
    expect(controller.showTooltipAtX).not.toHaveBeenCalled();
  });

  it.each(['off', 'unavailable', 'row index'])('does not connect dashboard hover when %s', async (reason) => {
    const mode =
      reason === 'off' ? DashboardCursorSync.Off : reason === 'row index' ? DashboardCursorSync.Crosshair : undefined;
    const { local } = cursorBuses(mode);
    const subscribe = jest.spyOn(local, 'getStream');
    const publish = jest.spyOn(local, 'publish');
    const props = panelProps();
    if (reason === 'row index') {
      props.data = { ...props.data, series: [toDataFrame({ fields: [{ name: 'Requests', values: [10, 20] }] })] };
    }
    await renderPanel(props);
    moveCursor(screen.getByTestId('kchart-panel'), 200, 200);
    expect(subscribe).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
    expect(screen.queryByTestId('kchart-shared-crosshair')).not.toBeInTheDocument();
  });

  it('stops exchanging hovers when Grafana switches sync off before the panel rerenders', async () => {
    const sync = jest.fn(() => DashboardCursorSync.Crosshair);
    const { local, remote } = cursorBuses(sync);
    const frame = jest.spyOn(window, 'requestAnimationFrame').mockReturnValue(42);
    const publish = jest.spyOn(local, 'publish');
    await renderPanel();
    timePlot(controllers[0]);
    const chart = screen.getByTestId('kchart-panel');
    const line = screen.getByTestId('kchart-shared-crosshair');
    mockChartRect(chart);
    remote.publish(new DataHoverEvent({ point: { time: initialFrom + 100_000 } }));
    expect(line).toBeVisible();
    moveCursor(chart, 250, 300);
    expect(frame).toHaveBeenCalledTimes(1);

    sync.mockReturnValue(DashboardCursorSync.Off);
    frame.mock.calls[0][0](0);
    remote.publish(new DataHoverEvent({ point: { time: initialFrom + 150_000 } }));
    moveCursor(chart, 300, 300);
    expect(line).not.toBeVisible();
    expect(publish).not.toHaveBeenCalled();
    expect(frame).toHaveBeenCalledTimes(1);
  });

  it('does not clear a newer hover from another panel on a late local leave', async () => {
    const { local, remote } = cursorBuses(DashboardCursorSync.Crosshair);
    const frame = jest.spyOn(window, 'requestAnimationFrame').mockReturnValue(42);
    const publish = jest.spyOn(local, 'publish');
    await renderPanel();
    timePlot(controllers[0]);
    const chart = screen.getByTestId('kchart-panel');
    mockChartRect(chart);
    moveCursor(chart, 250, 300);
    frame.mock.calls[0][0](0);
    expect(publish).toHaveBeenCalledTimes(1);

    remote.publish(new DataHoverEvent({ point: { time: initialFrom + 150_000 } }));
    expect(screen.getByTestId('kchart-shared-crosshair')).not.toBeVisible();
    fireEvent(chart, new Event('pointerleave'));
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it('disconnects old controller subscriptions and cancels pending hovers on replacement and unmount', async () => {
    const { local, remote } = cursorBuses(DashboardCursorSync.Crosshair);
    const frame = jest.spyOn(window, 'requestAnimationFrame').mockReturnValue(42);
    const cancel = jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    const publish = jest.spyOn(local, 'publish');
    const props = panelProps();
    const view = render(<KChartPanel {...props} />);
    await act(async () => {});
    timePlot(controllers[0]);
    moveCursor(screen.getByTestId('kchart-panel'), 140, 200);
    expect(frame).toHaveBeenCalledTimes(1);

    await act(async () => view.rerender(<KChartPanel {...props} options={{ ...props.options, renderer: 'canvas' }} />));
    expect(mockCreateKChart).toHaveBeenCalledTimes(2);
    expect(cancel).toHaveBeenCalledWith(42);
    frame.mock.calls[0][0](0);
    expect(publish).not.toHaveBeenCalled();

    const [old, current] = controllers;
    old.getState.mockClear();
    timePlot(current);
    remote.publish(new DataHoverEvent({ point: { time: initialFrom + 100_000 } }));
    expect(old.getState).not.toHaveBeenCalled();
    expect(screen.getByTestId('kchart-shared-crosshair')).toBeVisible();
    view.unmount();
    current.getState.mockClear();
    remote.publish(new DataHoverEvent({ point: { time: initialFrom + 200_000 } }));
    expect(current.getState).not.toHaveBeenCalled();
  });

  it('updates only the axes when the dashboard time range moves', async () => {
    const rerender = await renderPanel();
    const [controller] = controllers;
    const nextRange = timeRange(5_000);

    await rerender({ timeRange: nextRange });

    expect(mockCreateKChart).toHaveBeenCalledTimes(1);
    expect(controller.render).toHaveBeenCalledTimes(1);
    expect(controller.destroy).not.toHaveBeenCalled();
    expect(controller.updateAxes).toHaveBeenCalledTimes(1);
    expect(controller.updateAxes).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ placement: 'bottom', min: nextRange.from.toDate(), max: nextRange.to.toDate() }),
      ])
    );
    expect(controller.updateData).not.toHaveBeenCalled();
    expect(controller.updateSeries).not.toHaveBeenCalled();
    expect(controller.resize).not.toHaveBeenCalled();
  });

  it('updates the data in place when Grafana computes a different field maximum', async () => {
    const props = panelProps();
    const rerender = await renderPanel(props);
    const [controller] = controllers;
    const selector = mockCreateKChart.mock.calls[0][0].series[0].selector;
    const { hiddenSeries } = controller.getState();
    hiddenSeries.add(selector);
    const nextData = panelData([10, 40]);
    expect(props.data.series[0].fields[1].state?.range).toMatchObject({ min: 10, max: 20 });
    expect(nextData.series[0].fields[1].state?.range).toMatchObject({ min: 10, max: 40 });

    await rerender({ data: nextData });

    expect(mockCreateKChart).toHaveBeenCalledTimes(1);
    expect(controller.destroy).not.toHaveBeenCalled();
    expect(controller.updateData).toHaveBeenCalledTimes(1);
    expect(controller.updateData).toHaveBeenCalledWith([
      expect.objectContaining({ __metric_0: 10 }),
      expect.objectContaining({ __metric_0: 40 }),
    ]);
    expect(controller.getState().hiddenSeries).toEqual(new Set([selector]));
  });

  it('resizes the live controller and recalculates ticks when only the width changes', async () => {
    const rerender = await renderPanel();
    const [controller] = controllers;

    await rerender({ width: 880 });

    expect(mockCreateKChart).toHaveBeenCalledTimes(1);
    expect(controller.destroy).not.toHaveBeenCalled();
    expect(controller.resize).toHaveBeenCalledTimes(1);
    expect(controller.resize).toHaveBeenCalledWith({ width: 880, height: 280 });
    expect(controller.updateAxes).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ placement: 'bottom', tickCount: 8 })])
    );
  });

  it('applies size and axis changes before data so redraws do not cancel the data animation', async () => {
    const rerender = await renderPanel();
    const [controller] = controllers;
    const fieldConfig = { defaults: { min: 0, max: 50 }, overrides: [] };

    await rerender({ width: 880, height: 350, fieldConfig, data: panelData([10, 40], fieldConfig.defaults) });

    expect(mockCreateKChart).toHaveBeenCalledTimes(1);
    expect(controller.resize).toHaveBeenCalledWith({ width: 880, height: 350 });
    expect(controller.updateAxes).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ placement: 'left', min: 0, max: 50, tickCount: 5 })])
    );
    expect(controller.updateData).toHaveBeenCalledTimes(1);
    expect(controller.resize.mock.invocationCallOrder[0]).toBeLessThan(
      controller.updateAxes.mock.invocationCallOrder[0]
    );
    expect(controller.updateAxes.mock.invocationCallOrder[0]).toBeLessThan(
      controller.updateData.mock.invocationCallOrder[0]
    );
  });

  it('updates Percentage guides and animated data across five refreshes without recreating the chart', async () => {
    const props = panelProps();
    const options = { ...props.options, showThresholds: true };
    const rerender = await renderPanel({ ...props, options, data: percentageThresholdData(30) });
    const [controller] = controllers;
    const [config] = mockCreateKChart.mock.calls[0];
    expect(config.animation).toBe(true);
    expect(config.guideLines).toMatchObject({ visible: true, y: [{ value: 20 }] });

    for (const max of [50, 70, 90, 110, 130]) {
      await rerender({ data: percentageThresholdData(max) });
    }

    expect(mockCreateKChart).toHaveBeenCalledTimes(1);
    expect(controller.destroy).not.toHaveBeenCalled();
    expect(controller.render).toHaveBeenCalledTimes(1);
    expect(controller.updateGuideLines).toHaveBeenCalledTimes(5);
    expect(controller.updateData).toHaveBeenCalledTimes(5);
    for (const [index, value] of [30, 40, 50, 60, 70].entries()) {
      expect(controller.updateGuideLines).toHaveBeenNthCalledWith(index + 1, {
        visible: true,
        y: [expect.objectContaining({ value, label: `≥ ${value}` })],
      });
      expect(controller.updateGuideLines.mock.invocationCallOrder[index]).toBeLessThan(
        controller.updateData.mock.invocationCallOrder[index]
      );
    }

    await rerender({ data: percentageThresholdData(130) });
    expect(controller.updateGuideLines).toHaveBeenCalledTimes(5);
    expect(controller.updateData).toHaveBeenCalledTimes(6);
  });

  describe('Percentage guide left margin', () => {
    // With two series the guide includes the field name, so both labels need more than the base margin.
    const guideData = (max: number, mode = ThresholdsMode.Percentage, step = 50, secondSeries = 'Errors') =>
      percentageThresholdData(max, 'Requests', [{ name: secondSeries, values: [2, 4], config: {} }], mode, step);

    it('grows once and keeps the larger margin as refreshed guides alternate between 99 and 100', async () => {
      const props = panelProps();
      const options = { ...props.options, showThresholds: true };
      const rerender = await renderPanel({ ...props, options, data: guideData(188) });
      const [initial] = mockCreateKChart.mock.calls[0];
      expect(initial.guideLines).toMatchObject({ y: [{ value: 99, label: 'Requests ≥ 99' }] });

      await rerender({ data: guideData(190) });

      expect(mockCreateKChart).toHaveBeenCalledTimes(2);
      const [grown] = mockCreateKChart.mock.calls[1];
      expect(grown.margin?.left).toBeGreaterThan(initial.margin?.left ?? 0);
      expect(grown.guideLines).toMatchObject({ y: [{ value: 100, label: 'Requests ≥ 100' }] });
      const [replaced, live] = controllers;
      expect(replaced.destroy).toHaveBeenCalledTimes(1);

      for (const max of [188, 190, 188, 190]) {
        await rerender({ data: guideData(max) });
      }

      expect(mockCreateKChart).toHaveBeenCalledTimes(2);
      expect(live.destroy).not.toHaveBeenCalled();
      expect(live.render).toHaveBeenCalledTimes(1);
      expect(live.updateGuideLines).toHaveBeenCalledTimes(4);
      expect(live.updateData).toHaveBeenCalledTimes(4);
      for (const [index, value] of [99, 100, 99, 100].entries()) {
        expect(live.updateGuideLines).toHaveBeenNthCalledWith(index + 1, {
          visible: true,
          y: [expect.objectContaining({ value, label: `Requests ≥ ${value}` })],
        });
      }
    });

    it('grows the margin at each new digit bucket during a monotonically increasing refresh', async () => {
      const props = panelProps();
      const options = { ...props.options, showThresholds: true };
      const rerender = await renderPanel({ ...props, options, data: guideData(188) });
      const [initial] = mockCreateKChart.mock.calls[0];
      expect(initial.guideLines).toMatchObject({ y: [{ value: 99, label: 'Requests ≥ 99' }] });

      let previousLeft = initial.margin?.left ?? 0;
      for (const [index, value] of [100, 1000, 10000].entries()) {
        // The 50% threshold is the midpoint of the data range, whose minimum is 10.
        await rerender({ data: guideData(2 * value - 10) });

        expect(mockCreateKChart).toHaveBeenCalledTimes(index + 2);
        const [current] = mockCreateKChart.mock.calls[index + 1];
        const left = current.margin?.left ?? 0;
        expect(current.guideLines).toMatchObject({ y: [{ value, label: `Requests ≥ ${value}` }] });
        expect(left).toBeGreaterThan(previousLeft);
        previousLeft = left;
      }
      expect(controllers.map((controller) => controller.destroy.mock.calls.length)).toEqual([1, 1, 1, 0]);
    });

    it.each([
      { setting: 'threshold mode', data: () => guideData(188, ThresholdsMode.Absolute), value: 50 },
      { setting: 'threshold step', data: () => guideData(188, ThresholdsMode.Percentage, 0), value: 10 },
      { setting: 'panel width', width: 880, value: 99 },
      { setting: 'chart type', options: { chartType: 'area' as const }, value: 99 },
      { setting: 'Y-axis title', options: { yAxisTitle: 'Rate' }, value: 99 },
      { setting: 'threshold visibility', options: { showThresholds: false } },
      { setting: 'series identity', data: () => guideData(188, ThresholdsMode.Percentage, 50, 'Failures'), value: 99 },
    ])('allows the margin to shrink when the $setting changes', async ({ data, options: changes, value, width }) => {
      const props = panelProps();
      const options = { ...props.options, showThresholds: true };
      const shortData = guideData(188);
      const rerender = await renderPanel({ ...props, options, data: guideData(190) });
      const [wide] = mockCreateKChart.mock.calls[0];

      await rerender({ data: shortData });
      const beforeReset = controllers[controllers.length - 1];
      await rerender({ data: data?.() ?? shortData, options: { ...options, ...changes }, width: width ?? props.width });

      expect(mockCreateKChart).toHaveBeenCalledTimes(2);
      expect(beforeReset.destroy).toHaveBeenCalledTimes(1);
      const [reset] = mockCreateKChart.mock.calls[1];
      expect(reset.margin?.left).toBeLessThan(wide.margin?.left ?? 0);
      expect(reset.guideLines).toMatchObject(
        value === undefined
          ? { visible: false, y: [] }
          : { visible: true, y: [{ value, label: `Requests ≥ ${value}` }] }
      );
      expect(controllers[1].destroy).not.toHaveBeenCalled();
    });

    it('caps the left margin and keeps updating compact guide labels in a narrow panel', async () => {
      const props = panelProps();
      const options = { ...props.options, showThresholds: true };
      const rerender = await renderPanel({ ...props, options, data: guideData(190) });
      const [wide] = mockCreateKChart.mock.calls[0];
      const width = 126;

      await rerender({ width });

      expect(mockCreateKChart).toHaveBeenCalledTimes(2);
      const [narrow] = mockCreateKChart.mock.calls[1];
      const [, live] = controllers;
      expect(narrow.margin?.left).toBeLessThan(wide.margin?.left ?? 0);
      expect(width - (narrow.margin?.left ?? 0) - (narrow.margin?.right ?? 0)).toBe(40);
      expect(narrow.guideLines).toMatchObject({ y: [{ value: 100, label: '≥100' }] });

      await rerender({ width, data: guideData(188) });

      expect(mockCreateKChart).toHaveBeenCalledTimes(2);
      expect(live.destroy).not.toHaveBeenCalled();
      expect(live.updateGuideLines).toHaveBeenCalledTimes(1);
      expect(live.updateGuideLines).toHaveBeenCalledWith({
        visible: true,
        y: [expect.objectContaining({ value: 99, label: '≥99' })],
      });
      expect(live.updateData).toHaveBeenCalledTimes(1);
    });
  });

  it('renders only selected legend statistics without rebuilding the live chart when columns change', async () => {
    const props = panelProps();
    const rerender = await renderPanel({ ...props, options: { ...props.options, legendStats: ['max'] } });
    const table = within(screen.getByRole('table', { name: 'Series statistics' }));
    expect(table.getByRole('columnheader', { name: 'Max' })).toBeVisible();
    expect(table.getByRole('cell', { name: '20' })).toBeVisible();
    expect(table.queryByRole('columnheader', { name: 'Mean' })).not.toBeInTheDocument();
    expect(mockCreateKChart.mock.calls[0][0]).toMatchObject({ legend: { visible: false } });

    await rerender({ options: { ...props.options, legendStats: ['mean'] } });

    expect(table.getByRole('columnheader', { name: 'Mean' })).toBeVisible();
    expect(table.getByRole('cell', { name: '15' })).toBeVisible();
    expect(table.queryByRole('columnheader', { name: 'Max' })).not.toBeInTheDocument();
    expect(mockCreateKChart).toHaveBeenCalledTimes(1);
    expect(controllers[0].resize).not.toHaveBeenCalled();
    expect(controllers[0].updateData).not.toHaveBeenCalled();
  });

  it('retains raw legend values when duplicate timestamp merging leaves no plottable points', async () => {
    const props = panelProps();
    const frame = toDataFrame({
      fields: [
        { name: 'Time', type: FieldType.time, values: [initialFrom, initialFrom] },
        { name: 'Requests', type: FieldType.number, values: [42, null], config: { decimals: 0 } },
      ],
    });
    await renderPanel({
      ...props,
      data: { ...props.data, series: [frame] },
      options: { ...props.options, legendStats: ['last', 'max', 'mean'] },
    });

    expect(screen.getByRole('heading', { name: 'No plottable values' })).toBeVisible();
    expect(screen.getByTestId('kchart-empty-state')).toHaveStyle({ overflow: 'auto' });
    const summary = within(screen.getByRole('table', { name: 'Series statistics' }));
    expect(summary.getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['42', '42', '42']);
    expect(summary.getByRole('button', { name: 'Requests' })).toBeDisabled();
    expect(mockCreateKChart).not.toHaveBeenCalled();
  });

  it('restores visibility when switching between the legend list and summary table', async () => {
    const props = panelProps();
    const rerender = await renderPanel(props);
    const [list] = controllers;
    const selector = mockCreateKChart.mock.calls[0][0].series[0].selector;
    list.setHiddenSeries([selector]);
    expect(screen.queryByTestId('kchart-legend-summary')).not.toBeInTheDocument();

    await rerender({ options: { ...props.options, legendStats: ['last'] } });

    const summary = within(screen.getByRole('table', { name: 'Series statistics' }));
    const toggle = summary.getByRole('button', { name: 'Requests' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    const [, table] = controllers;
    fireEvent.click(toggle);
    expect(table.setHiddenSeries).toHaveBeenLastCalledWith([]);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(toggle);
    expect(table.setHiddenSeries).toHaveBeenLastCalledWith([selector]);

    await rerender({ options: { ...props.options, legendStats: [] } });

    expect(screen.queryByTestId('kchart-legend-summary')).not.toBeInTheDocument();
    expect(mockCreateKChart).toHaveBeenCalledTimes(3);
    expect(mockCreateKChart.mock.calls[2][0]).toMatchObject({ legend: { visible: true, hiddenSeries: [selector] } });
  });

  it('keeps the existing list on numeric Line axes even when statistics are selected', async () => {
    const props = panelProps();
    const frame = toDataFrame({ fields: [{ name: 'Requests', type: FieldType.number, values: [2, 4] }] });
    await renderPanel({
      ...props,
      data: { ...props.data, series: [frame] },
      options: { ...props.options, legendStats: ['max'] },
    });
    expect(screen.queryByTestId('kchart-legend-summary')).not.toBeInTheDocument();
    expect(mockCreateKChart.mock.calls[0][0]).toMatchObject({ legend: { visible: true }, height: props.height });
  });

  it('adds and removes guides without recreating the chart when margins stay the same', async () => {
    const props = { ...panelProps(), data: percentageThresholdData(30) };
    const rerender = await renderPanel(props);
    const [controller] = controllers;
    const [config] = mockCreateKChart.mock.calls[0];
    expect(config.guideLines).toEqual({ visible: false, y: [] });

    await rerender({ options: { ...props.options, showThresholds: true } });
    await rerender({ options: { ...props.options, showThresholds: false } });

    expect(mockCreateKChart).toHaveBeenCalledTimes(1);
    expect(controller.updateGuideLines).toHaveBeenCalledTimes(2);
    expect(controller.updateGuideLines).toHaveBeenNthCalledWith(1, {
      visible: true,
      y: [expect.objectContaining({ value: 20 })],
    });
    expect(controller.updateGuideLines).toHaveBeenNthCalledWith(2, { visible: false, y: [] });
    expect(controller.updateData).not.toHaveBeenCalled();
    expect(controller.render).toHaveBeenCalledTimes(1);
    expect(controller.destroy).not.toHaveBeenCalled();
  });

  it('recreates the controller when a threshold label needs a wider margin', async () => {
    const data = percentageThresholdData(30, 'Requests for the busiest endpoint', [
      { name: 'Errors', values: [2, 4], config: {} },
    ]);
    const props = { ...panelProps(), data };
    const rerender = await renderPanel(props);

    await rerender({ options: { ...props.options, showThresholds: true } });

    expect(mockCreateKChart).toHaveBeenCalledTimes(2);
    const [[initial], [next]] = mockCreateKChart.mock.calls;
    expect(next.margin?.left).toBeGreaterThan(initial.margin?.left ?? 0);
    expect(next.guideLines).toMatchObject({ visible: true, y: [{ value: 20 }] });
    expect(controllers[0].destroy).toHaveBeenCalledTimes(1);
    expect(controllers[0].updateGuideLines).not.toHaveBeenCalled();
    expect(controllers[1].updateGuideLines).not.toHaveBeenCalled();
  });

  it('restores visibility before the first Canvas render after destroying the SVG controller', async () => {
    const props = panelProps();
    const rerender = await renderPanel(props);
    const [svg] = controllers;
    const selector = mockCreateKChart.mock.calls[0][0].series[0].selector;
    svg.setHiddenSeries([selector, 'unmapped-selector']);
    svg.getState.mockClear();
    expect(createLineSeries).toHaveBeenCalledTimes(1);

    await rerender({ options: { ...props.options, renderer: 'canvas' } });

    expect(mockCreateKChart).toHaveBeenCalledTimes(2);
    expect(svg.getState).toHaveBeenCalledTimes(1);
    expect(svg.destroy).toHaveBeenCalledTimes(1);
    expect(svg.getState.mock.invocationCallOrder[0]).toBeLessThan(svg.destroy.mock.invocationCallOrder[0]);
    expect(svg.destroy.mock.invocationCallOrder[0]).toBeLessThan(mockCreateKChart.mock.invocationCallOrder[1]);
    expect(createCanvasLineSeries).toHaveBeenCalledWith(expect.objectContaining({ selector }));
    expect(mockCreateKChart.mock.calls[1][0].legend?.hiddenSeries).toEqual([selector]);
    expect(controllers[1].getState().hiddenSeries).toEqual(new Set([selector]));
    expect(controllers[1].render).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('kchart-panel')).toHaveAttribute('data-renderer', 'canvas');
  });

  it.each(['area', 'scatter'] as const)(
    'restores individual legend entries when Line changes to %s',
    async (chartType) => {
      const props = panelProps();
      const rerender = await renderPanel(props);
      const selector = mockCreateKChart.mock.calls[0][0].series[0].selector;
      controllers[0].getState().hiddenSeries.add(selector);

      await rerender({ options: { ...props.options, chartType } });

      expect(mockCreateKChart).toHaveBeenCalledTimes(2);
      expect(controllers[0].destroy).toHaveBeenCalledTimes(1);
      expect(controllers[1].render).toHaveBeenCalledTimes(1);
      expect(mockCreateKChart.mock.calls[1][0].legend?.hiddenSeries).toEqual([selector]);
      expect(screen.getByTestId('kchart-panel')).toHaveAttribute('data-chart-type', chartType);
    }
  );

  it('does not hide a differently mapped metric that reuses the same selector and display name', async () => {
    const props = panelProps();
    const options = { ...props.options, yField: 'Requests' };
    const data = panelDataWithFields([
      { name: 'Requests', values: [10, 20], config: { displayName: 'Total' } },
      { name: 'Errors', values: [2, 4], config: { displayName: 'Total' } },
    ]);
    const rerender = await renderPanel({ ...props, options, data });
    const [initial] = mockCreateKChart.mock.calls[0][0].series;
    controllers[0].getState().hiddenSeries.add(initial.selector);

    await rerender({ options: { ...options, chartType: 'area', yField: 'Errors' } });

    expect(mockCreateKChart).toHaveBeenCalledTimes(2);
    const [config] = mockCreateKChart.mock.calls[1];
    expect(config.series[0]).toMatchObject({ selector: initial.selector, displayName: initial.displayName });
    expect(config.legend?.hiddenSeries).toEqual([]);
    expect(controllers[1].getState().hiddenSeries).toEqual(new Set());
  });

  it.each(['line', 'column', 'candlestick'] as const)(
    'restores %s legend entries across light and dark theme changes and destroys each controller once',
    async (chartType) => {
      const props = panelProps();
      const options = { ...props.options, chartType, renderer: 'canvas' as const };
      const data = ohlcPanelData();
      const light = createTheme({ colors: { mode: 'light' } });
      const dark = createTheme({ colors: { mode: 'dark' } });
      mockUseTheme2.mockReturnValue(light);
      const panel = () => <KChartPanel {...props} options={options} data={data} />;
      const view = render(panel());
      await act(async () => {});
      const [initial] = mockCreateKChart.mock.calls[0];
      const { selector } = initial.series[0];
      controllers[0].getState().hiddenSeries.add(selector);

      for (const theme of [dark, light]) {
        mockUseTheme2.mockReturnValue(theme);
        await act(async () => view.rerender(panel()));
      }

      expect(mockCreateKChart).toHaveBeenCalledTimes(3);
      const [, [darkConfig], [lightConfig]] = mockCreateKChart.mock.calls;
      expect(darkConfig).toMatchObject({ className: 'kchart-theme-dark', legend: { hiddenSeries: [selector] } });
      expect(lightConfig).toMatchObject({ className: 'kchart-theme-light', legend: { hiddenSeries: [selector] } });
      expect(controllers[2].destroy).not.toHaveBeenCalled();
      view.unmount();
      for (const controller of controllers) {
        expect(controller.destroy).toHaveBeenCalledTimes(1);
      }
    }
  );

  it.each([
    ['line', 'column'],
    ['column', 'line'],
    ['column', 'candlestick'],
    ['candlestick', 'line'],
  ] as const)('does not migrate %s visibility to %s', async (from, to) => {
    const props = panelProps();
    const data = ohlcPanelData();
    const rerender = await renderPanel({ ...props, options: { ...props.options, chartType: from }, data });
    const { selector } = mockCreateKChart.mock.calls[0][0].series[0];
    controllers[0].getState().hiddenSeries.add(selector);

    await rerender({ options: { ...props.options, chartType: to } });

    expect(mockCreateKChart).toHaveBeenCalledTimes(2);
    expect(mockCreateKChart.mock.calls[1][0].legend?.hiddenSeries).toEqual([]);
  });

  it('cleans up each Strict Mode controller and does not leak visibility across panel mounts', async () => {
    const props = panelProps();
    const view = render(
      <React.StrictMode>
        <KChartPanel {...props} />
      </React.StrictMode>
    );
    await act(async () => {});
    expect(mockCreateKChart).toHaveBeenCalledTimes(2);
    const [replayed, active] = controllers;
    expect(replayed.destroy).toHaveBeenCalledTimes(1);
    expect(active.destroy).not.toHaveBeenCalled();
    active.getState().hiddenSeries.add(mockCreateKChart.mock.calls[1][0].series[0].selector);

    view.unmount();
    expect(replayed.destroy).toHaveBeenCalledTimes(1);
    expect(active.destroy).toHaveBeenCalledTimes(1);
    await renderPanel(props);
    expect(mockCreateKChart).toHaveBeenCalledTimes(3);
    expect(mockCreateKChart.mock.calls[2][0].legend?.hiddenSeries).toEqual([]);
  });

  it('recreates candlesticks with the correct Close field after reordering fields with the same display name', async () => {
    const values = { Open: [100, 110], High: [130, 140], Low: [90, 95], Close: [120, 105] };
    const ohlcData = (order: Array<keyof typeof values>) =>
      panelDataWithFields(order.map((name) => ({ name, values: values[name], config: { displayName: 'Price' } })));
    const props = panelProps();
    const rerender = await renderPanel({
      ...props,
      options: {
        ...props.options,
        chartType: 'candlestick',
        renderer: 'canvas',
        openField: 'Open',
        highField: 'High',
        lowField: 'Low',
        closeField: 'Close',
      },
      data: ohlcData(['Open', 'High', 'Low', 'Close']),
    });
    const buildCandlesticks = jest.mocked(createCanvasCandlestickSeries<KChartPanelPoint>);
    expect(buildCandlesticks).toHaveBeenCalledTimes(1);
    const [{ closeField: initialCloseField }] = buildCandlesticks.mock.calls[0];
    expect(mockCreateKChart.mock.calls[0][0].data.map((point) => point[initialCloseField])).toEqual(values.Close);

    await rerender({ data: ohlcData(['Close', 'High', 'Low', 'Open']) });

    expect(mockCreateKChart).toHaveBeenCalledTimes(2);
    expect(controllers[0].destroy).toHaveBeenCalledTimes(1);
    expect(controllers[1].render).toHaveBeenCalledTimes(1);
    expect(buildCandlesticks).toHaveBeenCalledTimes(2);
    const [{ openField, closeField }] = buildCandlesticks.mock.calls[1];
    const [{ data }] = mockCreateKChart.mock.calls[1];
    expect(closeField).not.toBe(initialCloseField);
    expect(data.map((point) => point[closeField])).toEqual(values.Close);
    expect(data.map((point) => point[openField])).toEqual(values.Open);
  });

  it.each([
    { method: 'updateAxes', phase: 'update', changes: { timeRange: timeRange(5_000) } },
    { method: 'resize', phase: 'resize', changes: { width: 880 } },
  ] as const)('recovers from $method failing when Retry is clicked', async ({ method, phase, changes }) => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const rerender = await renderPanel();
    const [controller] = controllers;
    const failure = new Error('Chart operation failed');
    controller[method].mockImplementationOnce(() => {
      throw failure;
    });

    await rerender(changes);

    expect(controller[method]).toHaveBeenCalledTimes(1);
    expect(controller.destroy).toHaveBeenCalledTimes(1);
    expect(mockCreateKChart).toHaveBeenCalledTimes(1);
    const error = screen.getByTestId('kchart-runtime-error');
    expect(within(error).getByRole('heading', { name: `KChart ${phase} error` })).toBeInTheDocument();
    expect(log).toHaveBeenCalledWith(
      '[KChart Panel] rendering failure',
      expect.objectContaining({ phase, renderer: 'svg', error: failure })
    );

    await act(async () => {
      fireEvent.click(within(error).getByRole('button', { name: 'Retry' }));
    });

    expect(mockCreateKChart).toHaveBeenCalledTimes(2);
    expect(controllers[1].render).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('kchart-runtime-error')).not.toBeInTheDocument();
  });

  it.each(['data', 'time range'] as const)(
    'retries after an SVG axis update fails when the next refresh changes only the %s',
    async (refresh) => {
      jest.spyOn(console, 'error').mockImplementation(() => {});
      const rerender = await renderPanel();
      const [controller] = controllers;
      controller.updateAxes.mockImplementationOnce(() => {
        throw new Error('Axis update failed');
      });
      const failedRange = timeRange(5_000);

      await rerender({ timeRange: failedRange });

      expect(controller.updateAxes).toHaveBeenCalledTimes(1);
      expect(controller.destroy).toHaveBeenCalledTimes(1);
      expect(mockCreateKChart).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('kchart-runtime-error')).toBeInTheDocument();

      const nextRange = refresh === 'data' ? failedRange : timeRange(10_000);
      await rerender(
        refresh === 'data' ? { timeRange: nextRange, data: panelData([10, 40]) } : { timeRange: nextRange }
      );

      expect(mockCreateKChart).toHaveBeenCalledTimes(2);
      expect(controllers[1].render).toHaveBeenCalledTimes(1);
      const [config] = mockCreateKChart.mock.calls[1];
      expect(config.axes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ placement: 'bottom', min: nextRange.from.toDate(), max: nextRange.to.toDate() }),
        ])
      );
      expect(config.data[1]).toMatchObject({ __metric_0: refresh === 'data' ? 40 : 20 });
      expect(screen.getByTestId('kchart-panel')).toHaveAttribute('data-renderer', 'svg');
      expect(screen.queryByTestId('kchart-runtime-error')).not.toBeInTheDocument();
    }
  );

  it.each([
    { segmentIndex: 0, labelMode: 'raw' },
    { segmentIndex: 1, labelMode: 'raw' },
    { segmentIndex: 2, labelMode: 'raw' },
    { segmentIndex: 1, labelMode: 'escaped' },
    { segmentIndex: 2, labelMode: 'unknown' },
  ])(
    'handles grouped column $segmentIndex when the renderer label is $labelMode',
    async ({ segmentIndex, labelMode }) => {
      if (labelMode !== 'raw') {
        const createGroupedColumnSeries = svgBar.createGroupedColumnSeries;
        const entities: Record<string, string> = {
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#039;',
        };
        jest.spyOn(svgBar, 'createGroupedColumnSeries').mockImplementationOnce((configuration) =>
          createGroupedColumnSeries({
            ...configuration,
            segments: configuration.segments.map((segment, index) => ({
              ...segment,
              label:
                labelMode === 'escaped'
                  ? segment.label?.replace(/[&<>"']/g, (char) => entities[char])
                  : index === segmentIndex
                    ? '<img src=x>'
                    : segment.label,
            })),
          })
        );
      }

      const props = panelProps();
      const duplicateName = `Reads <img src=x> & "writes" 'total' &lt;literal&gt;`;
      // This name starts with the full HTML prefix the previous fallback matched for column 0.
      const displayNames = [duplicateName, duplicateName, `${duplicateName}\u20630</strong><br/>suffix`];
      const data = panelDataWithFields(
        displayNames.map((displayName, index) => ({
          name: `Field ${index}`,
          values: [10 * (index + 1), 1],
          config: { displayName, decimals: index, links: [{ title: 'Details', url: `/details/${index}` }] },
        }))
      );
      await renderPanel({ ...props, data, options: { ...props.options, chartType: 'column' } });
      const [config] = mockCreateKChart.mock.calls[0];
      const [series] = config.series;
      const selection = { style: jest.fn().mockReturnThis(), filter: jest.fn().mockReturnThis() };
      const group = { selectAll: () => selection } as unknown as KChartSeriesTooltipContext['seriesGroup'];
      const size = { width: 100, height: 100 };
      const context: KChartSeriesTooltipContext<KChartPanelPoint> = {
        svg: {} as KChartSeriesTooltipContext['svg'],
        rootGroup: group,
        plotGroup: group,
        seriesGroup: group,
        overlayGroup: group,
        getCanvas: jest.fn(),
        getWebglCanvas: jest.fn(),
        data: [config.data[0]],
        scales: [
          { field: '__x', type: 'time', placement: 'bottom', scale: () => 50 },
          { field: '__metric_0', type: 'number', placement: 'left', scale: (value: number) => 100 - value },
        ],
        size,
        plotSize: size,
        margin: { top: 0, right: 0, bottom: 0, left: 0 },
        color: 'blue',
        seriesIndex: 0,
        mouseX: [24, 50, 76][segmentIndex],
        mouseY: 95,
      };
      let hit: KChartSeriesTooltipResult<KChartPanelPoint> | null | undefined;
      if (labelMode === 'unknown') {
        await act(async () => {
          series.tooltip?.({ ...context, mouseX: 24 });
        });
        expect(screen.getByRole('link', { name: /Open data link/ })).toHaveAttribute('href', '/details/0');
      }
      await act(async () => {
        hit = series.tooltip?.(context);
      });

      if (labelMode === 'unknown') {
        expect(hit).toBeUndefined();
        expect(screen.queryByTestId('kchart-data-links')).not.toBeInTheDocument();
        await act(async () => {
          series.tooltip?.({ ...context, mouseX: 24 });
        });
        expect(screen.getByRole('link', { name: /Open data link/ })).toHaveAttribute('href', '/details/0');
        return;
      }

      const tooltip = document.createElement('div');
      tooltip.innerHTML = hit?.html ?? '';
      expect(tooltip.querySelector('strong')?.textContent).toBe(displayNames[segmentIndex]);
      expect(tooltip.querySelector('img')).toBeNull();
      expect(tooltip.textContent).toContain('x: 2026-01-01 00:00:10');
      expect(tooltip.textContent).toContain(`y: ${(10 * (segmentIndex + 1)).toFixed(segmentIndex)}`);
      expect(screen.getByRole('link', { name: /Open data link/ })).toHaveAttribute('href', `/details/${segmentIndex}`);
    }
  );

  it('formats the keyboard Column tooltip and Data Link for the field read by KChart', async () => {
    const props = panelProps();
    const data = panelDataWithFields([
      { name: 'Requests', values: [10, 20], config: { decimals: 1, links: [{ title: 'Details', url: '/requests' }] } },
      { name: 'Values', values: [99, 100], config: { decimals: 3, links: [{ title: 'Details', url: '/values' }] } },
    ]);
    await renderPanel({ ...props, data, options: { ...props.options, chartType: 'column' } });
    const [config] = mockCreateKChart.mock.calls[0];
    const [series] = config.series;
    expect(series.yField).toBe('__metric_0');
    const point = config.data[0];
    let html: string | undefined;
    await act(async () => {
      html = config.tooltip?.formatter?.({ data: point, series, x: point.__x, y: point.__metric_0, color: 'blue' });
    });

    expect(html).toContain('>Requests</strong>');
    expect(html).toContain('y: 10.0');
    expect(screen.getByRole('link', { name: /Open data link/ })).toHaveAttribute('href', '/requests');
  });

  it('formats an external tooltip without creating or replacing the local Data Link target', async () => {
    const props = panelProps();
    const data = panelDataWithFields([
      { name: 'Requests', values: [10, 20], config: { links: [{ title: 'Details', url: '/requests' }] } },
      { name: 'Errors', values: [1, 2], config: { links: [{ title: 'Details', url: '/errors' }] } },
    ]);
    await renderPanel({ ...props, data });
    const [config] = mockCreateKChart.mock.calls[0];
    const [requests, errors] = config.series;
    const point = config.data[0];
    const format = (series: typeof requests, source?: 'external') =>
      config.tooltip?.formatter?.({
        data: point,
        series,
        x: point.__x,
        y: point[series.yField ?? '__metric_0'],
        color: 'blue',
        source,
      });

    expect(format(errors, 'external')).toContain('>Errors</strong>');
    expect(screen.queryByTestId('kchart-data-links')).not.toBeInTheDocument();
    await act(async () => {
      format(requests);
    });
    const link = screen.getByRole('link', { name: /Open data link.*Requests/ });
    expect(link).toHaveAttribute('href', '/requests');
    expect(format(errors, 'external')).toContain('y: 1');
    expect(link).toHaveAttribute('href', '/requests');
    expect(screen.queryByRole('link', { name: /Open data link.*Errors/ })).not.toBeInTheDocument();
  });

  it('uses the refreshed field links when the original chart formatter receives a new point', async () => {
    const linkConfig = (url: string): FieldConfigSource => ({
      defaults: { links: [{ title: 'Details', url }] },
      overrides: [],
    });
    const rerender = await renderPanel();
    const [controller] = controllers;
    const [config] = mockCreateKChart.mock.calls[0];
    const series = config.series[0];
    const hover = (point: KChartPanelPoint) =>
      act(async () => {
        config.tooltip?.formatter?.({ data: point, series, x: point.__x, y: point.__metric_0, color: 'blue' });
      });

    await hover(config.data[1]);
    expect(screen.queryByTestId('kchart-data-links')).not.toBeInTheDocument();

    const fieldConfig = linkConfig('/details/requests');
    await rerender({ fieldConfig, data: panelData([10, 40], fieldConfig.defaults) });

    expect(mockCreateKChart).toHaveBeenCalledTimes(1);
    expect(controller.updateData).toHaveBeenCalledTimes(1);
    const [points] = controller.updateData.mock.calls[0];
    await hover(points[1]);

    expect(screen.getByRole('link', { name: /Open data link.*Requests/ })).toHaveAttribute('href', '/details/requests');
  });
});
