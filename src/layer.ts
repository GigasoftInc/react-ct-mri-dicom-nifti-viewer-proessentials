import type { OpenScan } from './openScan';
import type { Window } from './palettes';
import type { PhotoStack } from './photoStack';
import type { Surface } from './scan.worker';
import { Volume } from './volume';

/** One kind of picture of the same body: its values, and what the charts need to know about them. */
export interface Layer {
  volume: Volume;
  /** Hounsfield units for a CT, nothing for an MRI. */
  unit: string;
  histogram: OpenScan['histogram'];
  /** The values that matter, without the few highest ones. */
  range: { lowest: number; highest: number };
  window: Window;
  /** The outline of the body, a solid without holes. Not known while it is built. */
  body?: Pick<Surface, 'solid' | 'level'>;
  /** Up to this height in mm a value of 0 means that nothing was measured. */
  emptyBelow?: number;
  /** Shown instead of the values. */
  photos?: PhotoStack;
}

export function createLayer(volume: Volume, isCt: boolean, histogram = volume.histogram()): Layer {
  const range = { lowest: histogram.lowest, highest: valueAt(histogram, 0.9999) };
  const highest = valueAt(histogram, 0.997);
  return {
    volume, histogram, range,
    unit: isCt ? 'HU' : '',
    window: isCt ? { level: 250, width: 1100 } : { level: (range.lowest + highest) / 2, width: highest - range.lowest || 1 },
  };
}

/** The value that this share of the voxels does not reach. */
function valueAt({ lowest, highest, counts }: OpenScan['histogram'], share: number) {
  const total = counts.reduce((sum, count) => sum + count, 0);
  let sum = 0;
  const bin = counts.findIndex(count => (sum += count) >= total * share);
  return lowest + (bin + 1) / counts.length * (highest - lowest);
}
