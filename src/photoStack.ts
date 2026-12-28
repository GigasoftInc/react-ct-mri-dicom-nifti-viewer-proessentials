/** Color photos of tissue layers, one above the other. */
export class PhotoStack {
  private constructor(
    private readonly slices: Uint32Array[], private readonly width: number, private readonly height: number,
    /** Between pixels and between photos, in mm. */
    private readonly spacing: number) {}

  /** Reads a zip file with uncompressed pictures of one size, in the order of their names. */
  static async fromZip(buffer: ArrayBuffer, spacing: number) {
    const files = listFiles(buffer);
    let width = 0, height = 0;
    const slices = await Promise.all(files.map(async file => {
      const picture = await createImageBitmap(new Blob([file], { type: 'image/jpeg' }), { colorSpaceConversion: 'none' });
      ({ width, height } = picture);
      const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
      context.drawImage(picture, 0, 0);
      picture.close();
      return new Uint32Array(context.getImageData(0, 0, width, height).data.buffer);
    }));
    return new PhotoStack(slices, width, height, spacing);
  }

  /** The color at a place in mm, 0 where the photos have nothing. */
  at(x: number, y: number, z: number) {
    const column = x / this.spacing + 0.5 | 0, row = y / this.spacing + 0.5 | 0, slice = z / this.spacing + 0.5 | 0;
    if (column >= this.width || row >= this.height || slice >= this.slices.length) return 0;
    const color = this.slices[slice][row * this.width + column];
    // Nothing is stored as black.
    return (color & 255) + (color >> 8 & 255) + (color >> 16 & 255) > 24 ? color : 0;
  }
}

function listFiles(buffer: ArrayBuffer) {
  const view = new DataView(buffer), files: { name: string; bytes: Uint8Array<ArrayBuffer> }[] = [];
  for (let at = 0; view.getUint32(at, true) === 0x04034b50;) {
    const size = view.getUint32(at + 18, true), nameLength = view.getUint16(at + 26, true);
    const start = at + 30 + nameLength + view.getUint16(at + 28, true);
    files.push({ name: new TextDecoder().decode(new Uint8Array(buffer, at + 30, nameLength)), bytes: new Uint8Array(buffer, start, size) });
    at = start + size;
  }
  return files.sort((a, b) => (a.name < b.name ? -1 : 1)).map(({ bytes }) => bytes);
}
