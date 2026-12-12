import { randomUUID } from 'node:crypto';
import { expect, test } from '@grafana/plugin-e2e';

test('summarizes raw line values and updates a hidden series on Grafana refresh', async ({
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

  const timestamps = [
    '2021-01-01T00:00:00Z',
    '2021-01-01T01:00:00Z',
    '2021-01-01T01:00:00Z',
    '2021-01-01T02:00:00Z',
    '2021-01-01T03:00:00Z',
  ];
  const initialRequests = [20, 90, 30, 40, null];
  const refreshedRequests = [10, 50, 20, 60, null];
  const errorValues = [15, 35, 35, 55, 70];
  const csvContent = (requests: Array<number | null>) =>
    [
      'Time,Requests,Errors',
      ...timestamps.map((timestamp, index) => `${timestamp},${requests[index] ?? ''},${errorValues[index]}`),
    ].join('\n');
  const initialCsv = csvContent(initialRequests);
  const uid = `kchart-legend-summary-${randomUUID().slice(0, 12)}`;
  const dashboard = {
    uid,
    title: `KChart legend summary ${uid}`,
    time: provisioned.time,
    schemaVersion: provisioned.schemaVersion,
    panels: [
      {
        ...linePanel,
        options: {
          ...linePanel.options,
          showLegend: true,
          showThresholds: false,
        },
        fieldConfig: { defaults: { decimals: 0 }, overrides: [] },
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
    const panel = editor.panel.locator;
    const table = panel.getByTestId('kchart-legend-summary').getByRole('table', { name: 'Series statistics' });
    const seriesRow = (name: string) => table.getByRole('row').filter({ has: page.getByText(name, { exact: true }) });
    const stats = (name: string) => seriesRow(name).getByRole('cell');
    const requests = seriesRow('Requests').getByRole('button');
    const errors = seriesRow('Errors').getByRole('button');
    const seriesButtons = table.getByRole('button', { name: /^(Requests|Errors)$/ });
    const maxHeader = table.getByRole('columnheader', { name: 'Max', exact: true });
    const sortByMax = maxHeader.getByRole('button');
    const chart = panel.getByTestId('kchart-panel');
    const svg = chart.locator('svg.kchart-svg');
    const requestsPath = chart.locator('path.kchart-grafana-series-0');
    const errorsPath = chart.locator('path.kchart-grafana-series-1');

    await expect(chart.getByRole('button', { name: 'Requests', exact: true })).toBeVisible();
    await expect(table).toHaveCount(0);
    const legendValues = editor.getCustomOptions('KChart Panel').getMultiSelect('Legend values');
    for (const value of ['Last non-null', 'Max', 'Mean']) {
      await legendValues.selectOptions([value], { timeout: 5_000 });
      await page.keyboard.press('Escape');
    }

    await expect(table).toBeVisible();
    for (const label of ['Last non-null', 'Max', 'Mean']) {
      await expect(table.getByRole('columnheader', { name: label, exact: true })).toBeVisible();
    }
    // The line overwrites 90 with 30 at the same timestamp, but both values count in the summary.
    await expect(stats('Requests')).toHaveText(['40', '90', '45']);
    await expect(stats('Errors')).toHaveText(['70', '70', '42']);
    await expect(chart).toHaveAttribute('data-renderer', 'svg');
    await expect(requestsPath).toBeVisible();
    await expect(errorsPath).toBeVisible();
    const plotBounds = await chart.boundingBox();
    const summaryBounds = await panel.getByTestId('kchart-legend-summary').boundingBox();
    expect(plotBounds).not.toBeNull();
    expect(summaryBounds).not.toBeNull();
    expect(summaryBounds!.y).toBeGreaterThanOrEqual(plotBounds!.y + plotBounds!.height - 1);
    const originalSvg = await svg.elementHandle();

    await sortByMax.click();
    await expect(maxHeader).toHaveAttribute('aria-sort', 'descending');
    await expect(seriesButtons).toHaveText(['Requests', 'Errors']);
    await expect(requests).toHaveAttribute('aria-pressed', 'true');
    await requests.click();
    await expect(requests).toHaveAttribute('aria-pressed', 'false');
    await expect(requestsPath).toHaveCount(0);

    // Send updated fixture data in the query; Grafana still executes TestData and returns the response.
    const refreshedCsv = csvContent(refreshedRequests);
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
            query.csvContent === initialCsv ? { ...query, csvContent: refreshedCsv } : query
          ),
        },
      });
    });

    const response = await editor.refreshPanel({ timeout: 10_000 });
    expect(response.ok(), await response.text()).toBe(true);
    const result = await response.json();
    expect(result.results[target.refId].frames[0].data.values.slice(1)).toEqual([refreshedRequests, errorValues]);

    await expect(stats('Requests')).toHaveText(['60', '60', '35']);
    await expect(stats('Errors')).toHaveText(['70', '70', '42']);
    await expect(maxHeader).toHaveAttribute('aria-sort', 'descending');
    await expect(seriesButtons).toHaveText(['Errors', 'Requests']);
    expect(await svg.evaluate((current, original) => current === original, originalSvg)).toBe(true);
    await expect(requests).toHaveAttribute('aria-pressed', 'false');
    await expect(requestsPath).toHaveCount(0);
    await expect(errors).toHaveAttribute('aria-pressed', 'true');
    await expect(errorsPath).toBeVisible();

    await sortByMax.click();
    await expect(maxHeader).toHaveAttribute('aria-sort', 'ascending');
    await expect(seriesButtons).toHaveText(['Requests', 'Errors']);
    await requests.click();
    await expect(requests).toHaveAttribute('aria-pressed', 'true');
    await expect(requestsPath).toBeVisible();
  } finally {
    await request.delete(`/api/dashboards/uid/${uid}`);
  }
});
