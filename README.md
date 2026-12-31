# React CT and MRI Viewer with Charts: DICOM and NIfTI, 3D, Axial, Coronal and Sagittal Slices

React medical and radiology charts for real scan data. A 3D head cut open, three linked slices, a profile in Hounsfield units and a histogram, all in one React app in TypeScript.
It opens your own DICOM or NIfTI scan, and the charts are drawn by the C++ engine of ProEssentials on WebGPU.

**See this repo live now in your browser:**
**[Live React CT and MRI viewer, DICOM and NIfTI](https://gigasoft.com/react-ct-mri-dicom-nifti-viewer-live-demo/)**. Nothing to install, and your own scan stays in your browser.

![React CT and MRI viewer: brain MRI in a hot color palette, 3D head cut open, axial, coronal and sagittal slices, histogram and profile chart](docs/React-CT-MRI-DICOM-NIfTI-Viewer-Medical-Charts-ProEssentials.jpg)

- [React chart library](https://gigasoft.com/react-chart-library), what the library does
- [proessentials-react on npm](https://www.npmjs.com/package/proessentials-react)
- [28 React chart examples](https://github.com/GigasoftInc/react-chart-examples-typescript-proessentials), one file each: line, bar, pie, contour, real-time, 3D
- [React 3D surface chart](https://github.com/GigasoftInc/react-3d-surface-chart-webgpu-proessentials), 1.8 million points on WebGPU, or your own picture
- [React 3D animation of DNA repair](https://github.com/GigasoftInc/react-3d-animation-molecular-modeling-visualization-dna-repair-proessentials), a molecular model with four enzymes at work
- [React real-time 3D surface](https://github.com/GigasoftInc/react-realtime-3d-surface-spectrogram-webgpu-proessentials), a ripple tank and a 3D spectrogram, all points new in every picture
- [React LiDAR viewer](https://github.com/GigasoftInc/react-lidar-point-cloud-viewer-las-laz-proessentials), opens LAS and LAZ, with map and cross section
- [React 3D weather radar](https://github.com/GigasoftInc/react-nexrad-3d-weather-radar-viewer-proessentials), live NEXRAD scans, storms in 3D
- [React high performance chart](https://github.com/GigasoftInc/react-fastest-high-performance-chart-webgpu-proessentials), 100 million points, all new in every frame
- [React real-time heatmap](https://github.com/GigasoftInc/react-realtime-heatmap-spectrogram-proessentials), live audio spectrogram with microphone
- [React candlestick chart with trading signals](https://github.com/GigasoftInc/react-candlestick-chart-trading-signals-proessentials)
- [React 3D surface, heatmap and candlestick examples](https://github.com/GigasoftInc/proessentials-js-react-charts), a smaller start with four charts
- A viewer for the same head [in JavaScript without React](https://github.com/GigasoftInc/proessentials-js-ct-mri-slice-viewer), and in C#:
  [WPF](https://github.com/GigasoftInc/wpf-3d-ct-mri-slice-viewer-proessentials),
  [WinForms](https://github.com/GigasoftInc/winforms-3d-ct-mri-slice-viewer-proessentials),
  [WinUI](https://github.com/GigasoftInc/winui-3d-ct-mri-slice-viewer-proessentials)

**Not for diagnostic use.** This is a sample for developers, not a medical product.

---

## Run it

```
git clone https://github.com/GigasoftInc/react-ct-mri-dicom-nifti-viewer-proessentials.git
cd react-ct-mri-dicom-nifti-viewer-proessentials
npm install
npm start
```

Then open the address it prints. The scans of the head are in the repo, 15 MB.

---

## Open your own scan

Choose the files or the folder of a CT or MRI series, or drop them on the page.

| | |
| --- | --- |
| DICOM | Uncompressed CT and MRI slices, one picture per file, in any order and with other files between them |
| NIfTI | `.nii` and `.nii.gz`, whole numbers with up to 32 bits, decimals with 32 or 64. Of several scans in one file the first one is shown |
| Left and right | Every scan is turned to the patient, from the directions in the file. R and L are marked in the slices |
| Missing slices | Filled in from the neighbors, and the page says so |
| Size | Up to 1.2 GB of values |
| Not supported | Compressed DICOM and several pictures in one DICOM file. The free program dcm2niix turns both into NIfTI |

The files are read in a web worker and are not sent anywhere. The DICOM reader skips the name, the birth date and all other fields about the patient, `src/readDicom.ts` has 270 lines and no
dependencies.

A CT with 463 DICOM files shows its slices after about 1.5 seconds, and its 3D surface about a second later. Measured in Chrome on a GeForce RTX 3090.

---

## One position for all charts

The place where the three slices meet is a React context. A slider, a click in a slice and a drag in the profile all call `move`. From `src/ProfileChart.tsx`, shortened:

```tsx
const { position, move } = usePosition();

<Pesgo
  ref={chart}
  deps={[values, position]}
  onInit={(Pesgo1, E) => { initialize(Pesgo1, E); show(Pesgo1); }}
  onUpdate={show}
  onPointerMove={pick}
/>

function pick(event: PointerEvent<HTMLDivElement>) {
  if (!(event.buttons & 1) || !chart.current) return;
  const box = event.currentTarget.getBoundingClientRect();
  move({ [axis]: chart.current.PeFunction.ConvPixelToGraph(event.clientX - box.left, event.clientY - box.top).graphX });
}
```

`onInit` runs once for each chart, `onUpdate` when one of the `deps` has changed. With all six charts a slice moves 50 times per second, the limit of the screen in our test.

---

## A slice is a scientific chart with a picture

The colors of a slice are pixels in an `OffscreenCanvas`. The chart shows it as the background of its grid, placed in mm, so lines and mouse positions are in mm as well:

```ts
PeImages.registerNamed('Axial', canvas);
Pesgo1.PeColor.GraphBmpFilename = 'Axial';
Pesgo1.PeColor.GraphBmpStyle = E.BitmapStyle.BitBltZooming;
Pesgo1.PeGrid.Configure.GraphBmpMinX = -pixel / 2;
```

---

## The 3D surface

`src/surfaceMesh.ts` builds triangles where the values cross a level, for example -300 Hounsfield units for the skin or 300 for the bone. They go into the `TriangleData` of a `Pe3do` chart.

The triangles are ordered from the bottom to the top. A cut shows the first part of the list, the trimmed edge, and the slice itself in its colors. Only the part above the cut is written again, so the
head opens while you drag.

---

## Light theme, monochrome and paper

![React radiology charts in a light theme: color photos of the head in axial, coronal and sagittal slices, 3D view, histogram and profile](docs/React-Radiology-Charts-Light-Theme-Tissue-Photos-ProEssentials.jpg)

The light theme makes the slices white around the body. The print command of the browser puts the whole window on one page, or into a PDF. A right click on a chart exports it as PNG, JPG or WebP,
prints it, gives it a title, or makes it monochrome.

---

## What is in it

| file | shows |
| --- | --- |
| `src/ScanViewer.tsx` | The six charts together, the file to read first |
| `src/position.tsx` | The shared position, a React context |
| `src/SliceChart.tsx`, `src/ProfileChart.tsx`, `src/HistogramChart.tsx`, `src/SolidChart.tsx` | One component for each kind of chart |
| `src/readDicom.ts`, `src/readNifti.ts`, `src/openScan.ts` | The readers |
| `src/scan.worker.ts`, `src/useScan.ts` | The web worker, and the hook that talks to it |
| `src/volume.ts` | A block of values: value at a place, smaller grid, loose pieces, histogram |
| `src/surfaceMesh.ts`, `src/sliceMesh.ts` | From values to triangles, and the cut |
| `src/palettes.ts`, `src/colorAt.ts` | Level, width and palettes, one color for every place |
| `src/theme.tsx`, `src/menu.ts`, `src/usePrint.ts` | Light and dark, the menu of the charts, printing |
| `src/useHead.ts`, `public/data` | The head as CT, MRI and photos |

It works with Strict Mode, with React 18 and 19, and with Next.js.

For industrial CT, core samples or other blocks of evenly spaced values, make a `Volume` from your numbers. Everything else stays the same:

```ts
const volume = new Volume({ size: [512, 512, 400], spacing: [0.1, 0.1, 0.1], values });
```

---

## Controls

| Input | Action |
| --- | --- |
| CT, MRI, Photos, Your scan | What the slices show |
| Click or drag in a slice | Moves the other two slices |
| Mouse wheel over a slice, or the sliders | Steps through the slices |
| Drag in the profile | Moves along the line |
| Band in the histogram | Level, and its ends the width. The sliders above it do the same |
| Skin, Skull | The surface. For your own scan a slider sets its level |
| Drag, wheel, Shift and drag in the 3D view | Turn, zoom, move |
| Light theme | For the page and all charts |
| Right click | Menu with viewing style, export and titles |

The 3D view needs a browser with WebGPU. Without it the slices and the curves still work. On a phone all charts fit on one screen.

---

## The head

**Courtesy of the U.S. National Library of Medicine.** The Visible Human 2.0 head, from a body donor, as CT, MRI and color photos of the tissue in the same place.

NLM has not endorsed this project. The data here is changed and does not reflect the most current or accurate data available from NLM. Source, terms and changes:
[public/data/README.md](public/data/README.md).

---

## License

ProEssentials is a commercial product, free for commercial use under USD 250,000 annual revenue. See [PEJS-LICENSE.md](PEJS-LICENSE.md) and
[gigasoft.com/license](https://gigasoft.com/license). The React component `proessentials-react` is MIT licensed.
