import { MOST_BYTES, place, tiltNote, turnToPatient, type Progress, type Scan } from './scan';
import type { Triple, Values } from './volume';

/** What a DICOM file says about its picture. Name, birth date and all other fields about the patient are skipped, they are never read. */
interface Slice {
  file: Blob;
  series: string;
  modality: string;
  rows: number;
  columns: number;
  bits: number;
  storedBits: number;
  signed: boolean;
  slope: number;
  intercept: number;
  /** Between rows and between columns, in mm. */
  spacing: [number, number];
  /** Of the first pixel, in mm. */
  position: Triple;
  /** Along a row, and down a column. */
  axes: [Triple, Triple];
  pixelStart: number;
  /** Place along the stack of slices, in mm. */
  along: number;
}

const FIRST_PART = 131072;
const UNDEFINED = 0xffffffff;
const IMPLICIT = '1.2.840.10008.1.2';
const EXPLICIT = '1.2.840.10008.1.2.1';
const LONG_TYPES = new Set(['OB', 'OW', 'OF', 'OD', 'OL', 'OV', 'SQ', 'UC', 'UR', 'UT', 'UN', 'SV', 'UV']);

/** Why a file cannot be used. */
class Unusable extends Error {}

const NO_PICTURE = 'No DICOM pictures were found. Please choose all files of a CT or MRI series, or one NIfTI file.';
const COMPRESSED = 'These DICOM files are compressed, and this viewer reads only uncompressed ones. The free program dcm2niix turns the folder into a NIfTI file, that works.';
const NO_PLACE = 'These DICOM pictures do not say where they are in the body, so they are no slices of a CT or MRI scan.';
const SEVERAL = 'These DICOM files have several pictures in one file, that is not supported. The free program dcm2niix turns them into a NIfTI file, that works.';
const COLOR = 'These DICOM pictures are in color, that is not supported.';

/** Reads the slices of a CT or MRI series, sorts them by their place in the body and stacks them. The files can come in any order. */
export async function readDicom(files: Blob[], onProgress: Progress): Promise<Scan> {
  const found: Slice[] = [];
  const reasons: string[] = [];
  await inParallel(files, async (file, done) => {
    try {
      found.push(await readHeader(file));
    } catch (error) {
      if (!(error instanceof Unusable)) throw error;
      reasons.push(error.message);
    }
    onProgress(done * 0.3);
  });
  if (found.length === 0) throw new Error(reasons.find(reason => reason !== NO_PICTURE) ?? NO_PICTURE);

  const notes: string[] = [];
  const series = groupBySeries(found);
  if (series.length > 1) notes.push(`${series.length} series were found, the one with the most slices is shown.`);
  const slices = sortAlongStack(series[0]);
  if (slices.length < 3) throw new Error('Only one or two slices were found. Please choose all files of the series.');

  const { rows, columns, axes, spacing, modality } = slices[0];
  const { layers, distance, missing } = findLayers(slices.map(({ along }) => along));
  const depth = layers[layers.length - 1] + 1;
  if (missing > 0) notes.push(`${missing} missing ${missing === 1 ? 'slice was' : 'slices were'} filled in from the neighbors.`);

  const { values, slope, intercept, put } = createValues(slices, rows * columns * depth);
  await inParallel(slices, async (slice, done) => {
    const i = slices.indexOf(slice);
    const end = slice.pixelStart + rows * columns * slice.bits / 8;
    put(slice, new DataView(await slice.file.slice(slice.pixelStart, end).arrayBuffer()), layers[i] * rows * columns);
    onProgress(0.3 + done * 0.7);
  });
  fillMissing(values, layers, rows * columns);

  const turned = turnToPatient({
    values,
    size: [columns, rows, depth],
    spacing: [spacing[1], spacing[0], distance],
    directions: [axes[0], axes[1], cross(...axes)],
  });
  return {
    volume: { size: turned.size, spacing: turned.spacing, values: turned.values, slope, intercept, ...place(turned.size, turned.spacing) },
    kind: modality === 'CT' ? 'CT' : modality === 'MR' ? 'MRI' : 'other',
    notes: [...notes, ...tiltNote(turned.tilt)],
  };
}

/** Eight files at a time. */
async function inParallel<Item>(items: Item[], work: (item: Item, done: number) => Promise<void>) {
  let next = 0, finished = 0;
  await Promise.all(Array.from({ length: Math.min(8, items.length) }, async () => {
    while (next < items.length) await work(items[next++], ++finished / items.length);
  }));
}

