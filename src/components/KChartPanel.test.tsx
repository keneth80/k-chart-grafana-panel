import React from 'react';
import {
  applyFieldOverrides,
  createTheme,
  dateTime,
  EventBusSrv,
  FieldType,
  LoadingState,
  toDataFrame,
  type FieldConfig,
  type FieldConfigSource,
  type GrafanaTheme2,
  type PanelData,
  type PanelProps,
} from '@grafana/data';
import type { DataLinksContextMenuProps } from '@grafana/ui';
import type {
  KChartSeriesTooltipContext,
  KChartSeriesTooltipResult,
  KChartState,
} from '@keneth80/k-chart/core/contracts';
import { createKChart } from '@keneth80/k-chart/core/create-kchart';
import { createCanvasCandlestickSeries } from '@keneth80/k-chart/series/canvas-candlestick';
import { createCanvasLineSeries } from '@keneth80/k-chart/series/canvas-line';
import { createAreaSeries } from '@keneth80/k-chart/series/svg-area';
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
  LoadingPlaceholder: () => null,
  useStyles2: (getStyles: (theme: GrafanaTheme2) => unknown) => getStyles(testTheme),
  useTheme2: () => testTheme,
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

const panelDataWithFields = (fields: Array<{ name: string; values: number[]; config: FieldConfig }>): PanelData => ({
  state: LoadingState.Done,
  timeRange: timeRange(),
  series: applyFieldOverrides({
    data: [
      toDataFrame({
        refId: 'A',
        fields: [
          { name: 'Time', type: FieldType.time, values: [initialFrom + 10_000, initialFrom + 20_000] },
          // Grafana normally supplies the effective field config via its app-level editor registry.
          ...fields.map((field) => ({ ...field, type: FieldType.number })),
        ],
      }),
    ],
    fieldConfig: defaultFieldConfig,
    replaceVariables,
    theme: testTheme,
    timeZone: 'utc',
  }),
});

const panelData = (values = [10, 20], config: FieldConfig = {}): PanelData =>
  panelDataWithFields([{ name: 'Requests', values, config }]);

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
const makeController = () => {
  const hiddenSeries = new Set<string>();
  const controller = {
    render: jest.fn(),
    whenRenderComplete: jest.fn(),
    updateData: jest.fn(),
    updateAxes: jest.fn(),
    updateSeries: jest.fn(),
    resize: jest.fn(),
    destroy: jest.fn(),
    getState: jest.fn(() => ({ hiddenSeries }) as KChartState<KChartPanelPoint>),
  };
  for (const method of ['render', 'updateData', 'updateAxes', 'updateSeries', 'resize'] as const) {
    controller[method].mockReturnValue(controller);
  }
  return controller;
};

const controllers: Array<ReturnType<typeof makeController>> = [];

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
    controllers.length = 0;
    mockCreateKChart.mockImplementation(() => {
      const controller = makeController();
      controllers.push(controller);
      return controller;
    });
  });

  afterEach(() => jest.restoreAllMocks());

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

  it('snapshots visibility before destroying the SVG controller and renders a new Canvas controller', async () => {
    const props = panelProps();
    const rerender = await renderPanel(props);
    const [svg] = controllers;
    const selector = mockCreateKChart.mock.calls[0][0].series[0].selector;
    svg.getState().hiddenSeries.add(selector);
    svg.getState.mockClear();
    expect(createLineSeries).toHaveBeenCalledTimes(1);

    await rerender({ options: { ...props.options, renderer: 'canvas' } });

    expect(mockCreateKChart).toHaveBeenCalledTimes(2);
    expect(svg.getState).toHaveBeenCalledTimes(1);
    expect(svg.destroy).toHaveBeenCalledTimes(1);
    expect(svg.getState.mock.invocationCallOrder[0]).toBeLessThan(svg.destroy.mock.invocationCallOrder[0]);
    expect(svg.destroy.mock.invocationCallOrder[0]).toBeLessThan(mockCreateKChart.mock.invocationCallOrder[1]);
    expect(createCanvasLineSeries).toHaveBeenCalledWith(expect.objectContaining({ selector }));
    expect(controllers[1].render).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('kchart-panel')).toHaveAttribute('data-renderer', 'canvas');
  });

  it.todo('restores hidden series after SVG-to-Canvas recreation once KChart exposes a public legend visibility API');

  it('recreates the controller when the chart type changes', async () => {
    const props = panelProps();
    const rerender = await renderPanel(props);

    await rerender({ options: { ...props.options, chartType: 'area' } });

    expect(mockCreateKChart).toHaveBeenCalledTimes(2);
    expect(controllers[0].destroy).toHaveBeenCalledTimes(1);
    expect(controllers[1].render).toHaveBeenCalledTimes(1);
    expect(createAreaSeries).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('kchart-panel')).toHaveAttribute('data-chart-type', 'area');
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
