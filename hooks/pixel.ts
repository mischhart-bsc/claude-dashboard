// The dashboard's pixel art: one palette, hand-placed sprites, a 3×5 pixel
// font, and pixel bars. Everything is a grid of palette keys first, then
// drawn as an SVG (desktop, editor, phone) or as half-block terminal cells.
// Static on purpose: nothing here animates.
//
// Pure code, no `$`: the preview script imports it as well.

/** A picture as rows of palette keys; '.' is transparent. */
export type Grid = readonly string[]

export const PALETTE: Readonly<Record<string, string>> = {
  o: '#2b2340', // outline and ink
  w: '#ffe9f4', // white-pink paper
  h: '#ffffff', // highlight
  p: '#f5b8e4', // pink-lavender body
  d: '#e08fcf', // pink-lavender shade
  b: '#ff8fab', // pink
  s: '#8ecbff', // sky
  S: '#5aa7e8', // sky shade
  '1': '#c4e4ff', // sky light
  g: '#7ee0b0', // mint
  G: '#3fb489', // mint shade
  '2': '#c2f5dc', // mint light
  y: '#ffd166', // yellow
  Y: '#e0a92e', // yellow shade
  '3': '#ffe9ad', // yellow light
  r: '#ff6b6b', // coral
  R: '#d94a5a', // coral shade
  '4': '#ffb0a8', // coral light
  t: '#fbe7f3', // empty track
  T: '#e6c3da', // empty track shade
}

/**
 * The pane's own colors. The pane paints its own berry-pink ground, so every
 * text color is set here too: theme colors are made for the theme's own
 * ground and would not read on this one in a light or a dark theme.
 */
export const INK = {
  bg: '#3d1f3c', // berry ground
  card: '#4d2749', // a card on it
  border: '#f49acb', // pink rim
  text: '#fff0f8', // main text
  dim: '#d8a9c8', // quiet text
  accent: '#ff9fd6', // links, buttons, highlights
  blush: '#ffe4f2', // white-pink: the light contrast ground
  onBlush: '#5a2350', // dark berry text on white-pink
  ok: '#8ee8b9', // fine
  warn: '#ffd479', // careful
  bad: '#ff8597', // trouble
  info: '#a6d8ff', // facts, kinds
  off: '#a9849d', // disabled
} as const

export type Level = 'ok' | 'warn' | 'danger' | 'info' | 'idle'

/** Light, main and shade keys of each level's fill. */
export const LEVEL_KEYS: Readonly<Record<Level, readonly [string, string, string]>> = {
  ok: ['2', 'g', 'G'],
  warn: ['3', 'y', 'Y'],
  danger: ['4', 'r', 'R'],
  info: ['1', 's', 'S'],
  idle: ['t', 'T', 'T'],
}

/** The level of a percentage used: calm below 70, careful below 90. */
export function levelOf(percent: number | undefined): Level {
  if (percent === undefined || !Number.isFinite(percent)) return 'idle'
  return percent >= 90 ? 'danger' : percent >= 70 ? 'warn' : 'ok'
}

// ---------- the mascot ----------

export type Mood = 'happy' | 'worried' | 'dizzy' | 'sleepy'

// Rows 5 to 8 inside the outline, 12 pixels each: e eye, h eye shine,
// m mouth, b blush, p body.
const FACES: Readonly<Record<Mood, readonly [string, string, string, string]>> = {
  happy: ['pphepppphepp', 'ppeeppppeepp', 'bbppmppmppbb', 'pppppmmppppp'],
  worried: ['pphepppphepp', 'ppeeppppeepp', 'bbppppppppbb', 'ppppmmmmpppp'],
  dizzy: ['pepeppppepep', 'ppeppppppepp', 'pepeppppepep', 'pppppmmppppp'],
  sleepy: ['pppppppppppp', 'ppeeppppeepp', 'bbppppppppbb', 'pppppmmppppp'],
}

/** The 16×12 mascot, a round little blob whose face shows the mood. */
export function mascot(mood: Mood): Grid {
  const f = FACES[mood].map(face => face.replace(/[em]/g, 'o'))
  const rows = [
    '.....oooooo.....',
    '...ooppppppoo...',
    '..ohhppppppppo..',
    '.ohpppppppppppo.',
    '.oppppppppppppo.',
    `.o${f[0]}o.`,
    `.o${f[1]}o.`,
    `.o${f[2]}o.`,
    `.o${f[3]}o.`,
    '.oppppppppppppo.',
    '..odppppppppdo..',
    '...oooooooooo...',
  ]
  if (mood === 'worried') {
    // A sweat drop beside the head.
    rows[2] = `${rows[2]!.slice(0, 15)}s`
    rows[3] = `${rows[3]!.slice(0, 15)}s`
  }
  return rows
}

