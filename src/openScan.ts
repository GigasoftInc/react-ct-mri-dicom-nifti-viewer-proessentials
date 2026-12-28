import { readDicom } from './readDicom';
import { isNifti, readNifti } from './readNifti';
import type { Progress, Scan } from './scan';
import { Volume } from './volume';

export interface OpenScan extends Scan {
  histogram: ReturnType<Volume['histogram']>;
  /** A value between air and body, where the surface can run. */
  level: number;
}

/** The skin in a CT, between air at -1000 and tissue at 0 Hounsfield units. */
const CT_SKIN = -300;

/** Opens the files of a visitor: one NIfTI file, packed or not, or all DICOM files of a series. */
export async function openScan(files: Blob[], onProgress: Progress): Promise<OpenScan> {
  const nifti = files.length === 1 ? await openNifti(files[0], onProgress) : undefined;
  const scan = nifti ?? await readDicom(files, onProgress);

  const histogram = new Volume(scan.volume).histogram();
  // A NIfTI file does not say what kind of scan it is. Only a CT has air far below zero.
  const kind = scan.kind === 'other' && histogram.lowest <= -500 ? 'CT' : scan.kind;
  return { ...scan, kind, histogram, level: kind === 'CT' ? CT_SKIN : findLevel(histogram) };
}

async function openNifti(file: Blob, onProgress: Progress) {
  const start = new DataView(await file.slice(0, 352).arrayBuffer());
  if (start.byteLength < 4) throw new Error('This file is empty.');
  const first = start.getUint32(0);
  if (first === 0x504b0304) throw new Error('This is a zip file. Please unpack it first and choose the files inside.');
  if (first >>> 16 === 0x1f8b) {
    const buffer = await unpack(file, onProgress);
    if (!isNifti(new DataView(buffer))) throw new Error('This packed file is no NIfTI scan.');
    return readNifti(buffer, share => onProgress(0.7 + share * 0.3));
  }
  return isNifti(start) ? readNifti(await file.arrayBuffer(), onProgress) : undefined;
}

async function unpack(file: Blob, onProgress: Progress) {
  let read = 0;
  const count = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      read += chunk.length;
      onProgress(read / file.size * 0.7);
      controller.enqueue(chunk);
    },
  });
  try {
    return await new Response(file.stream().pipeThrough(count).pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  } catch {
    throw new Error('This packed file cannot be opened. It may be damaged, or too large for a browser.');
  }
}

/** The best border between dark and bright values (Otsu), moved towards the dark side, because skin is darker than what is inside. */
export function findLevel({ lowest, highest, counts }: OpenScan['histogram']) {
  const total = counts.reduce((sum, count) => sum + count, 0);
  const sum = counts.reduce((result, count, i) => result + count * i, 0);
  let below = 0, sumBelow = 0, best = 0, border = 0;
  counts.forEach((count, i) => {
    below += count;
    sumBelow += count * i;
    const above = total - below;
    if (below === 0 || above === 0) return;
    const contrast = below * above * (sumBelow / below - (sum - sumBelow) / above) ** 2;
    if (contrast > best) [best, border] = [contrast, i + 0.5];
  });
  return lowest + border * 0.5 / (counts.length - 1) * (highest - lowest);
}
