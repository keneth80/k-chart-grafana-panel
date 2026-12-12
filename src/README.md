# KChart Panel

KChart Panel brings the hybrid rendering pipeline from
[`@keneth80/k-chart`](https://github.com/keneth80/k-chart) to Grafana dashboards.
The same query can be rendered as Line, Column, Area, Scatter, or Candlestick.
Line and Scatter support SVG, Canvas, and WebGL renderer selection.

KChart Panel requires Grafana 12.3 or later and a query that returns numeric
fields.

## Chart types

| Chart type  | Renderer           | Data requirement                                        |
| ----------- | ------------------ | ------------------------------------------------------- |
| Line        | SVG, Canvas, WebGL | One or more numeric fields                              |
| Column      | SVG                | One or more numeric fields                              |
| Area        | SVG                | One or more numeric fields                              |
| Scatter     | SVG, Canvas, WebGL | One or more numeric fields                              |
| Candlestick | Canvas             | Numeric Open, High, Low, and Close fields               |

Candlestick field matching is case-insensitive and accepts `시가`, `고가`,
`저가`, and `종가` as aliases for Open, High, Low, and Close. Use the
**Open field**, **High field**, **Low field**, and **Close field** selectors to
map fields with other names.

## Data mapping

- The first Grafana time field becomes the horizontal time axis.
- Every numeric field becomes a KChart metric series. Line, Area, and Scatter
  expose individual legend toggles; grouped Column uses one legend group.
- Multiple query frames are merged by timestamp.
- Grafana display names, units, decimals, Min/Max, colors, and thresholds are
  preserved.
- Frames without a time field use their row index as the horizontal axis.
- Null values can be skipped or replaced with zero.
- **X field** and **Y field** can override the automatic field selection.
- **Series field** splits long-format `X / Series / Y` rows into a separate
  series per category. If several query frames contain the same category,
  frame names distinguish their series.

Clear a field selector to restore automatic mapping. The panel does not mutate
Grafana data frames.

## Panel options

- **Chart type**: Line (default), Column, Area, Scatter, or Candlestick
- **Renderer**: SVG, Canvas, or WebGL for Line and Scatter
- **X field**, **Y field**, and optional categorical **Series field**
- **Open field**, **High field**, **Low field**, and **Close field** overrides for Candlestick
- **Show legend**, **Show grid**, and **Show tooltip**
- Optional **X-axis title** and **Y-axis title**. **X-axis format** offers
  Auto, Time, Date, Date and time, and Number. Time labels use the active
  dashboard timezone.
- **Show threshold lines** converts Grafana thresholds into KChart guide lines
- **Drag to zoom time range** updates the dashboard time range when you drag
  across a time-axis chart. It is off by default.
- **Smooth SVG line** for SVG Line and Area charts
- **Animate updates**
- **Line width** for Line and Area charts
- **Null values**: skip invalid values or replace with zero

### Legend values

For Line charts with a time axis, use **Legend values** to choose one or more
columns: **Last non-null** (the most recent valid value), **Max** (the highest
valid value), and **Mean** (the arithmetic average of valid values). Leave the
setting empty to keep the existing legend list. Selecting any value displays a
sortable table that retains the series visibility toggles.

Values are calculated per series from the data returned for the panel's query
range, before KChart downsampling, duplicate timestamp merging, or replacing
nulls with zero. Null and other invalid samples are ignored.

### Shared crosshair and tooltip

The dashboard's **Graph tooltip** setting synchronizes time-axis cursors between
KChart and other panels such as Grafana's Time series. **Shared crosshair** shows
the remote time as a vertical line. **Shared tooltip** also displays KChart's
tooltip for the nearest visible point when **Show tooltip** is enabled.

Shared tooltips are read-only and do not set a Data Link target. Moving the
pointer into KChart restores normal local hover behavior. Non-time axes do not
participate.

### Downsampling

Turn on **Enable downsampling** for dense Line or Area charts. It is off by
default. Choose **Auto (recommended)** to use pixel-column min/max on compatible
data and fall back to LTTB, **Pixel min/max** to preserve local extrema, or
**LTTB** to preserve the overall shape within a sample budget. **Points per pixel**
sets the density at which pixel-column downsampling starts for Auto and Pixel
min/max (default: 4).

Existing dashboards with downsampling enabled but no saved strategy keep
**LTTB**. Newly configured panels default to **Auto** when downsampling is enabled.

## Runtime states

The panel distinguishes initial loading, streaming without data, query errors,
invalid field mappings, empty numeric data, and renderer failures. Runtime
errors keep the chart surface mounted and provide a **Retry** action.

WebGL Line and Scatter automatically fall back to Canvas when WebGL is
unavailable, throws during rendering, fails during update/resize, or emits a
`webglcontextlost` event. Each series canvas and committed shader program is
validated and monitored rather than assuming one healthy surface represents
the whole chart. The panel displays the active fallback renderer. Errors from
asynchronous workers that KChart handles internally are not surfaced by the panel.

## Field styles and data links

The panel uses one shared Y-axis. Use compatible units across visible numeric
fields; mixed units display a warning. Grafana Unit and Decimals format Y-axis
ticks and every chart tooltip, while Min/Max define the shared axis domain.
Fixed, threshold, gradient, and continuous color modes are supported for Line,
Area, Scatter, and Column. Candlestick keeps its up/down colors. In long-format
data, category series inherit the mapped Y field configuration; Grafana field
overrides cannot target individual category values.

Configure Data Links in Grafana's **Field** options. Hover a chart point to
show the panel's link trigger. The link supplier receives the original row
index, so `${__value.raw}`, `${__field.name}`, `${__from}`, `${__to}`, and
dashboard variables such as `${service}` are interpolated by Grafana. One link
opens directly; multiple links use Grafana's standard context menu.
Keep **Show tooltip** enabled so the chart can identify the source point for
the link. When **Null values** is set to **Replace with zero**, data links still
use the original source-row value.

For live examples and the underlying chart API, visit the
[KChart Playground](https://k-chart-playground.vercel.app/).

Maps, Three.js, CesiumJS, annotations, alert-state overlays, and Grafana field
actions are outside the current panel scope.