async function readHeader(file: Blob): Promise<Slice> {
  try {
    return parseHeader(file, new DataView(await file.slice(0, FIRST_PART).arrayBuffer()));
  } catch (error) {
    // The header can be longer than the first part.
    if (!(error instanceof RangeError)) throw error;
    if (file.size <= FIRST_PART) throw new Unusable(NO_PICTURE);
  }
  try {
    return parseHeader(file, new DataView(await file.arrayBuffer()));
  } catch (error) {
    throw error instanceof RangeError ? new Unusable(NO_PICTURE) : error;
  }
}

/** Goes from field to field up to the pixels. Reading beyond the end throws a RangeError. */
function parseHeader(file: Blob, view: DataView): Slice {
  const text = (at: number, length: number) => {
    let result = '';
    for (let i = 0; i < length; i++) {
      const code = view.getUint8(at + i);
      if (code !== 0) result += String.fromCharCode(code);
    }
    return result.trim();
  };

  let at = view.byteLength > 132 && text(128, 4) === 'DICM' ? 132 : 0;
  // Old files begin at once with a field of group 2 or 8.
  if (at === 0 && !(view.byteLength > 8 && [2, 8].includes(view.getUint16(0, true)))) throw new Unusable(NO_PICTURE);
  let syntax = at === 0 && !/^[A-Z]{2}$/.test(text(4, 2)) ? IMPLICIT : EXPLICIT;

  /** Where the next field has its value, and how long it is. */
  function field(at: number, implicit: boolean) {
    const group = view.getUint16(at, true), element = view.getUint16(at + 2, true);
    if (group === 0xfffe || implicit) return { group, element, start: at + 8, length: view.getUint32(at + 4, true) };
    if (LONG_TYPES.has(text(at + 4, 2))) return { group, element, start: at + 12, length: view.getUint32(at + 8, true) };
    return { group, element, start: at + 8, length: view.getUint16(at + 6, true) };
  }

  /** A list of unknown length ends with a mark, and can have lists inside. */
  function skipList(at: number, implicit: boolean): number {
    for (;;) {
      const { group, element, start, length } = field(at, implicit);
      if (group === 0xfffe && (element === 0xe0dd || element === 0xe00d)) return start;
      at = length === UNDEFINED ? skipList(start, implicit) : start + length;
    }
  }

  const slice = { file, series: '', modality: '', storedBits: 0, signed: false, slope: 1, intercept: 0, along: 0 } as Partial<Slice>;
  let samples = 1, frames = 1;
  for (;;) {
    const implicit = syntax === IMPLICIT && view.getUint16(at, true) !== 2;
    const { group, element, start, length } = field(at, implicit);
    const whole = () => view.getUint16(start, true);
    const string = () => text(start, length);
    const numbers = () => string().split('\\').map(Number);

    switch (group * 0x10000 + element) {
      case 0x00020010: syntax = string(); break;
      case 0x00080060: slice.modality = string(); break;
      case 0x0020000e: slice.series = string(); break;
      case 0x00200032: slice.position = numbers() as Triple; break;
      case 0x00200037: {
        const [a, b, c, d, e, f] = numbers();
        slice.axes = [[a, b, c], [d, e, f]];
        break;
      }
      case 0x00280002: samples = whole(); break;
      case 0x00280008: frames = Number(string()) || 1; break;
      case 0x00280010: slice.rows = whole(); break;
      case 0x00280011: slice.columns = whole(); break;
      case 0x00280030: slice.spacing = numbers() as [number, number]; break;
      case 0x00280100: slice.bits = whole(); break;
      case 0x00280101: slice.storedBits = whole(); break;
      case 0x00280103: slice.signed = whole() === 1; break;
      case 0x00281052: slice.intercept = numbers()[0]; break;
      case 0x00281053: slice.slope = numbers()[0] || 1; break;
      case 0x7fe00010: {
        if (length === UNDEFINED || (syntax !== IMPLICIT && syntax !== EXPLICIT)) throw new Unusable(COMPRESSED);
        if (samples !== 1) throw new Unusable(COLOR);
        if (frames !== 1) throw new Unusable(SEVERAL);
        const { rows, columns, bits, position, axes, spacing } = slice;
        const complete = [...(position ?? [NaN]), ...(axes ?? [[NaN]]).flat(), ...(spacing ?? [NaN])].every(Number.isFinite);
        if (!complete || !rows || !columns || (bits !== 8 && bits !== 16)) throw new Unusable(NO_PLACE);
        if (length < rows * columns * bits / 8 || start + length > file.size) throw new Unusable('A DICOM file is not complete.');
        return { ...slice, storedBits: slice.storedBits || bits, pixelStart: start } as Slice;
      }
    }
    // The pixels of a compressed file can come in a form that is not known here.
    if (group > 0x7fe0) throw new Unusable(NO_PICTURE);
    at = length === UNDEFINED ? skipList(start, implicit) : start + length;
  }
}

