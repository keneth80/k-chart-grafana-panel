import { DashboardCursorSync, DataHoverClearEvent, DataHoverEvent, type BusEvent, type EventBus } from '@grafana/data';
import type { KChartController, KChartState } from '@keneth80/k-chart/core/contracts';
import type { KChartPanelPoint } from './dataFrame';

type PlotState = Pick<KChartState<KChartPanelPoint>, 'margin' | 'plotSize' | 'scales' | 'size'>;
type TimeScale = { (time: Date): number; invert: (x: number) => Date };
type CursorController = Pick<KChartController<KChartPanelPoint>, 'getState' | 'showTooltipAtX' | 'hideTooltip'>;

export const isSharedCursorMode = (mode?: DashboardCursorSync) =>
  mode === DashboardCursorSync.Crosshair || mode === DashboardCursorSync.Tooltip;

const getTimeScale = ({ scales }: PlotState): TimeScale | undefined => {
  const scale = scales.find(({ type, field }) => type === 'time' && field === '__x')?.scale;
  return typeof scale === 'function' && typeof scale.invert === 'function' ? scale : undefined;
};

export function connectSharedCursor(
  chart: HTMLDivElement,
  line: HTMLDivElement,
  eventBus: EventBus,
  controller: CursorController,
  readMode: () => DashboardCursorSync | undefined
) {
  let frame: number | undefined;
  let pointer: Pick<PointerEvent, 'clientX' | 'clientY'> | undefined;
  let pointerInPlot = false;
  let ownsHover = false;
  let remoteHover: { time: number; origin?: EventBus } | undefined;
  let externalTooltipOpen = false;

  const publish = (event: BusEvent) => {
    event.origin = eventBus;
    eventBus.publish(event);
  };

  const cancelPendingHover = () => {
    if (frame !== undefined) {
      cancelAnimationFrame(frame);
      frame = undefined;
    }
    pointer = undefined;
  };

  const hideExternalTooltip = () => {
    if (externalTooltipOpen) {
      externalTooltipOpen = false;
      controller.hideTooltip();
    }
  };

  const hideRemoteFeedback = () => {
    line.hidden = true;
    hideExternalTooltip();
  };

  const resetIfDisabled = (mode = readMode()) => {
    if (isSharedCursorMode(mode)) {
      return false;
    }
    cancelPendingHover();
    pointerInPlot = false;
    ownsHover = false;
    remoteHover = undefined;
    hideRemoteFeedback();
    return true;
  };

  const refresh = () => {
    const mode = readMode();
    if (resetIfDisabled(mode)) {
      return;
    }
    if (!remoteHover) {
      hideRemoteFeedback();
      return;
    }
    const state = controller.getState();
    const { time } = remoteHover;
    const x = getTimeScale(state)?.(new Date(time));
    const { width, height } = state.plotSize;
    if (x === undefined || !Number.isFinite(x) || x < 0 || x > width || width <= 0 || height <= 0) {
      hideRemoteFeedback();
      return;
    }
    line.style.left = `${state.margin.left + x}px`;
    line.style.top = `${state.margin.top}px`;
    line.style.height = `${height}px`;
    line.hidden = false;
    if (mode === DashboardCursorSync.Tooltip && controller.showTooltipAtX(time)) {
      externalTooltipOpen = true;
    } else {
      hideExternalTooltip();
    }
  };

  const clearLocalHover = () => {
    pointerInPlot = false;
    if (!resetIfDisabled() && ownsHover) {
      ownsHover = false;
      publish(new DataHoverClearEvent());
    }
  };

  const flush = () => {
    frame = undefined;
    const position = pointer;
    pointer = undefined;
    if (!position || resetIfDisabled()) {
      return;
    }
    const state = controller.getState();
    const { width, height } = state.plotSize;
    const rect = chart.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || width <= 0 || height <= 0) {
      clearLocalHover();
      return;
    }
    const x = ((position.clientX - rect.left) * state.size.width) / rect.width - state.margin.left;
    const y = ((position.clientY - rect.top) * state.size.height) / rect.height - state.margin.top;
    if (x < 0 || x > width || y < 0 || y > height) {
      clearLocalHover();
      return;
    }
    const time = getTimeScale(state)?.invert(x).valueOf();
    if (time === undefined || !Number.isFinite(time)) {
      clearLocalHover();
      return;
    }

    remoteHover = undefined;
    hideRemoteFeedback();
    pointerInPlot = true;
    ownsHover = true;
    publish(new DataHoverEvent({ point: { time, panelRelY: y / height } }));
  };

  const onPointerMove = ({ clientX, clientY }: PointerEvent) => {
    if (resetIfDisabled()) {
      return;
    }
    pointer = { clientX, clientY };
    frame ??= requestAnimationFrame(flush);
  };

  const onPointerLeave = () => {
    cancelPendingHover();
    clearLocalHover();
  };

  const hover = eventBus.getStream(DataHoverEvent).subscribe((event) => {
    const time = event.payload?.point?.time;
    if (resetIfDisabled() || event.origin === eventBus || typeof time !== 'number' || !Number.isFinite(time)) {
      return;
    }
    // A newer hover supersedes our clear, even while the local pointer is still in the plot.
    ownsHover = false;
    if (pointerInPlot) {
      return;
    }
    remoteHover = { time, origin: event.origin };
    refresh();
  });
  const clear = eventBus.getStream(DataHoverClearEvent).subscribe((event) => {
    if (
      resetIfDisabled() ||
      event.origin === eventBus ||
      (event.origin && remoteHover?.origin && event.origin !== remoteHover.origin)
    ) {
      return;
    }
    remoteHover = undefined;
    refresh();
  });
  chart.addEventListener('pointermove', onPointerMove);
  chart.addEventListener('pointerleave', onPointerLeave);
  chart.addEventListener('pointercancel', onPointerLeave);

  return {
    refresh,
    dispose() {
      hover.unsubscribe();
      clear.unsubscribe();
      chart.removeEventListener('pointermove', onPointerMove);
      chart.removeEventListener('pointerleave', onPointerLeave);
      chart.removeEventListener('pointercancel', onPointerLeave);
      onPointerLeave();
      remoteHover = undefined;
      hideRemoteFeedback();
    },
  };
}
