import { useEffect, useMemo, useRef, useState } from 'react';
import { Pe3do, type Pe3doChart, type Pe3doEnums } from 'proessentials-react';
import { chartColor } from './colors';
import { prepareMenu, shortenMenu } from './menu';
import { usePosition } from './position';
import type { Surface } from './scan.worker';
import type { ColorAt } from './SliceChart';
import { fillCut } from './sliceMesh';
import { recolor, SurfaceMesh, TRIANGLE_SIZE, TriangleList } from './surfaceMesh';
import { useTheme, type Theme } from './theme';
import { Volume } from './volume';

interface Props {
  surface: Surface;
  colorAt: ColorAt;
  /** For monochrome. */
  greyAt: ColorAt;
  /** Another number brings the first view back. */
  reset: number;
  /** Changes when another chart has been created. The graphics card then needs the triangles again. */
  created: number;
}

/** The triangles in the memory of the chart. */
interface Memory {
  block: ReturnType<Pe3doChart['PeData']['TriangleData']['alloc']>;
  floats: () => Float32Array;
  /** Where the last cut has overwritten the surface, in triangles. */
  start: number;
  count: number;
}

const MONO_SURFACE = '#c8c8c8';
const MONO_FRAMES = ['#707070', '#707070', '#707070'];

/** The body in 3D, cut open at the axial slice, with a frame for each slice. Drag to turn it, use the wheel to zoom, Shift and drag to move it. */
export function SolidChart({ surface, colorAt: inColor, greyAt, reset, created }: Props) {
  const theme = useTheme();
  const [mono, setMono] = useState(false);
  const colorAt = mono ? greyAt : inColor;
  const { position, lengths } = usePosition();
  const mesh = useMemo(() => {
    const { floats, layerStart } = surface.mesh;
    return new SurfaceMesh(new Volume(surface.solid), mono ? recolor(floats, chartColor(MONO_SURFACE)) : floats, layerStart);
  }, [surface, mono]);
  const memory = useRef<Memory>(undefined);
  const lists = useRef<{ edge: TriangleList; cut: TriangleList }>(undefined);
  const shown = useRef<{ mesh: SurfaceMesh; colorAt: ColorAt; layer: number; reset: number; created: number }>(undefined);

  const { volume } = mesh;
  /** The layer of the grid where the body is cut. */
  const layer = Math.min(Math.max(Math.round((position[2] - volume.origin[2]) / volume.spacing[2]), 0), volume.size[2] - 1);

  useEffect(() => () => {
    memory.current?.block.free();
    memory.current = undefined;
    shown.current = undefined;
  }, []);

  function load(Pe3do1: Pe3doChart, control: PeControl) {
    memory.current?.block.free();
    // Room for the surface, and for the cut with its edge.
    const block = Pe3do1.PeData.TriangleData.alloc(mesh.count + 3 * volume.size[0] * volume.size[1]);
    // The view is made again each time, because this memory moves when it grows.
    const engine = (control as unknown as { m: { HEAPU8: Uint8Array } }).m;
    const floats = () => new Float32Array(engine.HEAPU8.buffer, block.ptr, block.count * TRIANGLE_SIZE);
    floats().set(mesh.floats);
    memory.current = { block, floats, start: 0, count: 0 };
  }

  /** Below the cut comes the surface as it is, then the trimmed edge, then the cut itself. */
  function cut(Pe3do1: Pe3doChart) {
    const { edge, cut } = (lists.current ??= { edge: new TriangleList(), cut: new TriangleList(65536) });
    edge.clear();
    mesh.cutEdge(layer, edge);
    cut.clear();
    const { origin, spacing } = volume;
    fillCut(volume, surface.level, layer, (x, y) => colorAt(origin[0] + x * spacing[0], origin[1] + y * spacing[1], position[2]), cut);

    const { block, floats, start, count } = memory.current!;
    const triangles = floats();
    const end = Math.min(start + count, mesh.count);
    triangles.set(mesh.floats.subarray(start * TRIANGLE_SIZE, end * TRIANGLE_SIZE), start * TRIANGLE_SIZE);
    const below = mesh.countBelow(layer);
    let total = below;
    for (const list of [edge, cut]) {
      triangles.set(list.floats.subarray(0, list.count * TRIANGLE_SIZE), total * TRIANGLE_SIZE);
      total += list.count;
    }
    memory.current!.start = below;
    memory.current!.count = total - below;
    Pe3do1.PeData.TriangleData.commit(block as Parameters<Pe3doChart['PeData']['TriangleData']['commit']>[0], total);
    // It needs the triangles to be there.
    Pe3do1.PeData.ComputeShader = true;
    Pe3do1.PeFunction.Force3dxVerticeRebuild = true;
  }

  function show(Pe3do1: Pe3doChart, E: Pe3doEnums, control: PeControl) {
    const before = shown.current;
    shown.current = { mesh, colorAt, layer, reset, created };
    if (before?.mesh !== mesh) load(Pe3do1, control);
    if (before?.mesh !== mesh || before.colorAt !== colorAt || before.layer !== layer || before.created !== created) cut(Pe3do1);
    if (before?.reset !== reset) resetView(Pe3do1);
    const { PeColor } = Pe3do1;
    PeColor.Desk = PeColor.GraphBackground = chartColor(theme.background);
    PeColor.Text = chartColor(theme.text);
    drawFrames(Pe3do1, E, volume, position, lengths, mono ? MONO_FRAMES : theme.slices);
    Pe3do1.PeFunction.ReinitializeResetImage();
  }

  return (
    <Pe3do
      className="chart"
      deps={[mesh, colorAt, position, reset, created, theme]}
      onInit={(Pe3do1, E, control) => {
        initialize(Pe3do1, E);
        prepareMenu(Pe3do1, E, '3d-view', setMono);
        shortenMenu(Pe3do1, E);
        show(Pe3do1, E, control);
      }}
      onUpdate={show}
    />
  );
}