/** The mood the limits put the mascot in. */
export function moodOf(percents: readonly (number | undefined)[]): Mood {
  const known = percents.filter((p): p is number => p !== undefined && Number.isFinite(p))
  if (known.length === 0) return 'sleepy'
  const top = Math.max(...known)
  return top >= 90 ? 'dizzy' : top >= 70 ? 'worried' : 'happy'
}

// ---------- 8×8 icons ----------

export const ICONS: Readonly<Record<string, Grid>> = {
  hourglass: ['oooooooo', '.owwwwo.', '..oyyo..', '...oo...', '...oo...', '..oyyo..', '.oyyyyo.', 'oooooooo'],
  calendar: ['.o....o.', 'orrrrrro', 'orrrrrro', 'owwwwwwo', 'owowowoo', 'owwwwwwo', 'owowowwo', 'oooooooo'],
  jar: ['.oooooo.', '.oppppo.', 'oooooooo', 'owwwwwwo', 'osssssso', 'os1sssso', 'osssssso', '.oooooo.'],
  coin: ['..oooo..', '.oyyyyo.', 'oy3yyyYo', 'oyyyyyYo', 'oyyyyyYo', 'oyyyyYYo', '.oYYYYo.', '..oooo..'],
  cartridge: ['.oooooo.', '.owwwwo.', '.owoowo.', '.owwwwo.', '.oppppo.', '.oppppo.', '.opoopo.', '.oooooo.'],
  star: ['...oo...', '..oyyo..', 'oooyyooo', 'oyy3yyyo', '.oyyyyo.', '.oyooyo.', 'oyo..oyo', 'oo....oo'],
  book: ['.ooooooo', 'obbbbbwo', 'obyybbwo', 'obbbbbwo', 'obbbbbwo', 'obbbbbwo', 'oooooowo', '.ooooooo'],
  server: ['oooooooo', 'osssssgo', 'oooooooo', 'osssssgo', 'oooooooo', 'osssssgo', 'oooooooo', '..o..o..'],
  cloud: ['........', '...ooo..', '.oowwwo.', 'owwwwwwo', 'owwwwwwo', '.oooooo.', '........', '........'],
  heart: ['........', '.oo.oo..', 'obbobbo.', 'owbbbbo.', '.obbbo..', '..obo...', '...o....', '........'],
  alert: ['...oo...', '..oyyo..', '..oyyo..', '.oyooyo.', '.oyooyo.', 'oyyyyyyo', 'oyyooyyo', 'oooooooo'],
}

// ---------- the 3×5 pixel font ----------

const FONT: Readonly<Record<string, readonly [string, string, string, string, string]>> = {
  A: ['.#.', '#.#', '###', '#.#', '#.#'],
  B: ['##.', '#.#', '##.', '#.#', '##.'],
  C: ['.##', '#..', '#..', '#..', '.##'],
  D: ['##.', '#.#', '#.#', '#.#', '##.'],
  E: ['###', '#..', '##.', '#..', '###'],
  F: ['###', '#..', '##.', '#..', '#..'],
  G: ['.##', '#..', '#.#', '#.#', '.##'],
  H: ['#.#', '#.#', '###', '#.#', '#.#'],
  I: ['###', '.#.', '.#.', '.#.', '###'],
  J: ['..#', '..#', '..#', '#.#', '.#.'],
  K: ['#.#', '#.#', '##.', '#.#', '#.#'],
  L: ['#..', '#..', '#..', '#..', '###'],
  M: ['#.#', '###', '###', '#.#', '#.#'],
  N: ['##.', '#.#', '#.#', '#.#', '#.#'],
  O: ['.#.', '#.#', '#.#', '#.#', '.#.'],
  P: ['##.', '#.#', '##.', '#..', '#..'],
  Q: ['.#.', '#.#', '#.#', '##.', '.##'],
  R: ['##.', '#.#', '##.', '#.#', '#.#'],
  S: ['.##', '#..', '.#.', '..#', '##.'],
  T: ['###', '.#.', '.#.', '.#.', '.#.'],
  U: ['#.#', '#.#', '#.#', '#.#', '###'],
  V: ['#.#', '#.#', '#.#', '#.#', '.#.'],
  W: ['#.#', '#.#', '###', '###', '#.#'],
  X: ['#.#', '#.#', '.#.', '#.#', '#.#'],
  Y: ['#.#', '#.#', '.#.', '.#.', '.#.'],
  Z: ['###', '..#', '.#.', '#..', '###'],
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['##.', '..#', '.#.', '#..', '###'],
  '3': ['##.', '..#', '.#.', '..#', '##.'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '##.', '..#', '##.'],
  '6': ['.##', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '.#.', '.#.', '.#.'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '##.'],
  '%': ['#.#', '..#', '.#.', '#..', '#.#'],
  '.': ['...', '...', '...', '...', '.#.'],
  ',': ['...', '...', '...', '.#.', '#..'],
  '-': ['...', '...', '###', '...', '...'],
  '+': ['...', '.#.', '###', '.#.', '...'],
  ':': ['...', '.#.', '...', '.#.', '...'],
  '/': ['..#', '..#', '.#.', '#..', '#..'],
  '!': ['.#.', '.#.', '.#.', '...', '.#.'],
  '?': ['##.', '..#', '.#.', '...', '.#.'],
  '$': ['.##', '##.', '.#.', '.##', '##.'],
  ' ': ['...', '...', '...', '...', '...'],
}

