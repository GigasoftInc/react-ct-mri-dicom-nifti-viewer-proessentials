import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { Pesgo, type PesgoChart, type PesgoEnums } from 'proessentials-react';
import { chartColor } from './colors';
import type { Layer } from './layer';
import { watchGrid } from './menu';
import { gradient, type Palette, type Window } from './palettes';
import { prepare, setColors } from './ProfileChart';
import { useTheme } from './theme';

interface Props {
  layer: Layer;
  palette: Palette;
  window: Window;
  onWindow: (window: Window) => void;
  /** The photos have colors of their own. */
  disabled: boolean;
  onCreate: () => void;
}

/** The place of the grid inside the chart, in pixels. */
interface Area {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** How often each value occurs. The band has the values that get colors: drag it to change the level, drag one of its ends for the width. */
export function HistogramChart({ layer: { histogram, range, unit }, palette, window, onWindow, disabled, onCreate }: Props) {
  const theme = useTheme();
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<PesgoChart>(null);
  const [area, setArea] = useState<Area>();
  const [mono, setMono] = useState(false);
  const drag = useRef<{ part: 'middle' | 'low' | 'high'; x: number; window: Window }>(undefined);
  const span = range.highest - range.lowest;

  function measure(Pesgo1: PesgoChart) {
    const { left, top, right, bottom } = Pesgo1.PeFunction.GetRectGraph();
    setArea({ left, top, width: right - left, height: bottom - top });
  }

  useEffect(() => {
    // After the chart has taken its new size.
    const observer = new ResizeObserver(() => requestAnimationFrame(() => { if (chart.current) measure(chart.current); }));
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);

  function show(Pesgo1: PesgoChart) {
    const { counts, lowest, highest } = histogram;
    const values = Float32Array.from(counts, (_, i) => lowest + (i + 0.5) / counts.length * (highest - lowest));
    // The air around the body has most of the voxels, so the height grows with the logarithm.
    const heights = Float32Array.from(counts, count => Math.log10(count + 1));
    Pesgo1.PeData.Points = counts.length;
    Pesgo1.PeData.X.CopyFrom(values, 1, counts.length);
    Pesgo1.PeData.Y.CopyFrom(heights, 1, counts.length);
    Pesgo1.PeGrid.Configure.ManualMinX = range.lowest;
    Pesgo1.PeGrid.Configure.ManualMaxX = range.highest;
    Pesgo1.PeGrid.Configure.ManualMinY = 0;
    Pesgo1.PeGrid.Configure.ManualMaxY = heights.reduce((a, b) => Math.max(a, b)) * 1.05;
    Pesgo1.PeString.XAxisLabel = unit || 'Value';
    Pesgo1.PeColor.SubsetColors[0] = chartColor(theme.area);
    setColors(Pesgo1, theme);
    Pesgo1.PeFunction.ReinitializeResetImage();
    measure(Pesgo1);
  }

  function start(part: 'middle' | 'low' | 'high') {
    return (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { part, x: event.clientX, window };
    };
  }

  function dragTo(event: PointerEvent<HTMLElement>) {
    if (!drag.current || !area || !(event.buttons & 1)) return;
    const { part, x, window: before } = drag.current;
    const by = (event.clientX - x) / area.width * span;
    if (part === 'middle') {
      onWindow({ ...before, level: Math.min(Math.max(before.level + by, range.lowest), range.highest) });
      return;
    }
    // One end moves, the other one stays.
    const width = Math.max(before.width + (part === 'high' ? by : -by), span / 200);
    const change = (width - before.width) / 2;
    onWindow({ width, level: before.level + (part === 'high' ? change : -change) });
  }

  /** The band lies above the chart, so it hands a right click on. */
  function openMenu(event: MouseEvent<HTMLElement>) {
    event.preventDefault();
    host.current!.querySelector('canvas')!.dispatchEvent(new globalThis.MouseEvent('contextmenu', event.nativeEvent));
  }

  const share = (value: number) => (value - range.lowest) / span;
  const low = share(window.level - window.width / 2), high = share(window.level + window.width / 2);
  const inside = (value: number) => Math.min(Math.max(value, 0), 1);
  return (
    <div className="histogram" ref={host}>
      <Pesgo
        ref={chart}
        className="chart"
        deps={[histogram, range, theme]}
        onInit={(Pesgo1, E) => {
          initialize(Pesgo1, E, setMono);
          show(Pesgo1);
          watchGrid(Pesgo1, chart, () => measure(Pesgo1));
          onCreate();
        }}
        onUpdate={show}
      />
      {area && !disabled && (
        <div
          className="band"
          data-mono={mono}
          style={{ left: area.left + inside(low) * area.width, top: area.top, width: Math.max(inside(high) - inside(low), 0.01) * area.width, height: area.height }}
          onPointerDown={start('middle')} onPointerMove={dragTo} onContextMenu={openMenu}
        >
          <span className="colors" style={{ background: gradient(palette) }} />
          <span className="end" onPointerDown={start('low')} onPointerMove={dragTo} />
          <span className="end" onPointerDown={start('high')} onPointerMove={dragTo} />
        </div>
      )}
    </div>
  );
}

function initialize(Pesgo1: PesgoChart, E: PesgoEnums, onMono: (mono: boolean) => void) {
  Pesgo1.PeData.Subsets = 1;
  Pesgo1.PeData.NullDataValueX = -9999999;
  Pesgo1.PeData.NullDataValue = -9999999;
  Pesgo1.PePlot.Method = E.SGraphPlottingMethod.Area;
  prepare(Pesgo1, E, 'histogram', onMono);
  Pesgo1.PeGrid.Option.ShowYAxis = E.ShowAxis.Empty;
}
