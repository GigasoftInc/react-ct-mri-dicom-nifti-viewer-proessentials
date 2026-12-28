import { useEffect, useMemo, useState } from 'react';
import { PERGB } from 'proessentials-react';
import { createLayer, type Layer } from './layer';
import { valueText } from './numbers';
import { gradient, PALETTES, type Palette, type Window } from './palettes';
import { PositionProvider } from './position';
import { PositionSliders, ScanViewer } from './ScanViewer';
import { useDrop } from './useDrop';
import { useHead } from './useHead';
import { THEMES, ThemeProvider } from './theme';
import { usePrint } from './usePrint';
import { useScan } from './useScan';
import { useWebGpu } from './useWebGpu';
import { Volume, type Triple } from './volume';

type Source = 'CT' | 'MRI' | 'Photos' | 'Yours';

const BONE_LEVEL = 150;
const SMALLEST_BONE = 2000;

export function App() {
  const { head, progress: headProgress, error: headError } = useHead();
  const { scan, surface: ownSurface, body, progress, error, open, build } = useScan();
  const webGpu = useWebGpu();
  const [source, setSource] = useState<Source>('MRI');
  const [solid, setSolid] = useState<'Skin' | 'Skull'>('Skin');
  const [palette, setPalette] = useState<Palette>('Hot');
  /** The windows that a person has changed, for each kind of picture. */
  const [windows, setWindows] = useState<Partial<Record<Source, Window>>>({});
  const [level, setLevel] = useState(0);
  const [light, setLight] = useState(false);
  const { dragging, handlers } = useDrop(open);
  usePrint();

  useEffect(() => { document.documentElement.dataset.theme = light ? 'light' : 'dark'; }, [light]);

  const ownLayer = useMemo(() => scan && createLayer(new Volume(scan.volume), scan.kind === 'CT', scan.histogram), [scan]);
  const own = useMemo(() => ownLayer && { ...ownLayer, body }, [ownLayer, body]);
  useEffect(() => {
    if (!scan) return;
    setSource('Yours');
    setWindows(before => ({ ...before, Yours: undefined }));
    setLevel(scan.level);
  }, [scan]);
  useEffect(() => {
    if (!scan) return;
    const isBone = scan.kind === 'CT' && level >= BONE_LEVEL;
    const color = scan.kind !== 'CT' ? PERGB(255, 160, 166, 176) : isBone ? PERGB(255, 232, 224, 200) : PERGB(255, 222, 184, 150);
    build({ level, color, smallestPiece: isBone ? SMALLEST_BONE : undefined, closed: scan.kind !== 'CT' });
  }, [scan, level, build]);

  const layer: Layer | undefined = source === 'Yours' ? own : head?.layers[source];
  const surface = source === 'Yours' ? ownSurface : head?.surfaces[solid];
  const window = layer && (windows[source] ?? layer.window);
  const setWindow = (changed: Window) => setWindows({ ...windows, [source]: changed });

  const lengths = useMemo(() => layer?.volume.size.map((n, axis) => (n - 1) * layer.volume.spacing[axis]) as Triple | undefined, [layer?.volume.size, layer?.volume.spacing]);

  const files = (label: string, folder: boolean) => (
    <label className={folder ? 'button folder' : 'button'}>
      {label}
      <input
        type="file" multiple {...(folder && { webkitdirectory: '' })}
        onChange={event => {
          const chosen = [...event.target.files ?? []];
          if (chosen.length > 0) open(chosen);
          event.target.value = '';
        }}
      />
    </label>
  );

  return (
    <ThemeProvider value={light ? THEMES.Light : THEMES.Dark}>
      <main {...handlers} data-dragging={dragging}>
        <header>
          <h1>React CT and MRI Viewer with Charts</h1>
          <p>
            <a href="https://gigasoft.com/react-chart-library">React chart library by Gigasoft</a>
            <a href="https://github.com/GigasoftInc/react-ct-mri-dicom-nifti-viewer-proessentials">Source on GitHub</a>
          </p>
          <strong>Not for diagnostic use</strong>
          <button aria-pressed={light} onClick={() => setLight(!light)}>Light theme</button>
        </header>
        {!layer || !window || !lengths || webGpu === undefined
          ? <p className="notice" role="status">{headError ?? (headProgress < 1 ? `Loading the scans, ${Math.round(headProgress * 100)} %` : 'Building the surfaces ...')}</p>
          : (
            <PositionProvider key={source === 'Yours' ? `scan ${lengths.join()}` : 'head'} lengths={lengths} start={[lengths[0] / 2, lengths[1] / 2, lengths[2] * 0.64]}>
              <div className="controls">
                <div role="group" aria-label="Picture">
                  {(['CT', 'MRI', 'Photos'] as const).map(name => (
                    <button key={name} aria-pressed={source === name} onClick={() => setSource(name)}>{name}</button>
                  ))}
                  {own && <button aria-pressed={source === 'Yours'} onClick={() => setSource('Yours')}>Your scan</button>}
                </div>
                <div role="group" aria-label="Open your own scan">
                  {files('Open DICOM or NIfTI files', false)}
                  {files('Open a folder', true)}
                  {progress !== undefined && <progress value={progress} aria-label="Reading the scan" />}
                </div>
                <div role="group" aria-label="Surface">
                  {source === 'Yours' && scan
                    ? (
                      <label>
                        Surface at {valueText(level, layer.range.highest - layer.range.lowest)} {layer.unit}
                        <input
                          type="range" min={layer.range.lowest} max={layer.window.level + layer.window.width / 2} step={(layer.range.highest - layer.range.lowest) / 500} value={level}
                          onChange={event => setLevel(event.target.valueAsNumber)}
                        />
                      </label>
                    )
                    : (['Skin', 'Skull'] as const).map(name => (
                      <button key={name} aria-pressed={solid === name} onClick={() => setSolid(name)}>{name}</button>
                    ))}
                </div>
                <div role="group" aria-label="Palette">
                  {(Object.keys(PALETTES) as Palette[]).map(name => (
                    <button key={name} className="palette" disabled={layer.photos !== undefined} aria-pressed={palette === name} onClick={() => setPalette(name)}>
                      <span style={{ background: gradient(name) }} />{name}
                    </button>
                  ))}
                </div>
                <div className="positions" role="group" aria-label="Slices"><PositionSliders layer={layer} /></div>
              </div>
              {error && <p role="alert">{error}</p>}
              {source === 'Yours' && scan && scan.notes.length > 0 && <p className="notes">{scan.notes.join(' ')}</p>}
              <ScanViewer layer={layer} surface={surface} palette={palette} window={window} onWindow={setWindow} webGpu={webGpu} />
            </PositionProvider>
          )}
        <footer>
          {source === 'Yours'
            ? 'Your scan stays in this browser. Nothing is sent, and the name and data of a patient are never read.'
            : 'Open or drop DICOM or NIfTI files to see your own scan, it stays in this browser. Head: courtesy of the U.S. National Library of Medicine, which has not endorsed this page.'}
        </footer>
      </main>
    </ThemeProvider>
  );
}
