import { useEffect, useState } from 'react';
import { PERGB } from 'proessentials-react';
import { createLayer, type Layer } from './layer';
import { PhotoStack } from './photoStack';
import type { Reply, Request, Surface, SurfaceOptions } from './scan.worker';
import { Volume, type Triple } from './volume';

export interface Head {
  layers: Record<'CT' | 'MRI' | 'Photos', Layer>;
  surfaces: Record<'Skin' | 'Skull', Surface>;
}

const FILES = ['head-ct.raw.gz', 'head-mri.raw.gz', 'head-photos.zip'];
const SIZE: Triple = [198, 246, 233];
const PHOTO_SPACING = 0.6;

/** Hounsfield units where skin and bone begin. The lower jaw and the vertebrae are bones of their own, smaller pieces are left out. */
const SKIN: SurfaceOptions = { level: -300, color: PERGB(255, 222, 184, 150) };
const SKULL: SurfaceOptions = { level: 300, color: PERGB(255, 232, 224, 200), smallestPiece: 2000 };

const MRI_WINDOW = { level: 95, width: 190 };
/** The MRI starts higher than the CT, and at a slant. */
const MRI_START = 11;

/** One head as CT, MRI and photos, all three in the same place. */
export function useHead() {
  const [head, setHead] = useState<Head>();
  /** From 0 to 1 while the files are loaded. */
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const abort = new AbortController();
    loadHead(abort.signal, setProgress).then(setHead, (reason: Error) => {
      if (!abort.signal.aborted) setError(reason.message);
    });
    return () => abort.abort();
  }, []);

  return { head, progress, error };
}

async function loadHead(signal: AbortSignal, onProgress: (share: number) => void): Promise<Head> {
  const [ctFile, mriFile, photoFile] = await download(signal, onProgress);
  const grid = { size: SIZE, spacing: [1, 1, 1] as Triple };
  const ct = new Volume({ ...grid, values: new Uint8Array(ctFile), slope: 8, intercept: -500 });
  const mri = new Volume({ ...grid, values: new Uint8Array(mriFile) });

  const [skin, skull, photos] = await Promise.all([
    buildSurface(ct, SKIN, signal), buildSurface(ct, SKULL, signal), PhotoStack.fromZip(photoFile, PHOTO_SPACING),
  ]);
  const layer = { ...createLayer(ct, true), body: skin };
  return {
    layers: { CT: layer, MRI: { ...createLayer(mri, false), window: MRI_WINDOW, body: skin, emptyBelow: MRI_START }, Photos: { ...layer, photos } },
    surfaces: { Skin: skin, Skull: skull },
  };
}

async function download(signal: AbortSignal, onProgress: (share: number) => void) {
  const responses = await Promise.all(FILES.map(name => fetch(`./data/${name}`, { signal })));
  if (responses.some(response => !response.ok)) throw new Error('The scans could not be loaded.');
  const total = responses.reduce((sum, response) => sum + Number(response.headers.get('content-length')), 0);
  let received = 0;
  return Promise.all(responses.map(async response => {
    const parts: Uint8Array<ArrayBuffer>[] = [];
    const reader = response.body!.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      parts.push(part.value);
      received += part.value.length;
      if (total > 0) onProgress(Math.min(1, received / total));
    }
    const file = new Blob(parts);
    // Some servers unpack the files themselves.
    const [first, second] = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    const packed = first === 0x1f && second === 0x8b;
    return new Response(packed ? file.stream().pipeThrough(new DecompressionStream('gzip')) : file).arrayBuffer();
  }));
}

/** Each surface in a worker of its own, both at the same time. */
function buildSurface(volume: Volume, options: SurfaceOptions, signal: AbortSignal) {
  return new Promise<Surface>((resolve, reject) => {
    const worker = new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' });
    const end = (finish: () => void) => {
      worker.terminate();
      finish();
    };
    signal.addEventListener('abort', () => end(() => reject(signal.reason)));
    worker.onerror = () => end(() => reject(new Error('The surface could not be built.')));
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (data.kind === 'surface' && data.surface) end(() => resolve(data.surface!));
      else if (data.kind === 'failed') end(() => reject(new Error(data.message)));
    };
    const send = (request: Request) => worker.postMessage(request);
    send({ kind: 'grid', volume: volume.data() });
    send({ kind: 'surface', options });
  });
}
