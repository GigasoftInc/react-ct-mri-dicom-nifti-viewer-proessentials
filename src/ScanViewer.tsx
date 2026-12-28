import { useCallback, useMemo, useState } from 'react';
import { createColorAt, createGreyAt, createOutlined } from './colorAt';
import { chartColor } from './colors';
import { HistogramChart } from './HistogramChart';
import type { Layer } from './layer';
import { valueText } from './numbers';
import type { Palette, Window } from './palettes';
import { SLICES, usePosition, type Axis } from './position';
import { ProfileChart } from './ProfileChart';
import type { Surface } from './scan.worker';
import { SliceChart } from './SliceChart';
import { SolidChart } from './SolidChart';
import { THEMES, useTheme } from './theme';

interface Props {
  layer: Layer;
  /** Undefined while it is built. */
  surface?: Surface;
  palette: Palette;
  window: Window;
  onWindow: (window: Window) => void;
  webGpu: boolean;
}

const DIRECTIONS = ['Right to left', 'Front to back', 'Bottom to top'];
const AXES: Axis[] = [2, 1, 0];
const MOST_PIXELS = 480;

/** Six charts of one scan. They share the position, each one draws only what has changed. */
export function ScanViewer({ layer, surface, palette, window, onWindow, webGpu }: Props) {
  const { lengths } = usePosition();
  const [direction, setDirection] = useState<Axis>(0);
  const [reset, setReset] = useState(0);
  /** How many charts have been created next to the 3D view. */
  const [created, setCreated] = useState(0);
  const onCreate = useCallback(() => setCreated(count => count + 1), []);
  const colorAt = useMemo(() => createColorAt(layer, palette, window), [layer, palette, window]);
  const greyAt = useMemo(() => createGreyAt(layer, window), [layer, window]);
  const theme = useTheme();
  // White around the body in the light theme, and always in monochrome. In the dark theme the air is black already.
  const white = chartColor(THEMES.Light.background);
  const sliceAt = useMemo(() => (theme === THEMES.Light ? createOutlined(colorAt, layer, white) : colorAt), [colorAt, layer, theme, white]);
  const sliceGreyAt = useMemo(() => createOutlined(greyAt, layer, white), [greyAt, layer, white]);
  // The photos are finer than the scan. More pixels than the screen shows would only take time.
  const pixel = layer.photos ? 0.6 : Math.max(Math.min(...layer.volume.spacing) * 0.6, Math.max(...lengths) / MOST_PIXELS);

  return (
    <div className="viewer">
      <div className="solid">
        {!webGpu
          ? <p className="notice">The 3D view needs WebGPU, and this browser does not offer it. The slices and the curves do without.</p>
          : surface
            ? <SolidChart surface={surface} colorAt={colorAt} greyAt={greyAt} reset={reset} created={created} />
            : <p className="notice">Building the surface ...</p>}
        {webGpu && surface && <button className="over" onClick={() => setReset(reset + 1)}>Reset view</button>}
      </div>
      {AXES.map(axis => <SliceChart key={`${axis} ${pixel}`} axis={axis} colorAt={sliceAt} greyAt={sliceGreyAt} pixel={pixel} onCreate={onCreate} />)}
      <div className="values">
        {layer.photos === undefined && <WindowSliders layer={layer} window={window} onWindow={onWindow} />}
        <HistogramChart layer={layer} palette={palette} window={window} onWindow={onWindow} disabled={layer.photos !== undefined} onCreate={onCreate} />
      </div>
      <div className="profile">
        <div role="group" aria-label="Direction of the profile">
          {DIRECTIONS.map((name, axis) => (
            <button key={name} aria-pressed={axis === direction} onClick={() => setDirection(axis as Axis)}>{name}</button>
          ))}
        </div>
        <div><ProfileChart layer={layer} axis={direction} onCreate={onCreate} /></div>
      </div>
    </div>
  );
}

/** The same two values as the band in the histogram. */
function WindowSliders({ layer: { range }, window, onWindow }: Pick<Props, 'layer' | 'window' | 'onWindow'>) {
  const span = range.highest - range.lowest;
  return (
    <div className="window">
      <label>
        Level <output>{valueText(window.level, span)}</output>
        <input
          type="range" min={range.lowest} max={range.highest} step="any" value={window.level}
          onChange={event => onWindow({ ...window, level: event.target.valueAsNumber })}
        />
      </label>
      <label>
        Width <output>{valueText(window.width, span)}</output>
        <input
          type="range" min={span / 200} max={span} step="any" value={window.width}
          onChange={event => onWindow({ ...window, width: event.target.valueAsNumber })}
        />
      </label>
    </div>
  );
}

/** One slider for each slice, and the value where they meet. */
export function PositionSliders({ layer: { volume, range, unit } }: { layer: Layer }) {
  const { position, lengths, move } = usePosition();
  const { slices } = useTheme();
  return (
    <>
      {AXES.map(axis => (
        <label key={axis} style={{ color: slices[axis] }}>
          {SLICES[axis].name}
          <input
            type="range" min={0} max={Math.floor(lengths[axis])} value={Math.round(position[axis])} style={{ accentColor: slices[axis] }}
            onChange={event => move({ [axis]: event.target.valueAsNumber })}
          />
        </label>
      ))}
      <output className="value">{valueText(volume.at(...position), range.highest - range.lowest)} {unit}</output>
    </>
  );
}
