import { PERGB } from 'proessentials-react';

/** A color of the page as a color of the chart. */
export function chartColor(color: string) {
  const value = parseInt(color.slice(1), 16);
  return PERGB(255, value >> 16, (value >> 8) & 255, value & 255);
}

/** The same color, but with nothing to see of it. */
export function transparent(color: string) {
  return chartColor(color) & 0xffffff;
}
