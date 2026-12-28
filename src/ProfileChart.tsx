import { useMemo, useRef, type PointerEvent } from 'react';
import { Pesgo, type PesgoChart, type PesgoEnums } from 'proessentials-react';
import { chartColor } from './colors';
import type { Layer } from './layer';
import { prepareMenu } from './menu';
import { usePosition, type Axis } from './position';
import { useTheme, type Theme } from './theme';

const LABELS = ['mm from right to left', 'mm from front to back', 'mm from bottom to top'];

/** The values along a line through the marked place. A click or a drag moves along it. */
export function ProfileChart({ layer: { volume, range, unit }, axis, onCreate }: { layer: Layer; axis: Axis; onCreate: () => void }) {
  const { position, lengths, move } = usePosition();
  const theme = useTheme();
  const chart = useRef<PesgoChart>(null);
  const [x, y, z] = position;

  // Along the line itself the values stay the same.
  const [others0, others1] = position.filter((_, i) => i !== axis);
  const values = useMemo(() => {
    const at = [x, y, z];
    return Float32Array.from({ length: volume.size[axis] }, (_, i) => {
      at[axis] = i * volume.spacing[axis];
      return volume.at(at[0], at[1], at[2]);
    });
  }, [volume, axis, others0, others1]);

  function show(Pesgo1: PesgoChart) {
    const { Configure } = Pesgo1.PeGrid;
    Pesgo1.PeData.Points = values.length;
    Pesgo1.PeData.X.CopyFrom(values.map((_, i) => i * volume.spacing[axis]), 1, values.length);
    Pesgo1.PeData.Y.CopyFrom(values, 1, values.length);
    Configure.ManualMinX = 0;
    Configure.ManualMaxX = lengths[axis];
    const space = (range.highest - range.lowest) * 0.04;
    Configure.ManualMinY = range.lowest - space;
    Configure.ManualMaxY = range.highest + space;
    Pesgo1.PeString.XAxisLabel = LABELS[axis];
    Pesgo1.PeString.YAxisLabel = unit || 'Value';
    Pesgo1.PeAnnotation.Line.XAxis[0] = position[axis];
    Pesgo1.PeAnnotation.Line.XAxisColor[0] = chartColor(theme.slices[axis]);
    Pesgo1.PeColor.SubsetColors[0] = chartColor(theme.text);
    setColors(Pesgo1, theme);
    Pesgo1.PeFunction.ReinitializeResetImage();
  }

  function pick(event: PointerEvent<HTMLDivElement>) {
    if (!(event.buttons & 1) || !chart.current) return;
    const box = event.currentTarget.getBoundingClientRect();
    move({ [axis]: chart.current.PeFunction.ConvPixelToGraph(event.clientX - box.left, event.clientY - box.top).graphX });
  }

  return (
    <Pesgo
      ref={chart}
      className="chart"
      deps={[values, volume, range, position, theme]}
      onInit={(Pesgo1, E) => {
        initialize(Pesgo1, E);
        show(Pesgo1);
        onCreate();
      }}
      onUpdate={show}
      onPointerDown={pick}
      onPointerMove={pick}
    />
  );
}

function initialize(Pesgo1: PesgoChart, E: PesgoEnums) {
  Pesgo1.PeData.Subsets = 1;
  // 0 is a place like any other.
  Pesgo1.PeData.NullDataValueX = -9999999;
  Pesgo1.PeData.NullDataValue = -9999999;
  Pesgo1.PePlot.Method = E.SGraphPlottingMethod.Line;
  Pesgo1.PePlot.SubsetLineTypes[0] = E.LineType.MediumSolid;
  prepare(Pesgo1, E, 'profile');
  Pesgo1.PeConfigure.ImageAdjustLeft = 60;
  Pesgo1.PeAnnotation.Show = true;
  Pesgo1.PeAnnotation.Line.XAxisShow = true;
  Pesgo1.PeAnnotation.Line.XAxisType[0] = E.LineAnnotationType.ThinSolid;
}

/** The look that profile and histogram share. */
export function prepare(Pesgo1: PesgoChart, E: PesgoEnums, name: string, onMono?: (mono: boolean) => void) {
  Pesgo1.PeString.MainTitle = '';
  Pesgo1.PeString.SubTitle = '';
  Pesgo1.PeColor.BitmapGradientMode = false;
  Pesgo1.PeColor.QuickStyle = E.QuickStyle.DarkNoBorder;
  Pesgo1.PeConfigure.BorderTypes = E.TABorder.NoBorder;
  Pesgo1.PeGrid.GridBands = false;
  Pesgo1.PeFont.Fixed = true;
  Pesgo1.PeFont.FontSize = E.FontSize.Medium;
  Pesgo1.PeLegend.Show = false;
  Pesgo1.PePlot.DataShadows = E.DataShadows.None;
  Pesgo1.PeGrid.Configure.ManualScaleControlX = E.ManualScaleControl.MinMax;
  Pesgo1.PeGrid.Configure.ManualScaleControlY = E.ManualScaleControl.MinMax;
  Pesgo1.PeUserInterface.Allow.Zooming = E.AllowZooming.None;
  Pesgo1.PeUserInterface.Allow.FocalRect = false;
  Pesgo1.PeConfigure.PrepareImages = true;
  Pesgo1.PeConfigure.CacheBmp = true;
  prepareMenu(Pesgo1, E, name, onMono);
}

export function setColors({ PeColor }: PesgoChart, { background, text }: Theme) {
  PeColor.Desk = PeColor.GraphBackground = chartColor(background);
  PeColor.GraphForeground = PeColor.Text = chartColor(text);
}
