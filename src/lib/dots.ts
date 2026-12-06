/**
 * A 5×7 dot-matrix font and the geometry for drawing text as lit dots.
 * Pure data and maths, so the same sign renders on the server, in the
 * browser and inside the Open Graph image.
 */
const FONT: Record<string, string> = {
  A: "01110 10001 10001 11111 10001 10001 10001",
  B: "11110 10001 10001 11110 10001 10001 11110",
  C: "01110 10001 10000 10000 10000 10001 01110",
  D: "11110 10001 10001 10001 10001 10001 11110",
  E: "11111 10000 10000 11110 10000 10000 11111",
  F: "11111 10000 10000 11110 10000 10000 10000",
  G: "01110 10001 10000 10111 10001 10001 01111",
  H: "10001 10001 10001 11111 10001 10001 10001",
  I: "01110 00100 00100 00100 00100 00100 01110",
  J: "00111 00010 00010 00010 00010 10010 01100",
  K: "10001 10010 10100 11000 10100 10010 10001",
  L: "10000 10000 10000 10000 10000 10000 11111",
  M: "10001 11011 10101 10101 10001 10001 10001",
  N: "10001 11001 10101 10011 10001 10001 10001",
  O: "01110 10001 10001 10001 10001 10001 01110",
  P: "11110 10001 10001 11110 10000 10000 10000",
  Q: "01110 10001 10001 10001 10101 10010 01101",
  R: "11110 10001 10001 11110 10100 10010 10001",
  S: "01111 10000 10000 01110 00001 00001 11110",
  T: "11111 00100 00100 00100 00100 00100 00100",
  U: "10001 10001 10001 10001 10001 10001 01110",
  V: "10001 10001 10001 10001 10001 01010 00100",
  W: "10001 10001 10001 10101 10101 11011 10001",
  X: "10001 10001 01010 00100 01010 10001 10001",
  Y: "10001 10001 01010 00100 00100 00100 00100",
  Z: "11111 00001 00010 00100 01000 10000 11111",
  "0": "01110 10001 10011 10101 11001 10001 01110",
  "1": "00100 01100 00100 00100 00100 00100 01110",
  "2": "01110 10001 00001 00010 00100 01000 11111",
  "3": "11110 00001 00001 01110 00001 00001 11110",
  "4": "00010 00110 01010 10010 11111 00010 00010",
  "5": "11111 10000 11110 00001 00001 10001 01110",
  "6": "00110 01000 10000 11110 10001 10001 01110",
  "7": "11111 00001 00010 00100 01000 01000 01000",
  "8": "01110 10001 10001 01110 10001 10001 01110",
  "9": "01110 10001 10001 01111 00001 00010 01100",
  " ": "00000 00000 00000 00000 00000 00000 00000",
  ".": "00000 00000 00000 00000 00000 01100 01100",
  ",": "00000 00000 00000 00000 01100 00100 01000",
  ":": "00000 01100 01100 00000 01100 01100 00000",
  "-": "00000 00000 00000 11111 00000 00000 00000",
  _: "00000 00000 00000 00000 00000 00000 11111",
  "/": "00001 00001 00010 00100 01000 10000 10000",
  "*": "00000 10101 01110 11111 01110 10101 00000",
  "'": "00100 00100 01000 00000 00000 00000 00000",
  "!": "00100 00100 00100 00100 00100 00000 00100",
  "?": "01110 10001 00001 00010 00100 00000 00100",
  "·": "00000 00000 00000 00100 00000 00000 00000",
  $: "00100 01111 10100 01110 00101 11110 00100",
};

export type DotGeometry = {
  cols: number;
  rows: number;
  /** SVG path covering every lit cell; fill it with a dot pattern. */
  path: string;
  /** Block cursor after the text, in cells. Null when not requested. */
  cursor: { x: number; y: number; width: number; height: number } | null;
};

/**
 * Lays text out on a dot grid. `scale` is how many dots wide each font pixel
 * is (2 gives the chunky shop-sign look). `pad` is the unlit margin in dots.
 */
export function dotGeometry(
  text: string,
  { scale = 1, pad = 1, cursor = false } = {},
): DotGeometry {
  const chars = [...text.toUpperCase()];
  let path = "";
  let x = pad;
  for (const char of chars) {
    const rows = (FONT[char] ?? FONT["?"]).split(" ");
    rows.forEach((row, ry) => {
      // Merge runs of lit pixels in a row into one rectangle.
      let run = -1;
      for (let cx = 0; cx <= 5; cx++) {
        const lit = row[cx] === "1";
        if (lit && run < 0) run = cx;
        if (!lit && run >= 0) {
          path += `M${x + run * scale} ${pad + ry * scale}h${(cx - run) * scale}v${scale}h${-(cx - run) * scale}z`;
          run = -1;
        }
      }
    });
    x += 6 * scale;
  }
  let block: DotGeometry["cursor"] = null;
  if (cursor) {
    block = { x, y: pad, width: 4 * scale, height: 7 * scale };
    x += 4 * scale;
  } else {
    x -= scale; // drop the trailing letter gap
  }
  return { cols: x + pad, rows: 7 * scale + pad * 2, path, cursor: block };
}

export const DOT_COLOURS = {
  lit: "#e9e4d2",
  dim: "#1a231d",
  cursor: "#f08a4b",
  background: "#0b0f0c",
} as const;

/** The sign as a standalone SVG string, for images that cannot run React. */
export function dotSvgString(
  text: string,
  options: { scale?: number; pad?: number; cursor?: boolean } = {},
): string {
  const g = dotGeometry(text, options);
  const pattern = (id: string, r: number, fill: string) =>
    `<pattern id="${id}" width="1" height="1" patternUnits="userSpaceOnUse"><circle cx=".5" cy=".5" r="${r}" fill="${fill}"/></pattern>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${g.cols} ${g.rows}" width="${g.cols * 10}" height="${g.rows * 10}">` +
    `<defs>${pattern("d", 0.2, DOT_COLOURS.dim)}${pattern("l", 0.4, DOT_COLOURS.lit)}${pattern("c", 0.4, DOT_COLOURS.cursor)}</defs>` +
    `<rect width="${g.cols}" height="${g.rows}" fill="url(#d)"/>` +
    `<path d="${g.path}" fill="url(#l)"/>` +
    (g.cursor
      ? `<rect x="${g.cursor.x}" y="${g.cursor.y}" width="${g.cursor.width}" height="${g.cursor.height}" fill="url(#c)"/>`
      : "") +
    `</svg>`
  );
}
