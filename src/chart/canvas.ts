// A small palette canvas: rectangles, rounded rectangles and text, all with smooth edges.
import { findGlyphs, measureText, type TextStyle } from './glyphs.ts';
import { encodePng } from './png.ts';

/** A foreground color and the background it is smoothed into. */
export type Ink = readonly [color: string, background: string];

/** Each ink takes 16 palette entries, from background to full color. */
const LEVELS = 16;
const FULL = LEVELS - 1;

export class Canvas<InkName extends string> {
  readonly width: number;
  readonly height: number;
  readonly #inks: Record<InkName, Ink>;
  readonly #firstEntry: Record<InkName, number>;
  readonly #glyphPixels: Uint8Array;
  /** Palette entry of every pixel. Starts as the background of the first ink. */
  readonly #pixels: Uint8Array;

  constructor(width: number, height: number, inks: Record<InkName, Ink>, glyphPixels: Uint8Array) {
    this.width = width;
    this.height = height;
    this.#inks = inks;
    this.#glyphPixels = glyphPixels;
    this.#pixels = new Uint8Array(width * height);
    const names = Object.keys(inks) as InkName[];
    this.#firstEntry = Object.fromEntries(names.map((name, i) => [name, i * LEVELS])) as Record<
      InkName,
      number
    >;
  }

  fillRect(left: number, top: number, right: number, bottom: number, ink: InkName): void {
    this.#fill(left, top, right, bottom, this.#firstEntry[ink] + FULL);
  }

  clearRect(left: number, top: number, right: number, bottom: number): void {
    this.#fill(left, top, right, bottom, 0);
  }

  roundRect(
    left: number,
    top: number,
    right: number,
    bottom: number,
    radius: number,
    ink: InkName,
  ): void {
    const x0 = Math.round(left);
    const x1 = Math.round(right);
    const r = Math.min(radius, Math.floor((x1 - x0) / 2), Math.floor((bottom - top) / 2));
    this.fillRect(x0 + r, top, x1 - r, bottom, ink);
    this.fillRect(x0, top + r, x0 + r, bottom - r, ink);
    this.fillRect(x1 - r, top + r, x1, bottom - r, ink);

    for (let y = 0; y < r; y++) {
      for (let x = 0; x < r; x++) {
        const level = cornerCoverage(r, x, y);
        if (!level) continue;
        this.#set(x0 + x, top + y, ink, level);
        this.#set(x1 - 1 - x, top + y, ink, level);
        this.#set(x0 + x, bottom - 1 - y, ink, level);
        this.#set(x1 - 1 - x, bottom - 1 - y, ink, level);
      }
    }
  }

  /** `x` is the left edge, the center or the right edge of the text, depending on `align`. */
  drawText(
    text: string,
    x: number,
    baseline: number,
    style: TextStyle,
    ink: InkName,
    align: 'left' | 'center' | 'right' = 'left',
  ): void {
    const shift = { left: 0, center: 0.5, right: 1 }[align];
    let pen = x - measureText(text, style) * shift;
    for (const glyph of findGlyphs(text, style)) {
      const left = Math.round(pen + glyph.left);
      for (let row = 0; row < glyph.height; row++) {
        for (let column = 0; column < glyph.width; column++) {
          const level = this.#glyphPixels[glyph.offset + row * glyph.width + column];
          if (level) this.#set(left + column, baseline + glyph.top + row, ink, level);
        }
      }
      pen += glyph.advance;
    }
  }

  toPng(): Promise<Uint8Array> {
    const palette = Object.values<Ink>(this.#inks).flatMap(([color, background]) =>
      Array.from({ length: LEVELS }, (_, level) => blend(background, color, level / FULL)).flat(),
    );
    return encodePng(this.width, this.height, this.#pixels, Uint8Array.from(palette));
  }

  #fill(left: number, top: number, right: number, bottom: number, entry: number): void {
    const x0 = Math.max(0, Math.round(left));
    const x1 = Math.min(this.width, Math.round(right));
    if (x1 <= x0) return;
    for (let y = Math.max(0, top); y < Math.min(this.height, bottom); y++) {
      this.#pixels.fill(entry, y * this.width + x0, y * this.width + x1);
    }
  }

  #set(x: number, y: number, ink: InkName, level: number): void {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return;
    this.#pixels[y * this.width + x] = this.#firstEntry[ink] + level;
  }
}

/** How much of a pixel a rounded corner covers, 0 to 15, from 4×4 samples. */
function cornerCoverage(radius: number, x: number, y: number): number {
  let inside = 0;
  for (let i = 0; i < 16; i++) {
    const dx = radius - x - ((i % 4) + 0.5) / 4;
    const dy = radius - y - (Math.floor(i / 4) + 0.5) / 4;
    if (dx * dx + dy * dy <= radius * radius) inside++;
  }
  return Math.round((inside * FULL) / 16);
}

function blend(from: string, to: string, amount: number): number[] {
  const [a, b] = [parseHex(from), parseHex(to)];
  return a.map((value, i) => Math.round(value + (b[i] - value) * amount));
}

const parseHex = (color: string) =>
  [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16));
