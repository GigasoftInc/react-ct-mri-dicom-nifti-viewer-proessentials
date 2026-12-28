import { PERGB } from 'proessentials-react';

type Rgb = [red: number, green: number, blue: number];

/** From the lowest to the highest value. */
export const PALETTES = {
  Grey: [[0, 0, 0], [255, 255, 255]],
  Bone: [[0, 0, 0], [84, 84, 116], [167, 199, 199], [255, 255, 255]],
  Hot: [[0, 0, 0], [230, 30, 0], [255, 210, 0], [255, 255, 255]],
} satisfies Record<string, Rgb[]>;

export type Palette = keyof typeof PALETTES;

/** The values that get colors: the middle, and from the first to the last color. Radiology calls it level and width. */
export interface Window {
  level: number;
  width: number;
}

const COLORS = 256;

export function createTable(palette: Palette) {
  const stops = PALETTES[palette] as Rgb[];
  return Uint32Array.from({ length: COLORS }, (_, i) => {
    const place = i / (COLORS - 1) * (stops.length - 1);
    const k = Math.min(Math.floor(place), stops.length - 2);
    const [red, green, blue] = stops[k].map((value, c) => Math.round(value + (stops[k + 1][c] - value) * (place - k)));
    return PERGB(255, red, green, blue);
  });
}

export function colorOf(value: number, { level, width }: Window, table: Uint32Array) {
  return table[Math.min(Math.max((value - level) / width * 255 + 127.5, 0), 255) | 0];
}

export function gradient(palette: Palette) {
  return `linear-gradient(to right, ${PALETTES[palette].map(color => `rgb(${color.join(' ')})`).join(', ')})`;
}
