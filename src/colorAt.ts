import type { Layer } from './layer';
import { colorOf, createTable, type Palette, type Window } from './palettes';
import type { ColorAt } from './SliceChart';
import { Volume } from './volume';

const BLACK = 0xff000000;
/** Where the skin begins, the photos are shown inside of it. */
const SKIN = -300;

/** The brightness of a color as a shade of grey. */
function greyOf(color: number) {
  const shade = ((color & 255) * 77 + (color >> 8 & 255) * 151 + (color >> 16 & 255) * 28) >> 8;
  return (0xff000000 | shade << 16 | shade << 8 | shade) >>> 0;
}

/** Shades of grey instead of colors, for a chart that is set to monochrome. */
export function createGreyAt(layer: Layer, window: Window): ColorAt {
  const colorAt = createColorAt(layer, 'Grey', window);
  return layer.photos ? (x, y, z) => greyOf(colorAt(x, y, z)) : colorAt;
}

/** Around the body the background instead of the dark air. */
export function createOutlined(colorAt: ColorAt, { volume, body, emptyBelow = 0 }: Layer, background: number): ColorAt {
  if (!body) return colorAt;
  const solid = new Volume(body.solid);
  return (x, y, z) => {
    const outside = solid.at(x, y, z) < body.level || (z < emptyBelow && volume.at(x, y, z) < 1);
    return outside ? background : colorAt(x, y, z);
  };
}

/** Decides the color of every place, for the slices and for the cut in 3D. */
export function createColorAt({ volume, photos }: Layer, palette: Palette, window: Window): ColorAt {
  if (photos) {
    const grey = createTable('Grey');
    return (x, y, z) => {
      const value = volume.at(x, y, z);
      if (value < SKIN) return BLACK;
      // The photos do not reach the outer ears and the tip of the nose, the CT fills in there.
      return photos.at(x, y, z) || colorOf(value, { level: 50, width: 700 }, grey);
    };
  }
  const table = createTable(palette);
  return (x, y, z) => colorOf(volume.at(x, y, z), window, table);
}
