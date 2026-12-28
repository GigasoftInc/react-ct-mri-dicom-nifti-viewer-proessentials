import { MOST_BYTES, place, tiltNote, turnToPatient, type Progress, type Scan } from './scan';
import type { Triple, Values } from './volume';

const HEADER = 348;

/** The types that values can have. Those with sameList are in the file as they are in the list. */
const TYPES: Record<number, { bytes: number; sameList?: true; read: (view: DataView, at: number, little: boolean) => number; List: new (count: number) => Values }> = {
  2: { bytes: 1, sameList: true, read: (view, at) => view.getUint8(at), List: Uint8Array },
  4: { bytes: 2, sameList: true, read: (view, at, little) => view.getInt16(at, little), List: Int16Array },
  8: { bytes: 4, read: (view, at, little) => view.getInt32(at, little), List: Float32Array },
  16: { bytes: 4, sameList: true, read: (view, at, little) => view.getFloat32(at, little), List: Float32Array },
  64: { bytes: 8, read: (view, at, little) => view.getFloat64(at, little), List: Float32Array },
  256: { bytes: 1, read: (view, at) => view.getInt8(at), List: Int16Array },
  512: { bytes: 2, sameList: true, read: (view, at, little) => view.getUint16(at, little), List: Uint16Array },
  768: { bytes: 4, read: (view, at, little) => view.getUint32(at, little), List: Float32Array },
};

/** Whether the first bytes are those of a NIfTI file. */
export function isNifti(start: DataView) {
  return start.byteLength >= HEADER && (start.getInt32(0, true) === HEADER || start.getInt32(0, false) === HEADER) && 'n'.charCodeAt(0) === start.getUint8(344);
}

/** Reads one NIfTI file, unpacked. */
export function readNifti(buffer: ArrayBuffer, onProgress: Progress): Scan {
  const view = new DataView(buffer);
  const little = view.getInt32(0, true) === HEADER;
  const short = (at: number) => view.getInt16(at, little);
  const float = (at: number) => view.getFloat32(at, little);
  if (view.getUint8(345) !== '+'.charCodeAt(0)) throw new Error('This NIfTI scan has its values in a second file. Please save it as one .nii file.');

  const size = [1, 2, 3].map(i => Math.max(1, short(40 + i * 2))) as Triple;
  const type = TYPES[short(70)];
  if (!type) throw new Error('The values of this NIfTI file have a form that is not supported, for example colors.');
  if (Math.min(...size) < 3) throw new Error('This NIfTI file has only one or two slices.');
  const count = size[0] * size[1] * size[2];
  const start = float(108);
  if (start + count * type.bytes > buffer.byteLength) throw new Error('This NIfTI file is not complete.');
  if (count * type.List.prototype.BYTES_PER_ELEMENT > MOST_BYTES) throw new Error('This scan is too large for a browser.');

  const notes: string[] = [];
  const others = [4, 5, 6, 7].reduce((product, i) => product * (short(40) >= i ? Math.max(1, short(40 + i * 2)) : 1), 1);
  if (others > 1) notes.push(`This file has ${others} scans, the first one is shown.`);

  const { directions, spacing } = findDirections(short, float, notes);
  const values = readValues(buffer, view, start, count, type, little, onProgress);
  const turned = turnToPatient({ values, size, spacing, directions });
  // 0 means that the values are not scaled.
  const slope = Number.isFinite(float(112)) && float(112) !== 0 ? float(112) : 1;
  const intercept = slope !== 1 || float(112) === 1 ? float(116) || 0 : 0;
  onProgress(1);
  return {
    volume: { size: turned.size, spacing: turned.spacing, values: turned.values, slope, intercept, ...place(turned.size, turned.spacing) },
    // The file does not say what kind of scan it is.
    kind: 'other',
    notes: [...notes, ...tiltNote(turned.tilt)],
  };
}

function readValues(buffer: ArrayBuffer, view: DataView, start: number, count: number, type: (typeof TYPES)[number], little: boolean, onProgress: Progress): Values {
  // The usual case needs no copy: the list looks directly into the file.
  if (type.sameList && little && start % type.bytes === 0) return new (type.List as unknown as new (buffer: ArrayBuffer, start: number, count: number) => Values)(buffer, start, count);

  const values = new type.List(count);
  for (let i = 0; i < count; i++) {
    values[i] = type.read(view, start + i * type.bytes, little);
    if ((i & 0x3fffff) === 0) onProgress(i / count);
  }
  return values;
}

/** NIfTI counts to the right, to the front and up. DICOM and this viewer count to the left, to the back and up. */
const toPatient = ([right, front, up]: Triple): Triple => [-right, -front, up];

function findDirections(short: (at: number) => number, float: (at: number) => number, notes: string[]) {
  const spacing = [1, 2, 3].map(i => Math.abs(float(76 + i * 4)) || 1) as Triple;
  const [bySpace, byRows] = [short(252), short(254)];

  if (byRows > 0) {
    const row = (at: number) => [float(at), float(at + 4), float(at + 8)];
    const rows = [row(280), row(296), row(312)];
    const columns = [0, 1, 2].map(i => rows.map(values => values[i]) as Triple);
    const lengths = columns.map(column => Math.hypot(...column)) as Triple;
    if (lengths.every(length => length > 0))
      return { spacing: lengths, directions: columns.map((column, i) => toPatient(column.map(value => value / lengths[i]) as Triple)) as [Triple, Triple, Triple] };
  }
  if (bySpace > 0) {
    const [b, c, d] = [float(256), float(260), float(264)];
    const a = Math.sqrt(Math.max(0, 1 - b * b - c * c - d * d));
    const last = float(76) < 0 ? -1 : 1;
    const directions: [Triple, Triple, Triple] = [
      [a * a + b * b - c * c - d * d, 2 * (b * c + a * d), 2 * (b * d - a * c)],
      [2 * (b * c - a * d), a * a + c * c - b * b - d * d, 2 * (c * d + a * b)],
      [2 * (b * d + a * c) * last, 2 * (c * d - a * b) * last, (a * a + d * d - b * b - c * c) * last],
    ];
    return { spacing, directions: directions.map(toPatient) as [Triple, Triple, Triple] };
  }
  notes.push('This file does not say which side is left. Left and right can be the wrong way round.');
  return { spacing, directions: [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(direction => toPatient(direction as Triple)) as [Triple, Triple, Triple] };
}
