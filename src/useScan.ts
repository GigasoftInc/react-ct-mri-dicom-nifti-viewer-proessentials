import { useCallback, useEffect, useRef, useState } from 'react';
import type { OpenScan } from './openScan';
import type { Reply, Request, Surface, SurfaceOptions } from './scan.worker';

/** Voxels for the 3D surface. A phone has less memory and a smaller screen. */
const mostVoxels = () => (Math.min(window.innerWidth, window.innerHeight) < 600 ? 2e6 : 8e6);

/** Opens scans in a worker, so that the page does not stop. Another scan ends the one before. */
export function useScan() {
  const [scan, setScan] = useState<OpenScan>();
  const [surface, setSurface] = useState<Surface>();
  /** The surface at the level where the body begins. It stays while the surface gets another level. */
  const [body, setBody] = useState<Surface>();
  /** From 0 to 1 while files are read. */
  const [progress, setProgress] = useState<number>();
  const [error, setError] = useState<string>();
  /** Has the grid of the scan that is shown. */
  const worker = useRef<Worker>(undefined);
  /** Reads the next scan. The one before stays until it is ready. */
  const reader = useRef<Worker>(undefined);
  /** The next surface, while the worker still builds one. Only the last one counts. */
  const building = useRef(false);
  const next = useRef<SurfaceOptions>(undefined);

  useEffect(() => () => {
    worker.current?.terminate();
    reader.current?.terminate();
    worker.current = reader.current = undefined;
  }, []);

  const build = useCallback((options: SurfaceOptions) => {
    if (building.current) {
      next.current = options;
      return;
    }
    building.current = true;
    send(worker.current, { kind: 'surface', options });
  }, []);

  const open = useCallback((files: File[]) => {
    reader.current?.terminate();
    const opening = new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' });
    reader.current = opening;
    setError(undefined);
    setProgress(0);
    let bodyLevel: number;

    const failed = (message: string) => {
      if (opening === reader.current) {
        opening.terminate();
        reader.current = undefined;
        setProgress(undefined);
      }
      building.current = false;
      setError(message);
    };
    opening.onerror = () => failed('This scan could not be read.');
    opening.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (data.kind === 'progress') setProgress(data.share);
      else if (data.kind === 'failed') failed(data.message);
      else if (data.kind === 'scan') {
        worker.current?.terminate();
        worker.current = opening;
        reader.current = undefined;
        building.current = false;
        next.current = undefined;
        setProgress(undefined);
        setSurface(undefined);
        setBody(undefined);
        bodyLevel = data.scan.level;
        setScan(data.scan);
      } else {
        building.current = false;
        setSurface(data.surface);
        if (data.surface?.level === bodyLevel) setBody(data.surface);
        const waiting = next.current;
        next.current = undefined;
        if (waiting) build(waiting);
      }
    };
    send(opening, { kind: 'open', files, mostVoxels: mostVoxels() });
  }, [build]);

  return { scan, surface, body, progress, error, open, build };
}

function send(worker: Worker | undefined, request: Request) {
  worker?.postMessage(request);
}
