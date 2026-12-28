import type { Volume } from './volume';

/** Numbers of one triangle in TriangleData: three corners and one color. */
export const TRIANGLE_SIZE = 10;

/** A growing list of triangles as TriangleData needs them. */
export class TriangleList {
  count = 0;
  floats: Float32Array;
  private colors: Uint32Array;

  constructor(capacity = 4096) {
    this.floats = new Float32Array(capacity * TRIANGLE_SIZE);
    this.colors = new Uint32Array(this.floats.buffer);
  }

  clear() { this.count = 0; }

  add(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, color: number) {
    const o = this.count * TRIANGLE_SIZE;
    if (o === this.floats.length) {
      const larger = new Float32Array(this.floats.length * 2);
      larger.set(this.floats);
      this.floats = larger;
      this.colors = new Uint32Array(larger.buffer);
    }
    const f = this.floats;
    f[o] = ax; f[o + 1] = ay; f[o + 2] = az;
    f[o + 3] = bx; f[o + 4] = by; f[o + 5] = bz;
    f[o + 6] = cx; f[o + 7] = cy; f[o + 8] = cz;
    this.colors[o + 9] = color;
    this.count++;
  }
}

export interface MeshData {
  floats: Float32Array;
  /** The first triangle of each layer of voxels. */
  layerStart: Int32Array;
}

/** The same triangles in one other color. */
export function recolor(floats: Float32Array, color: number) {
  const copy = floats.slice();
  const colors = new Uint32Array(copy.buffer);
  for (let i = TRIANGLE_SIZE - 1; i < colors.length; i += TRIANGLE_SIZE) colors[i] = color;
  return copy;
}

/**
 * The surface of a volume for a Pe3do chart with PolyMode.PolygonData. It runs where the values cross a level, and it is closed.
 * The triangles are ordered from the bottom to the top. So the part below a height is the beginning of the list, and cutEdge has the triangles at the height itself.
 */
export class SurfaceMesh implements MeshData {
  readonly count: number;
  private readonly colors: Uint32Array;

  constructor(readonly volume: Volume, readonly floats: Float32Array, readonly layerStart: Int32Array) {
    this.count = floats.length / TRIANGLE_SIZE;
    this.colors = new Uint32Array(floats.buffer, floats.byteOffset, floats.length);
  }

  /** How many triangles, from the first one, are completely below a layer of voxels. */
  countBelow(z: number) {
    return this.layerStart[Math.min(Math.max(z + 1, 0), this.layerStart.length - 1)];
  }

  /** Adds the triangles that go through a layer of voxels, cut off at its height. */
  cutEdge(z: number, list: TriangleList) {
    if (z < 0 || z >= this.volume.size[2]) return;
    const height = Math.fround(this.volume.chartY(z)), f = this.floats, p = new Float64Array(12);

    for (let i = this.countBelow(z), end = this.countBelow(z + 1); i < end; i++) {
      const o = i * TRIANGLE_SIZE;
      let n = 0;
      for (let k = 0; k < 3; k++) {
        const a = o + k * 3, b = o + (k + 1) % 3 * 3, ay = f[a + 1], by = f[b + 1];
        if (ay <= height) { p[n++] = f[a]; p[n++] = ay; p[n++] = f[a + 2]; }
        if ((ay < height && by > height) || (ay > height && by < height)) {
          // Always from the lower to the upper end, so that two neighbors get the same point.
          const low = ay < by ? a : b, high = ay < by ? b : a, t = (height - f[low + 1]) / (f[high + 1] - f[low + 1]);
          p[n++] = f[low] + (f[high] - f[low]) * t;
          p[n++] = height;
          p[n++] = f[low + 2] + (f[high + 2] - f[low + 2]) * t;
        }
      }
      const color = this.colors[o + 9];
      if (n >= 9) list.add(p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], p[8], color);
      if (n === 12) list.add(p[0], p[1], p[2], p[6], p[7], p[8], p[9], p[10], p[11], color);
    }
  }
}

const OUTSIDE = -Infinity;