/** Text in the pixel font (upper case), one key for the ink, an optional shadow. */
export function textGrid(text: string, ink = 'o', shadow?: string): Grid {
  const chars = [...text.toUpperCase()].map(c => FONT[c] ?? FONT['?']!)
  const width = Math.max(1, chars.length * 4 - 1) + (shadow ? 1 : 0)
  const height = 5 + (shadow ? 1 : 0)
  const c = canvas(width, height)
  chars.forEach((g, i) => {
    for (let y = 0; y < 5; y++)
      for (let x = 0; x < 3; x++) {
        if (g[y]![x] !== '#') continue
        if (shadow) set(c, i * 4 + x + 1, y + 1, shadow)
      }
  })
  chars.forEach((g, i) => {
    for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) if (g[y]![x] === '#') set(c, i * 4 + x, y, ink)
  })
  return rowsOf(c)
}

// ---------- bars ----------

/** How many of `segments` a percentage fills; anything above 0 shows one. */
export function filledSegments(percent: number, segments: number): number {
  if (!Number.isFinite(percent) || percent <= 0) return 0
  return Math.min(segments, Math.max(1, Math.round((Math.min(percent, 100) / 100) * segments)))
}

/** A segmented pixel bar, 3 units a segment, 7 units tall, rounded corners. */
export function barGrid(percent: number, segments: number, level: Level): Grid {
  const width = segments * 3 + 1
  const filled = filledSegments(percent, segments)
  const [light, main, shade] = LEVEL_KEYS[level]
  const edge = `.${'o'.repeat(width - 2)}.`
  const rows: string[] = [edge]
  for (let y = 1; y <= 5; y++) {
    let row = 'o'
    for (let x = 1; x < width - 1; x++) {
      const seg = Math.floor((x - 1) / 3)
      const gap = (x - 1) % 3 === 2
      if (seg < filled) row += gap ? shade : y === 1 ? light : y === 5 ? shade : main
      else row += gap || y === 5 ? 'T' : 't'
    }
    rows.push(`${row}o`)
  }
  rows.push(edge)
  return rows
}

// ---------- composing ----------

type Canvas = string[][]

function canvas(width: number, height: number): Canvas {
  return Array.from({ length: height }, () => Array.from({ length: width }, () => '.'))
}

function set(c: Canvas, x: number, y: number, key: string): void {
  const row = c[y]
  if (row && x >= 0 && x < row.length) row[x] = key
}

function rowsOf(c: Canvas): Grid {
  return c.map(r => r.join(''))
}

export function gridWidth(g: Grid): number {
  return Math.max(0, ...g.map(r => r.length))
}

/** Lays grids side by side, centred vertically, `gap` units apart. */
export function row(parts: readonly Grid[], gap = 2): Grid {
  const height = Math.max(0, ...parts.map(p => p.length))
  const width = parts.reduce((w, p) => w + gridWidth(p), 0) + gap * Math.max(0, parts.length - 1)
  const c = canvas(width, height)
  let x = 0
  for (const p of parts) {
    const top = Math.floor((height - p.length) / 2)
    p.forEach((r, y) => [...r].forEach((k, dx) => k !== '.' && set(c, x + dx, top + y, k)))
    x += gridWidth(p) + gap
  }
  return rowsOf(c)
}

