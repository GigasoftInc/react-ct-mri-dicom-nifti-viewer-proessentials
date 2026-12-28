import { openScan, type OpenScan } from './openScan';
import { buildSurface, type MeshData } from './surfaceMesh';
import { Volume, type VolumeData } from './volume';

export interface SurfaceOptions {
  level: number;
  color: number;
  /** Also keeps separate pieces with at least this many voxels. Without it only the largest one. */
  smallestPiece?: number;
  /** Fills openings too. In an MRI bone is as dark as air, so the skull would be open to the outside. */
  closed?: boolean;
}

export interface Surface extends SurfaceOptions {
  /** The solid that the surface belongs to, without loose pieces. */
  solid: VolumeData;
  mesh: MeshData;
}

export type Request =
  | { kind: 'open'; files: Blob[]; mostVoxels: number }
  /** A scan that is open already, only for its surface. */
  | { kind: 'grid'; volume: VolumeData }
  | { kind: 'surface'; options: SurfaceOptions };

export type Reply =
  | { kind: 'progress'; share: number }
  | { kind: 'scan'; scan: OpenScan }
  /** Without a surface when no voxel reaches the level. */
  | { kind: 'surface'; surface?: Surface }
  | { kind: 'failed'; message: string };

const reply = (message: Reply, transfer: Transferable[] = []) => postMessage(message, { transfer });

/** The slices keep all voxels. The surface comes from this smaller grid, which stays here for the next level. */
let grid: Volume | undefined;
let work = Promise.resolve();

onmessage = ({ data }: MessageEvent<Request>) => {
  // One after the other: a surface needs the scan before.
  work = work.then(() => {
    if (data.kind === 'open') return open(data.files, data.mostVoxels);
    if (data.kind === 'surface') return surface(data.options);
    grid = new Volume(data.volume);
  }).catch((error: Error) => {
    reply({ kind: 'failed', message: error instanceof RangeError ? 'This scan needs more memory than the browser gives.' : error.message });
  });
};

async function open(files: Blob[], mostVoxels: number) {
  let last = 0;
  const scan = await openScan(files, share => {
    if (performance.now() - last < 50) return;
    last = performance.now();
    reply({ kind: 'progress', share });
  });
  // The skin in a CT is smooth and worth a finer grid. The noise of an MRI gets calmer in a coarse one.
  grid = new Volume(scan.volume).reduce(scan.kind === 'CT' ? mostVoxels * 2 : mostVoxels);
  reply({ kind: 'scan', scan }, [scan.volume.values.buffer]);
}

function surface(options: SurfaceOptions) {
  const solid = grid?.isolate(options.level, options.smallestPiece, options.closed);
  if (!solid) return reply({ kind: 'surface' });
  const mesh = buildSurface(solid, options.level, options.color);
  reply({ kind: 'surface', surface: { ...options, solid: solid.data(), mesh } }, [solid.values.buffer, mesh.floats.buffer, mesh.layerStart.buffer]);
}
