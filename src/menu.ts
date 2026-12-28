import type { RefObject } from 'react';
import type { Pe3doChart, PesgoChart, PesgoEnums } from 'proessentials-react';

type Chart = PesgoChart | Pe3doChart;

/** The menu of a chart, with a right click: color or monochrome, export, fonts, titles. The name is for the exported files. */
export function prepareMenu(chart: Chart, E: Pick<PesgoEnums, 'MenuControl' | 'ViewingStyle'>, name: string, onMono?: (mono: boolean) => void) {
  const { Allow, Dialog, Menu } = chart.PeUserInterface;
  Allow.Popup = true;
  Dialog.Color = false;
  Dialog.ExportFileDef = name;
  Menu.ViewingStyle = E.MenuControl.Show;
  Menu.QuickStyle = Menu.PlotMethod = Menu.DataShadow = Menu.MarkDataPoints = Menu.ShowLegend = Menu.DataPrecision = E.MenuControl.Hide;
  chart.PeFont.MainTitle.Font = chart.PeFont.SubTitle.Font = 'Arial';
  chart.PePopupMenu.add(() => onMono?.(chart.PeColor.ViewingStyle !== E.ViewingStyle.Color));
}

/** For charts without text: no fonts and no grid lines to choose. */
export function shortenMenu({ PeUserInterface: { Dialog, Menu } }: Chart, E: Pick<PesgoEnums, 'MenuControl'>) {
  Dialog.Font = false;
  Menu.FontSize = Menu.GridLine = E.MenuControl.Hide;
}

/** Calls back when the grid has another place inside the chart, for example after a new title. */
export function watchGrid(chart: PesgoChart, ref: RefObject<PesgoChart | null>, onMove: () => void) {
  let before = '';
  chart.PeParamUpdate.add(() => {
    requestAnimationFrame(() => {
      if (ref.current !== chart) return;
      const { left, top, right, bottom } = chart.PeFunction.GetRectGraph();
      const now = [left, top, right, bottom].join();
      if (now === before) return;
      before = now;
      onMove();
    });
  });
}
