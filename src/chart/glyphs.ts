// Letters for the chart, pre-rendered from the Inter typeface by scripts/build_atlas.py.
import atlas from '../../assets/atlas.json' with { type: 'json' };

export type TextStyle = keyof typeof atlas.styles;

export interface Glyph {
  width: number;
  height: number;
  /** From the pen position on the baseline to the top left corner. */
  left: number;
  top: number;
  /** How far the pen moves to the next letter. */
  advance: number;
  /** Where the bitmap starts in the pixel data. */
  offset: number;
}

const EMPTY: Glyph = { width: 0, height: 0, left: 0, top: 0, advance: 8, offset: 0 };

let pixels: Uint8Array | undefined;

/** One byte per pixel, from 0 (empty) to 15 (full ink). */
export async function loadGlyphPixels(): Promise<Uint8Array> {
  if (!pixels) {
    const packed = Uint8Array.from(atob(atlas.pixels), (char) => char.charCodeAt(0));
    const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate'));
    pixels = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return pixels;
}

/** Whole phrases are stored as one glyph, with proper kerning. Dates and times go by letter. */
export function findGlyphs(text: string, style: TextStyle): Glyph[] {
  const glyphs: Record<string, number[]> = atlas.styles[style];
  return (glyphs[text] ? [text] : [...text]).map((key) => {
    if (!glyphs[key]) return EMPTY;
    const [width, height, left, top, advance, offset] = glyphs[key];
    return { width, height, left, top, advance, offset };
  });
}

export const measureText = (text: string, style: TextStyle) =>
  findGlyphs(text, style).reduce((width, { advance }) => width + advance, 0);