/** Slices that belong together, the largest series first. */
function groupBySeries(slices: Slice[]) {
  const groups = new Map<string, Slice[]>();
  for (const slice of slices) {
    const { series, rows, columns, axes } = slice;
    const key = [series, rows, columns, ...axes.flat().map(value => value.toFixed(2))].join();
    groups.set(key, [...(groups.get(key) ?? []), slice]);
  }
  return [...groups.values()].sort((a, b) => b.length - a.length);
}

function cross([a, b, c]: Triple, [d, e, f]: Triple): Triple {
  return [b * f - c * e, c * d - a * f, a * e - b * d];
}

function sortAlongStack(slices: Slice[]) {
  const normal = cross(...slices[0].axes);
  for (const slice of slices) slice.along = slice.position.reduce((sum, value, i) => sum + value * normal[i], 0);
  slices.sort((a, b) => a.along - b.along);
  // The same place twice, for example with two contrasts: the first one counts.
  return slices.filter(({ along }, i) => i === 0 || along - slices[i - 1].along > 0.01);
}

/** The layer for each slice when all layers have the same distance. Where slices are missing, layers stay empty. */
export function findLayers(along: number[]) {
  const gaps = along.slice(1).map((value, i) => value - along[i]).sort((a, b) => a - b);
  const total = along[along.length - 1] - along[0];
  const middle = gaps[gaps.length >> 1];
  if (gaps[0] > middle * 0.9 && gaps[gaps.length - 1] < middle * 1.1)
    return { layers: along.map((_, i) => i), distance: total / (along.length - 1), missing: 0 };

  const small = gaps[Math.floor(gaps.length * 0.1)];
  const usual = gaps.filter(gap => Math.abs(gap - small) < small * 0.1);
  const last = Math.round(total / (usual.reduce((sum, gap) => sum + gap, 0) / usual.length));
  const distance = total / last;
  const layers = along.map(value => Math.round((value - along[0]) / distance));
  return { layers, distance, missing: last + 1 - new Set(layers).size };
}

/** Memory for all layers in the smallest form that keeps every value, and a function that writes a slice into it. */
function createValues(slices: Slice[], count: number) {
  const { bits, signed, slope, intercept } = slices[0];
  const storedBits = Math.max(...slices.map(slice => slice.storedBits));
  const same = slices.every(slice => slice.bits === bits && slice.signed === signed && slice.slope === slope && slice.intercept === intercept);
  const lowest = signed ? -(2 ** (storedBits - 1)) : 0, highest = signed ? 2 ** (storedBits - 1) - 1 : 2 ** storedBits - 1;
  // Most CT scans: whole numbers that only have to be moved.
  const moved = same && slope === 1 && Number.isInteger(intercept) && lowest + intercept >= -32768 && highest + intercept <= 32767;

  const List = moved ? Int16Array : !same ? Float32Array : bits === 8 && !signed ? Uint8Array : signed ? Int16Array : Uint16Array;
  if (count * List.BYTES_PER_ELEMENT > MOST_BYTES) throw new Error('This scan is too large for a browser.');
  const values: Values = new List(count);

  function put(slice: Slice, pixels: DataView, to: number) {
    const mask = 2 ** slice.storedBits - 1, half = 2 ** (slice.storedBits - 1);
    const wide = slice.bits === 16, number = slice.rows * slice.columns;
    const add = moved ? intercept : 0;
    for (let i = 0; i < number; i++) {
      // Bits above the stored ones can have something else in them.
      let value = (wide ? pixels.getUint16(i * 2, true) : pixels.getUint8(i)) & mask;
      if (slice.signed && value >= half) value -= 2 * half;
      values[to + i] = same ? value + add : value * slice.slope + slice.intercept;
    }
  }
  return { values, slope: same && !moved ? slope : 1, intercept: same && !moved ? intercept : 0, put };
}

/** Empty layers get the values between their neighbors. */
function fillMissing(values: Values, layers: number[], layer: number) {
  layers.forEach((above, k) => {
    const below = k === 0 ? above : layers[k - 1];
    for (let empty = below + 1; empty < above; empty++) {
      const share = (empty - below) / (above - below);
      for (let i = 0; i < layer; i++) {
        const low = values[below * layer + i];
        values[empty * layer + i] = low + (values[above * layer + i] - low) * share;
      }
    }
  });
}
