export type Values = Uint8Array | Int16Array | Uint16Array | Float32Array;
export type Triple = [x: number, y: number, z: number];

export interface VolumeData {
  /** Voxels along x, y and z. */
  size: Triple;
  /** Distance between voxels in mm. */
  spacing: Triple;
  values: Values;
  /** What a stored value means: value * slope + intercept. */
  slope: number;
  intercept: number;
  /** Place of the first voxel in mm. */
  origin: Triple;
  /** The box that the 3D chart shows, in mm. A smaller grid of the same scan has the same box. */
  box: { center: Triple; longest: number };
}

/** The space of TriangleData goes from -10 to 10. */
const CHART_SIZE = 20;

/** A block of evenly spaced values: a CT or MRI scan, or the scan of a part. x goes to the left side of the patient, y to the back, z up. */
export class Volume implements VolumeData {
  readonly size: Triple;
  readonly spacing: Triple;
  readonly values: Values;
  readonly slope: number;
  readonly intercept: number;
  readonly origin: Triple;
  readonly box: VolumeData['box'];

  constructor({ size, spacing, values, slope = 1, intercept = 0, origin = [0, 0, 0], box }: Pick<VolumeData, 'size' | 'spacing' | 'values'> & Partial<VolumeData>) {
    const count = size[0] * size[1] * size[2];
    if (values.length !== count) throw new Error(`Expected ${count} values, got ${values.length}.`);
    const lengths = size.map((n, i) => (n - 1) * spacing[i]) as Triple;
    this.size = size;
    this.spacing = spacing;
    this.values = values;
    this.slope = slope;
    this.intercept = intercept;
    this.origin = origin;
    this.box = box ?? { center: lengths.map((length, i) => origin[i] + length / 2) as Triple, longest: Math.max(...lengths) };
  }

  /** The value at a place in mm, by linear interpolation. Places outside are moved to the edge. */
  at(x: number, y: number, z: number) {
    const { size: [width, height, depth], spacing, origin, values } = this;
    const px = Math.min(Math.max((x - origin[0]) / spacing[0], 0), width - 1);
    const py = Math.min(Math.max((y - origin[1]) / spacing[1], 0), height - 1);
    const pz = Math.min(Math.max((z - origin[2]) / spacing[2], 0), depth - 1);
    const x0 = px | 0, y0 = py | 0, z0 = pz | 0;
    const fx = px - x0, fy = py - y0, fz = pz - z0;
    const dx = x0 < width - 1 ? 1 : 0, dy = y0 < height - 1 ? width : 0, dz = z0 < depth - 1 ? width * height : 0;
    const i = (z0 * height + y0) * width + x0, j = i + dz;

    const a = values[i] + (values[i + dx] - values[i]) * fx;
    const b = values[i + dy] + (values[i + dy + dx] - values[i + dy]) * fx;
    const c = values[j] + (values[j + dx] - values[j]) * fx;
    const d = values[j + dy] + (values[j + dy + dx] - values[j + dy]) * fx;
    const low = a + (b - a) * fy, high = c + (d - c) * fy;
    return (low + (high - low) * fz) * this.slope + this.intercept;
  }

  /** Where a voxel is in the 3D chart. The y axis of the chart goes up, so it is z here. */
  chartX(x: number) { return this.toChart(x, 0); }
  chartY(z: number) { return this.toChart(z, 2); }
  chartZ(y: number) { return this.toChart(y, 1); }

  private toChart(voxel: number, axis: 0 | 1 | 2) {
    return (this.origin[axis] + voxel * this.spacing[axis] - this.box.center[axis]) * CHART_SIZE / this.box.longest;
  }

