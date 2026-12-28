import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Pesgo, type PesgoChart, type PesgoEnums } from 'proessentials-react';
import { chartColor, transparent } from './colors';
import { prepareMenu, shortenMenu, watchGrid } from './menu';
import { SLICES, usePosition, type Axis } from './position';
import { THEMES, useTheme, type Theme } from './theme';

/** The pictures that a chart can show as its background, by name. */
declare const PeImages: { registerNamed: (name: string, picture: OffscreenCanvas) => void };

/** The color at a place in mm. */
export type ColorAt = (x: number, y: number, z: number) => number;

/** How each slice lies on the screen: the axis from left to right, the axis upwards, and the names of its sides. */
const VIEWS: Record<Axis, { across: Axis; up: Axis; down: boolean; left: string; right: string }> = {
  0: { across: 1, up: 2, down: false, left: 'front', right: 'back' },
  1: { across: 0, up: 2, down: false, left: 'R', right: 'L' },
  // From below, as in radiology: the front is at the top.
  2: { across: 0, up: 1, down: true, left: 'R', right: 'L' },
};

interface Picture {
  context: OffscreenCanvasRenderingContext2D;
  image: ImageData;
  pixels: Uint32Array;
}

interface Props {
  /** The axis that goes through the slice. */
  axis: Axis;
  colorAt: ColorAt;
  /** For monochrome. */
  greyAt: ColorAt;
  /** Size of a pixel in mm. */
  pixel: number;
  onCreate: () => void;
}