function initialize(Pe3do1: Pe3doChart, E: Pe3doEnums) {
  Pe3do1.PeFunction.Reset();
  // The render engine comes before QuickStyle and ComputeShader.
  Pe3do1.PeConfigure.RenderEngine = E.RenderEngine.Direct3D;
  Pe3do1.PeConfigure.PrepareImages = true;
  Pe3do1.PeConfigure.CacheBmp = true;

  Pe3do1.PeString.MainTitle = '';
  Pe3do1.PeString.SubTitle = '';
  Pe3do1.PeColor.BitmapGradientMode = false;
  Pe3do1.PeColor.QuickStyle = E.QuickStyle.DarkNoBorder;
  Pe3do1.PeConfigure.BorderTypes = E.TABorder.NoBorder;

  Pe3do1.PePlot.PolyMode = E.PolyMode.PolygonData;
  Pe3do1.PePlot.Method = E.ThreeDGraphPlottingMethod.Two;
  Pe3do1.PePlot.Allow.WireFrame = false;
  Pe3do1.PePlot.Option.DxFitControlShape = false;
  Pe3do1.PeGrid.Option.ShowXAxis = E.ShowAxis.Empty;
  Pe3do1.PeGrid.Option.ShowYAxis = E.ShowAxis.Empty;
  Pe3do1.PeGrid.Option.ShowZAxis = E.ShowAxis.Empty;

  // The axes have the space of TriangleData, so the frames use the same places.
  const { Configure } = Pe3do1.PeGrid;
  Configure.ManualScaleControlX = Configure.ManualScaleControlY = Configure.ManualScaleControlZ = E.ManualScaleControl.MinMax;
  Configure.ManualMinX = Configure.ManualMinY = Configure.ManualMinZ = -10;
  Configure.ManualMaxX = Configure.ManualMaxY = Configure.ManualMaxZ = 10;

  Pe3do1.PeFunction.SetLight(0, 4, 3.5, 6.5);
  Pe3do1.PePlot.Option.LightStrength = 0.4;
  Pe3do1.PePlot.Option.BackLight = 100;

  const { Allow, Menu, Scrollbar } = Pe3do1.PeUserInterface;
  Menu.ShowWireFrame = Menu.Rotation = E.MenuControl.Hide;
  Allow.FocalRect = false;
  Pe3do1.PeUserInterface.HotSpot.Data = false;
  Pe3do1.PeUserInterface.Cursor.PromptTracking = false;
  Scrollbar.HorzScrollBar = false;
  Scrollbar.VertScrollBar = false;
  Scrollbar.MouseDraggingX = true;
  Scrollbar.MouseDraggingY = true;
  Scrollbar.ScrollSmoothness = 4;
  Scrollbar.MouseWheelZoomSmoothness = 4;

  Pe3do1.PeAnnotation.Show = true;
  Pe3do1.PeAnnotation.Graph.Show = true;
  Pe3do1.PeAnnotation.InFront = false;
}

function resetView(Pe3do1: Pe3doChart) {
  const { Scrollbar } = Pe3do1.PeUserInterface, { Option } = Pe3do1.PePlot;
  Scrollbar.DegreeOfRotation = 215;
  Scrollbar.ViewingHeight = 24;
  Option.DxZoom = 0.4;
  Option.DxViewportX = 0;
  Option.DxViewportY = 0;
}

/** A frame around the body at the place of each slice. */
function drawFrames(Pe3do1: Pe3doChart, E: Pe3doEnums, volume: Volume, position: readonly number[], lengths: readonly number[], colors: Theme['slices'] | string[]) {
  const { Graph } = Pe3do1.PeAnnotation;
  /** From mm to the space of the chart, for each axis of the scan. */
  const place = (axis: number, mm: number) => {
    const voxel = (mm - volume.origin[axis]) / volume.spacing[axis];
    return axis === 0 ? volume.chartX(voxel) : axis === 1 ? volume.chartZ(voxel) : volume.chartY(voxel);
  };
  const corners = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
  let i = 0;
  colors.forEach((color, axis) => {
    const [first, second] = [0, 1, 2].filter(other => other !== axis);
    corners.forEach(([a, b], k) => {
      const at = [0, 0, 0];
      at[axis] = place(axis, position[axis]);
      at[first] = place(first, a * lengths[first]);
      at[second] = place(second, b * lengths[second]);
      Graph.X[i] = at[0];
      Graph.Y[i] = at[2];
      Graph.Z[i] = at[1];
      Graph.Type[i] = k === 0 ? E.GraphAnnotationType.ThickSolidLine : E.GraphAnnotationType.LineContinue;
      Graph.Color[i] = chartColor(color);
      Graph.Text[i] = '';
      i++;
    });
  });
  Pe3do1.PeFunction.Force3dxAnnotVerticeRebuild = true;
}
