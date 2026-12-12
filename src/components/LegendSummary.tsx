import React, { memo, useMemo, useState } from 'react';
import type { GrafanaTheme2 } from '@grafana/data';
import { Icon, useStyles2 } from '@grafana/ui';
import { css } from '@emotion/css';
import type { KChartMetric } from '../kchart/dataFrame';
import { formatConfiguredValue } from '../kchart/fieldConfig';
import { legendStatisticOptions, type KChartLegendStatistic } from '../types';

export interface LegendSummaryRow {
  selector: string;
  metric: KChartMetric;
  color: string;
  statistics?: Partial<Record<KChartLegendStatistic, number>>;
}

interface Props {
  height: number;
  columns: readonly KChartLegendStatistic[];
  rows: readonly LegendSummaryRow[];
  hidden: ReadonlySet<string>;
  canToggle: boolean;
  onToggle: (selector: string) => void;
}

const getStyles = (theme: GrafanaTheme2) => ({
  region: css`
    position: absolute;
    inset: auto 0 0;
    box-sizing: border-box;
    overflow: auto;
    border-top: 1px solid ${theme.colors.border.weak};
    font-size: 12px;
    &:focus-visible {
      outline: 2px solid ${theme.colors.primary.border};
      outline-offset: -2px;
    }
  `,
  table: css`
    width: 100%;
    border-spacing: 0;
    th,
    td {
      height: 28px;
      padding: 0 8px;
      border-bottom: 1px solid ${theme.colors.border.weak};
      text-align: right;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    thead th {
      position: sticky;
      top: 0;
      background: ${theme.colors.background.primary};
      color: ${theme.colors.text.secondary};
      font-weight: 500;
    }
    th:first-child {
      width: 100%;
      text-align: left;
    }
    td {
      min-width: 60px;
    }
    button {
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    button:focus-visible {
      outline: 2px solid ${theme.colors.primary.border};
      outline-offset: -2px;
    }
  `,
  sortButton: css`
    display: inline-flex;
    min-height: 27px;
    align-items: center;
    gap: 4px;
    padding: 0;
  `,
  toggle: css`
    display: flex;
    max-width: min(230px, 45vw);
    min-height: 27px;
    align-items: center;
    gap: 6px;
    padding: 0;
    &:disabled {
      cursor: default;
    }
    &[aria-pressed='false'] {
      color: ${theme.colors.text.secondary};
      text-decoration: line-through;
    }
  `,
  seriesColor: css`
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
  `,
  seriesName: css`
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  `,
});

export const LegendSummary = memo(function LegendSummary({
  height,
  columns,
  rows,
  hidden,
  canToggle,
  onToggle,
}: Props) {
  const styles = useStyles2(getStyles);
  const [sort, setSort] = useState<{ column: KChartLegendStatistic; descending: boolean }>();
  const activeSort = sort && columns.includes(sort.column) ? sort : undefined;
  const sortedRows = useMemo(() => {
    if (!activeSort) {
      return rows;
    }
    return [...rows].sort((a, b) => {
      const left = a.statistics?.[activeSort.column];
      const right = b.statistics?.[activeSort.column];
      if (left === undefined || right === undefined) {
        return Number(left === undefined) - Number(right === undefined);
      }
      return activeSort.descending ? right - left : left - right;
    });
  }, [activeSort, rows]);

  return (
    <div
      className={styles.region}
      style={{ height }}
      data-testid="kchart-legend-summary"
      role="region"
      aria-label="Legend summary"
      tabIndex={0}
    >
      <table className={styles.table} aria-label="Series statistics">
        <thead>
          <tr>
            <th scope="col">Series</th>
            {legendStatisticOptions
              .filter(({ value }) => columns.includes(value))
              .map(({ value, label }) => {
                const direction =
                  activeSort?.column === value ? (activeSort.descending ? 'descending' : 'ascending') : undefined;
                return (
                  <th key={value} scope="col" aria-sort={direction}>
                    <button
                      type="button"
                      className={styles.sortButton}
                      onClick={() =>
                        setSort((previous) => ({
                          column: value,
                          descending: previous?.column === value ? !previous.descending : true,
                        }))
                      }
                    >
                      {label}
                      {direction && <Icon name={direction === 'descending' ? 'angle-down' : 'angle-up'} />}
                    </button>
                  </th>
                );
              })}
          </tr>
        </thead>
        <tbody>
          {sortedRows.map(({ selector, metric, color, statistics }) => (
            <tr key={selector}>
              <th scope="row">
                <button
                  type="button"
                  className={styles.toggle}
                  title={metric.displayName}
                  aria-pressed={canToggle ? !hidden.has(selector) : undefined}
                  disabled={!canToggle}
                  onClick={() => onToggle(selector)}
                >
                  <span aria-hidden="true" className={styles.seriesColor} style={{ backgroundColor: color }} />
                  <span className={styles.seriesName}>{metric.displayName}</span>
                </button>
              </th>
              {columns.map((column) => (
                <td key={column}>
                  {statistics?.[column] === undefined ? '\u2014' : formatConfiguredValue(metric, statistics[column])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
});
