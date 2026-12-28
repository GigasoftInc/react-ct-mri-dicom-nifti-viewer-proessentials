import type { Triple, Values, VolumeData } from './volume';

export interface Scan {
  volume: VolumeData;
  /** CT has Hounsfield units, the values of an MRI have no unit. */
  kind: 'CT' | 'MRI' | 'other';
  /** What the visitor should know, for example that missing slices were filled in. */
  notes: string[];
}

export type Progress = (share: number) => void;

/** More than that is too much for the memory of a browser tab. */
export const MOST_BYTES = 1.2e9;

interface Block {
  values: Values;
  size: Triple;
  spacing: Triple;
  /** Where the three axes of the file go: to the left side of the patient, to the back, up. */
  directions: [Triple, Triple, Triple];
}

const ORDERS: Triple[] = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

/** Turns the voxels of a file, so that x goes to the left side of the patient, y to the back and z up. The values themselves stay as they are. */
export function turnToPatient({ values, size, spacing, directions }: Block) {
  // Which axis of the file is closest to each axis of the patient.
  const fit = (order: Triple) => order.reduce((sum, axis, i) => sum + Math.abs(directions[axis][i]), 0);
  const order = ORDERS.reduce((best, next) => (fit(next) > fit(best) + 1e-9 ? next : best));
  const backwards = order.map((axis, i) => directions[axis][i] < 0);
  const tilt = Math.max(...order.map((axis, i) => Math.acos(Math.min(1, Math.abs(directions[axis][i]) / Math.hypot(...directions[axis]))))) * 180 / Math.PI;

  const turned = {
    size: order.map(axis => size[axis]) as Triple,
    spacing: order.map(axis => spacing[axis]) as Triple,
    tilt,
  };
  if (order.every((axis, i) => axis === i) && !backwards.includes(true)) return { ...turned, values };

  const steps = [1, size[0], size[0] * size[1]];
  const [stepX, stepY, stepZ] = order.map((axis, i) => (backwards[i] ? -steps[axis] : steps[axis]));
  const first = order.reduce((sum, axis, i) => sum + (backwards[i] ? (size[axis] - 1) * steps[axis] : 0), 0);
  const [width, height, depth] = turned.size;
  const result = values.slice();
  let to = 0;
  for (let z = 0; z < depth; z++)
    for (let y = 0; y < height; y++) {
      let from = first + z * stepZ + y * stepY;
      for (let x = 0; x < width; x++, from += stepX) result[to++] = values[from];
    }
  return { ...turned, values: result };
}

/** A scan begins at 0 mm. */
export function place(size: Triple, spacing: Triple) {
  const lengths = size.map((n, i) => (n - 1) * spacing[i]) as Triple;
  return { origin: [0, 0, 0] as Triple, box: { center: lengths.map(length => length / 2) as Triple, longest: Math.max(...lengths) } };
}

export function tiltNote(tilt: number) {
  return tilt > 1 ? [`The scan is tilted by ${tilt.toFixed(0)} degrees. The slices follow the scan, not the exact axes of the body.`] : [];
}