/** One slice of the scan. A click or a drag moves the other two, the wheel steps through this one. */
export function SliceChart({ axis, colorAt: inColor, greyAt, pixel, onCreate }: Props) {
  const [mono, setMono] = useState(false);
  const pageTheme = useTheme();
  // Monochrome is for paper, like in the other charts.
  const theme = mono ? THEMES.Light : pageTheme;
  const colorAt = mono ? greyAt : inColor;
  const { position, lengths, move } = usePosition();
  const { across, up, down, left, right } = VIEWS[axis];
  const [width, height] = [lengths[across], lengths[up]];
  const columns = Math.floor(width / pixel) + 1, rows = Math.floor(height / pixel) + 1;

  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<PesgoChart>(null);
  const picture = useRef<Picture>(undefined);
  /** What the picture shows now. The lines alone need no new picture. */
  const painted = useRef<{ colorAt: ColorAt; place: number }>(undefined);
  const place = position[axis];

  function paint() {
    if (painted.current?.colorAt === colorAt && painted.current.place === place) return;
    painted.current = { colorAt, place };
    const { context, image, pixels } = picture.current!;
    const at = [0, 0, 0];
    at[axis] = place;
    for (let row = 0; row < rows; row++) {
      // The first row of the picture is at the top.
      const fromBottom = (rows - 1 - row) * pixel;
      at[up] = down ? height - fromBottom : fromBottom;
      for (let column = 0; column < columns; column++) {
        at[across] = column * pixel;
        pixels[row * columns + column] = colorAt(at[0], at[1], at[2]);
      }
    }
    context.putImageData(image, 0, 0);
  }

  function show(Pesgo1: PesgoChart) {
    paint();
    setColors(Pesgo1, theme, theme.slices[across], theme.slices[up]);
    Pesgo1.PeAnnotation.Line.XAxis[0] = position[across];
    Pesgo1.PeAnnotation.Line.YAxis[0] = down ? height - position[up] : position[up];
    Pesgo1.PeFunction.ReinitializeResetImage();
  }

  /** One mm gets the same length in both directions. */
  function fit(Pesgo1: PesgoChart) {
    Pesgo1.PeFunction.ReinitializeResetImage();
    const area = Pesgo1.PeFunction.GetRectGraph();
    const wide = area.right - area.left, high = area.bottom - area.top;
    if (wide < 1 || high < 1) return;
    const perPixel = Math.max(width / wide, height / high);
    const { Configure } = Pesgo1.PeGrid;
    Configure.ManualMinX = width / 2 - wide * perPixel / 2;
    Configure.ManualMaxX = width / 2 + wide * perPixel / 2;
    Configure.ManualMinY = height / 2 - high * perPixel / 2;
    Configure.ManualMaxY = height / 2 + high * perPixel / 2;
  }

  useEffect(() => {
    const observer = new ResizeObserver(() => {
      // After the chart has taken its new size.
      requestAnimationFrame(() => {
        if (!chart.current) return;
        fit(chart.current);
        chart.current.PeFunction.ReinitializeResetImage();
      });
    });
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);

  const step = useRef<(steps: number) => void>(undefined);
  useEffect(() => { step.current = steps => move({ [axis]: Math.round(place) + steps }); });
  useEffect(() => {
    const element = host.current!;
    // React listens to the wheel without the right to stop the page from scrolling.
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      step.current!(-Math.sign(event.deltaY));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);

  function pick(event: PointerEvent<HTMLDivElement>) {
    if (!(event.buttons & 1) || !chart.current) return;
    const box = event.currentTarget.getBoundingClientRect();
    const { graphX, graphY } = chart.current.PeFunction.ConvPixelToGraph(event.clientX - box.left, event.clientY - box.top);
    move({ [across]: graphX, [up]: down ? height - graphY : graphY });
  }

  const { name } = SLICES[axis];
  return (
    <figure className="slice" data-mono={mono} ref={host}>
      <Pesgo
        ref={chart}
        className="chart"
        deps={[colorAt, position, theme]}
        onInit={(Pesgo1, E) => {
          const canvas = new OffscreenCanvas(columns, rows);
          const context = canvas.getContext('2d')!;
          const image = context.createImageData(columns, rows);
          picture.current = { context, image, pixels: new Uint32Array(image.data.buffer) };
          painted.current = undefined;
          PeImages.registerNamed(name, canvas);
          prepareMenu(Pesgo1, E, `${name.toLowerCase()}-slice`, setMono);
          shortenMenu(Pesgo1, E);
          initialize(Pesgo1, E, name, columns, rows, pixel);
          fit(Pesgo1);
          show(Pesgo1);
          watchGrid(Pesgo1, chart, () => {
            fit(Pesgo1);
            Pesgo1.PeFunction.ReinitializeResetImage();
          });
          onCreate();
        }}
        onUpdate={show}
        onPointerDown={pick}
        onPointerMove={pick}
      />
      <figcaption style={{ color: theme.slices[axis] }}>{name} <output>{Math.round(place)} mm</output></figcaption>
      <span className="left">{left}</span>
      <span className="right">{right}</span>
    </figure>
  );
}

function initialize(Pesgo1: PesgoChart, E: PesgoEnums, name: string, columns: number, rows: number, pixel: number) {
  // The picture is all there is to see, so the chart has one empty point.
  Pesgo1.PeData.Subsets = 1;
  Pesgo1.PeData.Points = 1;
  Pesgo1.PeData.X[0][0] = 0;
  Pesgo1.PeData.Y[0][0] = Pesgo1.PeData.NullDataValue;

  Pesgo1.PeString.MainTitle = '';
  Pesgo1.PeString.SubTitle = '';
  Pesgo1.PeColor.BitmapGradientMode = true;
  Pesgo1.PeColor.QuickStyle = E.QuickStyle.DarkNoBorder;
  Pesgo1.PeColor.DeskBmpStyle = E.BitmapStyle.NoBmp;
  Pesgo1.PeColor.DeskGradientStyle = E.GradientStyle.NoGradient;
  Pesgo1.PeConfigure.BorderTypes = E.TABorder.NoBorder;
  Pesgo1.PeGrid.LineControl = E.GridLineControl.None;
  Pesgo1.PeGrid.GridBands = false;
  Pesgo1.PeGrid.Option.ShowXAxis = E.ShowAxis.Empty;
  Pesgo1.PeGrid.Option.ShowYAxis = E.ShowAxis.Empty;
  Pesgo1.PeLegend.Show = false;
  Pesgo1.PeGrid.Configure.ManualScaleControlX = E.ManualScaleControl.MinMax;
  Pesgo1.PeGrid.Configure.ManualScaleControlY = E.ManualScaleControl.MinMax;

  // The slice is the background of the grid, placed in mm.
  Pesgo1.PeColor.GraphGradientStyle = E.GradientStyle.Horizontal;
  Pesgo1.PeColor.GraphBmpAlways = true;
  Pesgo1.PeColor.GraphBmpFilename = name;
  Pesgo1.PeColor.GraphBmpStyle = E.BitmapStyle.BitBltZooming;
  Pesgo1.PeColor.GraphBmpOpacity = 100;
  Pesgo1.PeGrid.Configure.GraphBmpMinX = -pixel / 2;
  Pesgo1.PeGrid.Configure.GraphBmpMaxX = (columns - 0.5) * pixel;
  Pesgo1.PeGrid.Configure.GraphBmpMinY = -pixel / 2;
  Pesgo1.PeGrid.Configure.GraphBmpMaxY = (rows - 0.5) * pixel;

  // Where the other two slices are.
  Pesgo1.PeAnnotation.Show = true;
  Pesgo1.PeAnnotation.InFront = true;
  Pesgo1.PeAnnotation.Line.XAxisShow = true;
  Pesgo1.PeAnnotation.Line.XAxisType[0] = E.LineAnnotationType.ThinSolid;
  Pesgo1.PeAnnotation.Line.YAxisShow = true;
  Pesgo1.PeAnnotation.Line.YAxisType[0] = E.LineAnnotationType.ThinSolid;

  Pesgo1.PeUserInterface.Allow.Zooming = E.AllowZooming.None;
  Pesgo1.PeUserInterface.Allow.FocalRect = false;
  Pesgo1.PeUserInterface.HotSpot.Data = false;
  Pesgo1.PeUserInterface.Cursor.PromptTracking = false;
}

function setColors({ PeColor, PeAnnotation: { Line } }: PesgoChart, { background, text }: Theme, vertical: string, horizontal: string) {
  const { Mono } = PeColor;
  PeColor.Desk = Mono.Desk = PeColor.GraphGradientStart = PeColor.GraphGradientEnd = chartColor(background);
  // The picture is behind the grid.
  PeColor.GraphBackground = Mono.GraphBackground = transparent(background);
  PeColor.Text = Mono.Text = chartColor(text);
  Line.XAxisColor[0] = chartColor(vertical);
  Line.YAxisColor[0] = chartColor(horizontal);
}