/**
 * A grid on a light sticker with a dark pixel rim and cut corners, so dark
 * pixel ink reads on a dark theme as well as on a light one.
 */
export function plate(g: Grid, fill = 'w', pad = 2): Grid {
  const width = gridWidth(g) + pad * 2 + 2
  const height = g.length + pad * 2 + 2
  const c = canvas(width, height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const edgeX = x === 0 || x === width - 1
      const edgeY = y === 0 || y === height - 1
      if (edgeX && edgeY) continue // the cut corner
      set(c, x, y, edgeX || edgeY ? 'o' : fill)
    }
  g.forEach((r, y) => [...r].forEach((k, x) => k !== '.' && set(c, x + pad + 1, y + pad + 1, k)))
  return rowsOf(c)
}

/** Stacks grids, left-aligned, `gap` units apart. */
export function stack(parts: readonly Grid[], gap = 1): Grid {
  const width = Math.max(0, ...parts.map(gridWidth))
  const out: string[] = []
  parts.forEach((p, i) => {
    if (i > 0) for (let n = 0; n < gap; n++) out.push('.'.repeat(width))
    for (const r of p) out.push(r.padEnd(width, '.'))
  })
  return out
}

// ---------- drawing: SVG ----------

/**
 * The grid as an SVG with crisp square pixels, `scale` CSS pixels each.
 * Runs of one color in a row are merged into one rect.
 */
export function toSvg(g: Grid, scale = 3): string {
  const width = gridWidth(g)
  const parts: string[] = []
  g.forEach((r, y) => {
    let x = 0
    while (x < r.length) {
      const key = r[x]!
      let end = x + 1
      while (end < r.length && r[end] === key) end++
      const color = PALETTE[key]
      if (key !== '.' && color) parts.push(`<rect x="${x}" y="${y}" width="${end - x}" height="1" fill="${color}"/>`)
      x = end
    }
  })
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${g.length * scale}" ` +
    `viewBox="0 0 ${width} ${g.length}" shape-rendering="crispEdges">${parts.join('')}</svg>`
  )
}

// ---------- drawing: terminal cells ----------

const DEFAULT_COLOR = 0x01000000

function colorOf(key: string | undefined): number {
  const hex = key === undefined ? undefined : PALETTE[key]
  return hex ? parseInt(hex.slice(1), 16) : DEFAULT_COLOR
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export function base64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!
    const b = bytes[i + 1]
    const c = bytes[i + 2]
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0)
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!
    out += b === undefined ? '=' : B64[(n >> 6) & 63]!
    out += c === undefined ? '=' : B64[n & 63]!
  }
  return out
}

/**
 * The grid as terminal cells: two pixels a cell, the upper one in the
 * foreground of '▀', the lower one behind it. What a Raster element takes.
 */
export function toCells(g: Grid): { columns: number; rows: number; cells: string } {
  const columns = Math.max(1, gridWidth(g))
  const rows = Math.max(1, Math.ceil(g.length / 2))
  const words = new Uint32Array(columns * rows * 3)
  for (let cy = 0; cy < rows; cy++)
    for (let x = 0; x < columns; x++) {
      const top = g[cy * 2]?.[x]
      const bottom = g[cy * 2 + 1]?.[x]
      const hasTop = top !== undefined && top !== '.'
      const hasBottom = bottom !== undefined && bottom !== '.'
      const i = (cy * columns + x) * 3
      if (hasTop) {
        words[i] = 0x2580 // ▀
        words[i + 1] = colorOf(top)
        words[i + 2] = hasBottom ? colorOf(bottom) : DEFAULT_COLOR
      } else if (hasBottom) {
        words[i] = 0x2584 // ▄
        words[i + 1] = colorOf(bottom)
        words[i + 2] = DEFAULT_COLOR
      } else {
        words[i] = 0x20
        words[i + 1] = DEFAULT_COLOR
        words[i + 2] = DEFAULT_COLOR
      }
    }
  // Little-endian u32s, as the Raster element reads them.
  const bytes = new Uint8Array(words.length * 4)
  words.forEach((w, i) => {
    bytes[i * 4] = w & 0xff
    bytes[i * 4 + 1] = (w >>> 8) & 0xff
    bytes[i * 4 + 2] = (w >>> 16) & 0xff
    bytes[i * 4 + 3] = (w >>> 24) & 0xff
  })
  return { columns, rows, cells: base64(bytes) }
}
