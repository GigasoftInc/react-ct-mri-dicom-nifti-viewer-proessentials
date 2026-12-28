import type { TriangleList } from './surfaceMesh';
import type { Volume } from './volume';

const CORNER_X = [0, 1, 1, 0], CORNER_Y = [0, 0, 1, 1];

/** Fills the cut through a volume with colored triangles, exactly up to the outline of the solid. The colors are asked for with voxels. */
export function fillCut(volume: Volume, level: number, z: number, colorAt: (x: number, y: number) => number, list: TriangleList) {
  const { size: [width, height], values, slope, intercept } = volume;
  const threshold = (level - intercept) / slope;
  const layer = z * width * height, up = volume.chartY(z);
  const corner = new Float64Array(4), outline = new Float64Array(16);

  for (let y = 0; y < height - 1; y++)
    for (let x = 0; x < width - 1; x++) {
      let solidCorner = -1;
      for (let k = 0; k < 4; k++) {
        corner[k] = values[layer + (y + CORNER_Y[k]) * width + x + CORNER_X[k]];
        if (solidCorner < 0 && corner[k] >= threshold) solidCorner = k;
      }
      if (solidCorner < 0) continue;

      let n = 0;
      for (let k = 0; k < 4; k++) {
        const next = (k + 1) % 4;
        if (corner[k] >= threshold) {
          outline[n++] = volume.chartX(x + CORNER_X[k]);
          outline[n++] = volume.chartZ(y + CORNER_Y[k]);
        }
        if (corner[k] >= threshold !== corner[next] >= threshold) {
          const t = (threshold - corner[k]) / (corner[next] - corner[k]);
          outline[n++] = volume.chartX(x + CORNER_X[k] + (CORNER_X[next] - CORNER_X[k]) * t);
          outline[n++] = volume.chartZ(y + CORNER_Y[k] + (CORNER_Y[next] - CORNER_Y[k]) * t);
        }
      }

      const color = colorAt(x + CORNER_X[solidCorner], y + CORNER_Y[solidCorner]);
      for (let k = 4; k < n; k += 2)
        list.add(outline[0], up, outline[1], outline[k - 2], up, outline[k - 1], outline[k], up, outline[k + 1], color);
    }
}
