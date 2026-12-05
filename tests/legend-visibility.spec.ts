import { randomUUID } from 'node:crypto';
import { expect, test } from '@grafana/plugin-e2e';

test('keeps a line hidden when a Grafana refresh changes its threshold color', async ({
  gotoPanelEditPage,
  page,
  readProvisionedDashboard,
  request,
}) => {
  const provisioned = (await readProvisionedDashboard({
    fileName: 'dashboard.json',
  })) as typeof import('../provisioning/dashboards/dashboard.json');
  const linePanel = provisioned.panels.find((panel) => panel.id === 1);
  const target = linePanel?.targets[0];
  if (!linePanel || !target) {
    throw new Error('The provisioned SVG line panel needs a TestData target.');
  }

  const initialColor = '#1f78c1';
  const refreshedColor = '#e02f44';
  const csvContent = (lastRequestCount: number) =>
    [
      'Time,Requests,Errors',
      '2021-01-01 00:00:00,20,15',
      '2021-01-01 01:00:00,30,45',
      `2021-01-01 02:00:00,${lastRequestCount},32`,
    ].join('\n');
  const initialCsv = csvContent(35);
  const uid = `kchart-legend-${randomUUID().slice(0, 12)}`;
  const dashboard = {
    uid,
    title: `KChart legend visibility ${uid}`,
    time: provisioned.time,
    schemaVersion: provisioned.schemaVersion,
    panels: [
      {
        ...linePanel,
        options: { ...linePanel.options, showThresholds: false },
        fieldConfig: {
          defaults: {
            min: 0,
            max: 100,
            color: { mode: 'thresholds', seriesBy: 'last' },
            thresholds: {
              mode: 'absolute',
              steps: [
                { value: null, color: initialColor },
                { value: 60, color: refreshedColor },
              ],
            },
          },
          overrides: [],
        },
        targets: [
          { datasource: target.datasource, refId: target.refId, scenarioId: 'csv_content', csvContent: initialCsv },
        ],
      },
    ],
  };
  const creation = await request.post('/api/dashboards/db', { data: { dashboard, overwrite: false } });
  expect(creation.ok(), await creation.text()).toBe(true);

  try {
    const editor = await gotoPanelEditPage({ dashboard, id: String(linePanel.id) });
    const chart = editor.panel.locator.getByTestId('kchart-panel');
    const requests = chart.getByRole('button', { name: 'Requests', exact: true });
    const errors = chart.getByRole('button', { name: 'Errors', exact: true });
    const requestsPath = chart.locator('path.kchart-grafana-series-0');
    const errorsPath = chart.locator('path.kchart-grafana-series-1');
    // The check is transparent while hidden, so read the color KChart binds to the legend item.
    const legendDatum = () =>
      requests.evaluate((node) => (node as SVGElement & { __data__: { selector: string; color: string } }).__data__);

    await expect(chart).toHaveAttribute('data-renderer', 'svg');
    await expect(requests).toHaveAttribute('aria-pressed', 'true');
    await expect(requestsPath).toHaveCSS('stroke', 'rgb(31, 120, 193)');
    await expect(errorsPath).toBeVisible();
    const originalSvg = await chart.locator('svg.kchart-svg').elementHandle();

    await requests.click();
    await expect(requests).toHaveAttribute('aria-pressed', 'false');
    await expect(requestsPath).toHaveCount(0);
    const initialLegend = await legendDatum();
    expect(initialLegend).toMatchObject({ selector: 'kchart-grafana-series-0', color: initialColor });

    // Change one TestData cell in the outgoing query. Grafana still serves and processes the real response.
    await page.route(/\/api\/ds\/query(?:\?|$)/, async (route) => {
      const body = route.request().postDataJSON() as { queries?: Array<{ csvContent?: string }> } | null;
      if (!body?.queries?.some((query) => query.csvContent === initialCsv)) {
        await route.continue();
        return;
      }
      await route.continue({
        postData: {
          ...body,
          queries: body.queries.map((query) =>
            query.csvContent === initialCsv ? { ...query, csvContent: csvContent(85) } : query
          ),
        },
      });
    });

    const response = await editor.refreshPanel({ timeout: 10_000 });
    expect(response.ok()).toBe(true);
    const result = await response.json();
    expect(result.results[target.refId].frames[0].data.values[1]).toEqual([20, 30, 85]);

    await expect.poll(legendDatum).toMatchObject({ selector: initialLegend.selector, color: refreshedColor });
    expect(await originalSvg.evaluate((node) => node.isConnected)).toBe(true);
    await expect(requests).toHaveAttribute('aria-pressed', 'false');
    await expect(requestsPath).toHaveCount(0);
    await expect(errors).toHaveAttribute('aria-pressed', 'true');
    await expect(errorsPath).toBeVisible();

    await requests.click();
    await expect(requests).toHaveAttribute('aria-pressed', 'true');
    await expect(requestsPath).toBeVisible();
    await expect(requestsPath).toHaveCSS('stroke', 'rgb(224, 47, 68)');
    await expect(errorsPath).toBeVisible();

    await test.step('restore visibility after renderer and chart type changes', async () => {
      await requests.click();
      await expect(requests).toHaveAttribute('aria-pressed', 'false');

      const panelOptions = editor.getCustomOptions('KChart Panel');
      await panelOptions.getSelect('Renderer').selectOption('Canvas');
      await expect(chart).toHaveAttribute('data-renderer', 'canvas');
      expect(await originalSvg.evaluate((node) => node.isConnected)).toBe(false);
      await expect(requests).toHaveAttribute('aria-pressed', 'false');
      await expect(errors).toHaveAttribute('aria-pressed', 'true');
      await expect(chart.locator('canvas')).toHaveCount(1);

      await errors.click();
      await expect(chart.locator('canvas')).toHaveCount(0);
      await panelOptions.getSelect('Renderer').selectOption('WebGL');
      await expect(chart).toHaveAttribute('data-renderer', 'webgl');
      await expect(requests).toHaveAttribute('aria-pressed', 'false');
      await expect(errors).toHaveAttribute('aria-pressed', 'false');
      await expect(chart.locator('canvas')).toHaveCount(0);
      await errors.click();
      await expect(chart.locator('canvas.kchart-webgl-canvas-kchart-grafana-series-1')).toHaveCount(1);

      await panelOptions.getSelect('Chart type').selectOption('Area');
      await expect(chart).toHaveAttribute('data-chart-type', 'area');
      await expect(requests).toHaveAttribute('aria-pressed', 'false');
      await expect(requestsPath).toHaveCount(0);
      await expect(errorsPath).toBeVisible();
    });
  } finally {
    await request.delete(`/api/dashboards/uid/${uid}`);
  }
});