  /** Lowest and highest value, and how often the values between them occur. */
  histogram(bins = 256) {
    const { values, slope, intercept } = this;
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < values.length; i++) {
      const value = values[i];
      if (value < low) low = value;
      if (value > high) high = value;
    }
    const counts = new Uint32Array(bins);
    const perBin = (bins - 1) / (high - low || 1);
    for (let i = 0; i < values.length; i++) counts[(values[i] - low) * perBin | 0]++;
    const ends = [low * slope + intercept, high * slope + intercept];
    return { lowest: Math.min(...ends), highest: Math.max(...ends), counts: slope < 0 ? counts.reverse() : counts };
  }

  /** The same scan with fewer voxels, each one the mean of its neighbors. The voxels get about the same length on all sides. */
  reduce(most: number) {
    const { size, spacing, values, slope, intercept, origin } = this;
    const count = size[0] * size[1] * size[2];
    const edge = Math.cbrt(spacing[0] * spacing[1] * spacing[2] * Math.max(1, count / most));
    const step = size.map((n, i) => Math.min(n, Math.max(1, Math.round(edge / spacing[i])))) as Triple;
    while (Math.floor(size[0] / step[0]) * Math.floor(size[1] / step[1]) * Math.floor(size[2] / step[2]) > most) {
      // One more on the side with the shortest steps.
      const lengths = step.map((n, i) => n * spacing[i]);
      step[lengths.indexOf(Math.min(...lengths))]++;
    }
    const [width, height, depth] = size.map((n, i) => Math.floor(n / step[i])) as Triple;
    const result = new Float32Array(width * height * depth);
    const share = slope / (step[0] * step[1] * step[2]);
    for (let z = 0; z < depth * step[2]; z++)
      for (let y = 0; y < height * step[1]; y++) {
        const row = ((z / step[2] | 0) * height + (y / step[1] | 0)) * width;
        let from = (z * size[1] + y) * size[0];
        for (let x = 0; x < width; x++) {
          let sum = 0;
          for (let k = 0; k < step[0]; k++) sum += values[from++];
          result[row + x] += sum * share;
        }
      }
    if (intercept !== 0) for (let i = 0; i < result.length; i++) result[i] += intercept;
    return new Volume({
      size: [width, height, depth],
      spacing: spacing.map((s, i) => s * step[i]) as Triple,
      values: result,
      origin: origin.map((o, i) => o + (step[i] - 1) / 2 * spacing[i]) as Triple,
      box: this.box,
    });
  }

  /**
   * Removes loose pieces and fills closed holes, so a surface of the result shows the outside only.
   * Keeps the largest piece, or every piece with at least this many voxels.
   * Closed: also fills what lies between solid voxels from left to right and from front to back, even if it is open to the outside.
   */
  isolate(level: number, smallestPiece = 0, closed = false) {
    const { size: [width, height, depth], values, slope, intercept } = this;
    const layer = width * height;
    const kept = new Uint8Array(values.length);
    const queue = new Int32Array(values.length);
    const threshold = (level - intercept) / slope;

    /** Marks all voxels that are connected with the start, solid ones only or all that have no mark yet. */
    function fill(start: number, solidOnly: boolean, mark: number) {
      let head = 0, tail = 0;
      const visit = (i: number) => {
        if (kept[i] !== 0 || (solidOnly && !(values[i] >= threshold))) return;
        kept[i] = mark;
        queue[tail++] = i;
      };
      kept[start] = mark;
      queue[tail++] = start;
      while (head < tail) {
        const i = queue[head++], x = i % width, y = (i / width | 0) % height, z = i / layer | 0;
        if (x > 0) visit(i - 1);
        if (x < width - 1) visit(i + 1);
        if (y > 0) visit(i - width);
        if (y < height - 1) visit(i + width);
        if (z > 0) visit(i - layer);
        if (z < depth - 1) visit(i + layer);
      }
      return tail;
    }

    const pieces: { start: number; voxels: number }[] = [];
    for (let i = 0; i < values.length; i++)
      if (kept[i] === 0 && values[i] >= threshold) pieces.push({ start: i, voxels: fill(i, true, 1) });
    if (pieces.length === 0) return undefined;

    pieces.sort((a, b) => b.voxels - a.voxels);
    kept.fill(0);
    pieces.forEach(({ start, voxels }, i) => {
      if (i === 0 || (smallestPiece > 0 && voxels >= smallestPiece)) fill(start, true, 1);
    });

    if (closed) fillBetween(kept, width, height, depth);

    // What can be reached from the sides of the block without going through a kept piece is outside.
    for (let z = 0; z < depth; z++)
      for (let y = 0; y < height; y++) {
        const side = z === 0 || z === depth - 1 || y === 0 || y === height - 1;
        for (let x = 0; x < width; x += side ? 1 : Math.max(1, width - 1)) {
          const i = (z * height + y) * width + x;
          if (kept[i] === 0) fill(i, false, 2);
        }
      }

    let empty = Infinity;
    for (let i = 0; i < values.length; i++) if (values[i] < empty) empty = values[i];
    if (!(empty < threshold)) empty = threshold - 1;
    // The result has fewer digits than the level, so this is rounded up. Otherwise a filled hole could stay open.
    const filled = Math.fround(level) < level ? level + Math.abs(level) * 2 ** -23 : level;
    const result = new Float32Array(values.length);
    for (let i = 0; i < result.length; i++) {
      const value = values[i], solid = value >= threshold;
      if (kept[i] === 2) result[i] = (solid ? empty : value) * slope + intercept;
      else result[i] = solid ? value * slope + intercept : filled;
    }
    return new Volume({ ...this.data(), values: result, slope: 1, intercept: 0 });
  }

  /** Without the methods, to send it to a worker or back. */
  data(): VolumeData {
    const { size, spacing, values, slope, intercept, origin, box } = this;
    return { size, spacing, values, slope, intercept, origin, box };
  }
}

/** Marks the voxels that have marked ones on all four sides of their layer. */
function fillBetween(kept: Uint8Array, width: number, height: number, depth: number) {
  const top = new Int32Array(width), bottom = new Int32Array(width);
  for (let z = 0; z < depth; z++) {
    const layer = kept.subarray(z * width * height, (z + 1) * width * height);
    top.fill(height);
    bottom.fill(-1);
    layer.forEach((mark, i) => {
      if (mark === 0) return;
      const x = i % width, y = i / width | 0;
      if (y < top[x]) top[x] = y;
      bottom[x] = y;
    });
    for (let y = 0; y < height; y++) {
      const row = layer.subarray(y * width, (y + 1) * width);
      const last = row.lastIndexOf(1);
      for (let x = row.indexOf(1) + 1; x < last; x++) if (y > top[x] && y < bottom[x]) row[x] = 1;
    }
  }
}