/** Values from the level on are solid. */
export function buildSurface(volume: Volume, level: number, color: number): MeshData {
  const { size: [width, height, depth], values, slope, intercept } = volume;
  const threshold = (level - intercept) / slope;

  // One more place all around, where there is no data.
  const stride = width + 2, rows = height + 2;
  let low = new Float32Array(stride * rows), high = new Float32Array(stride * rows);
  let points = new Float64Array(stride * rows * 3), pointsBelow = new Float64Array(stride * rows * 3);
  const triangles = new TriangleList(1 << 19), layerStart = new Int32Array(depth + 2), v = new Float64Array(8);

  function readLayer(z: number, layer: Float32Array) {
    layer.fill(OUTSIDE);
    if (z < 0 || z >= depth) return;
    for (let y = 0; y < height; y++) {
      const from = (z * height + y) * width;
      layer.set(values.subarray(from, from + width), (y + 1) * stride + 1);
    }
  }

  /** Surface nets: each cell gets one point, the mean of the places where the surface crosses its edges. */
  function findPoints(z: number) {
    for (let y = 0; y <= height; y++)
      for (let x = 0; x <= width; x++) {
        const i = y * stride + x;
        v[0] = low[i]; v[1] = low[i + 1]; v[2] = low[i + stride]; v[3] = low[i + stride + 1];
        v[4] = high[i]; v[5] = high[i + 1]; v[6] = high[i + stride]; v[7] = high[i + stride + 1];

        let solid = 0;
        for (let c = 0; c < 8; c++) if (v[c] >= threshold) solid++;
        if (solid === 0 || solid === 8) continue;

        let sx = 0, sy = 0, sz = 0, crossings = 0;
        for (let c = 0; c < 8; c++)
          for (let axis = 1; axis < 8; axis <<= 1) {
            if (c & axis) continue;
            const a = v[c], b = v[c | axis];
            if (a >= threshold === b >= threshold) continue;
            const t = a === OUTSIDE ? 1 : b === OUTSIDE ? 0 : (threshold - a) / (b - a);
            sx += (c & 1) + (axis === 1 ? t : 0);
            sy += (c >> 1 & 1) + (axis === 2 ? t : 0);
            sz += (c >> 2) + (axis === 4 ? t : 0);
            crossings++;
          }
        points[i * 3] = volume.chartX(x - 1 + sx / crossings);
        points[i * 3 + 1] = volume.chartY(z + sz / crossings);
        points[i * 3 + 2] = volume.chartZ(y - 1 + sy / crossings);
      }
  }

  /** Four points as two triangles. Their order decides which side is lit, it is the outside. */
  function addSquare(solid: boolean, pa: Float64Array, a: number, pb: Float64Array, b: number, pc: Float64Array, c: number, pd: Float64Array, d: number) {
    if (!solid) {
      [pb, pd] = [pd, pb];
      [b, d] = [d, b];
    }
    a *= 3; b *= 3; c *= 3; d *= 3;
    triangles.add(pa[a], pa[a + 1], pa[a + 2], pb[b], pb[b + 1], pb[b + 2], pc[c], pc[c + 1], pc[c + 2], color);
    triangles.add(pa[a], pa[a + 1], pa[a + 2], pc[c], pc[c + 1], pc[c + 2], pd[d], pd[d + 1], pd[d + 2], color);
  }

  readLayer(-2, low);
  readLayer(-1, high);
  for (let z = -1; z < depth; z++) {
    [low, high] = [high, low];
    [points, pointsBelow] = [pointsBelow, points];
    readLayer(z + 1, high);
    findPoints(z);

    const p = points, q = pointsBelow;
    for (let y = 0; y < rows - 1; y++)
      for (let x = 0; x < stride - 1; x++) {
        const i = y * stride + x, solid = low[i] >= threshold;
        if (y > 0 && solid !== low[i + 1] >= threshold) addSquare(solid, p, i, p, i - stride, q, i - stride, q, i);
        if (x > 0 && solid !== low[i + stride] >= threshold) addSquare(solid, p, i, q, i, q, i - 1, p, i - 1);
        if (x > 0 && y > 0 && solid !== high[i] >= threshold) addSquare(solid, p, i, p, i - 1, p, i - 1 - stride, p, i - stride);
      }
    layerStart[z + 2] = triangles.count;
  }
  return { floats: triangles.floats.slice(0, triangles.count * TRIANGLE_SIZE), layerStart };
}
