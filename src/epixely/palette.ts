/**
 * The palette of a character's reference (art/units/<id>/palette.json): of
 * every exact color of its standing pictures, whether it is of the player's
 * mark and in which tone. With one, the mark is cut by it alone — a color the
 * file does not name is first made the nearest it does (redmean, as the eye
 * tells colors apart cheaply) — and the hue rule of despots.ts stays the
 * fallback for a character without the file. The rules here are the port of
 * the game's own tools/art/palette.py; keep them alike.
 */
export interface PalColor {
  rgb: readonly [number, number, number]
  /** The player's tone the color stands for; null: `other`, not of the mark. */
  tone: 0 | 1 | 2 | null
  /** A key color that is also drawn outside the mark: only in a group with key pixels. */
  shared: boolean
}

export interface Palette {
  colors: PalColor[]
}

/** One palette.json as written in the art project; roles as strings. */
export interface PaletteJson {
  character?: string
  colors?: { hex?: string; role?: string; shared?: boolean }[]
}

const rgbOf = (hex: string): [number, number, number] | null => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const v = m[1]!
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)]
}

const TONES = ["key.shadow", "key.main", "key.light"] as const

/** A palette.json into its working shape; null when it names no key color. */
export function parsePalette(json: PaletteJson): Palette | null {
  const colors: PalColor[] = []
  for (const entry of json.colors ?? []) {
    const rgb = entry.hex ? rgbOf(entry.hex) : null
    if (!rgb) continue
    const at = entry.role ? (TONES as readonly string[]).indexOf(entry.role) : -1
    colors.push({ rgb, tone: at === -1 ? null : (at as 0 | 1 | 2), shared: entry.shared === true })
  }
  return colors.some((c) => c.tone !== null) ? { colors } : null
}

/** How far apart two colors look, following the eye cheaply (black to white is 765). */
export function redmean(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  const mean = (a[0] + b[0]) / 2
  const dr = a[0] - b[0]
  const dg = a[1] - b[1]
  const db = a[2] - b[2]
  return Math.sqrt((2 + mean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - mean) / 256) * db * db)
}

interface Size {
  width: number
  height: number
}

const neighbours = ({ width, height }: Size, i: number): number[] => {
  const x = (i / 4) % width
  const y = Math.floor(i / 4 / width)
  const out: number[] = []
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue
      const nx = x + dx
      const ny = y + dy
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
      out.push((ny * width + nx) * 4)
    }
  }
  return out
}

const KEY = [
  [0xb6, 0x20, 0x2b],
  [0xff, 0x70, 0x5c],
  [0xf9, 0xa8, 0x95],
] as const

/**
 * Cuts the player's mark of an RGBA picture by the palette, in place: every
 * pixel's color is first made one the file names (the nearest, measured the
 * eye's way), the mark grows from the key colors that are not shared and
 * takes the shared ones in, groups of at most 3 dissolve into their
 * surroundings, and the rest take the key tones `recolor` then swaps for the
 * player's. Returns how many pixels were rewritten. Call once on load.
 */
export function byPalette(data: Uint8Array | Uint8ClampedArray, size: Size, palette: Palette): number {
  const { colors } = palette
  const nearest = new Map<number, PalColor>()
  const of = (r: number, g: number, b: number): PalColor | undefined => {
    const key = (r << 16) | (g << 8) | b
    let found = nearest.get(key)
    if (found === undefined) {
      let best = Infinity
      for (const c of colors) {
        const d = redmean([r, g, b], c.rgb)
        if (d < best) {
          best = d
          found = c
        }
      }
      nearest.set(key, found!)
    }
    return found
  }

  // First pass: every color becomes one the palette names, so the mark is cut
  // by exact colors alone from here on.
  let rewritten = 0
  const tone: (PalColor | null)[] = new Array(size.width * size.height).fill(null)
  for (let p = 0; p < tone.length; p++) {
    const i = p * 4
    if (data[i + 3] === 0) continue
    const c = of(data[i]!, data[i + 1]!, data[i + 2]!)!
    if (data[i] !== c.rgb[0] || data[i + 1] !== c.rgb[1] || data[i + 2] !== c.rgb[2]) {
      data[i] = c.rgb[0]
      data[i + 1] = c.rgb[1]
      data[i + 2] = c.rgb[2]
      rewritten++
    }
    tone[p] = c.tone === null ? null : c
  }

  // The mark: groups grown from key colors that are not shared, taking the
  // shared ones in, and dissolved or toned as despots does.
  const seen = new Uint8Array(size.width * size.height)
  let fixed = 0
  for (let p = 0; p < tone.length; p++) {
    if (seen[p] || !tone[p] || tone[p]!.shared) continue
    const group: number[] = []
    const wave: number[] = [p]
    seen[p] = 1
    while (wave.length) {
      const at = wave.pop()!
      group.push(at)
      for (const n of neighbours(size, at * 4)) {
        const q = n / 4
        if (!seen[q] && tone[q] && (tone[q]!.shared || tone[q]!.tone !== null)) {
          seen[q] = 1
          wave.push(q)
        }
      }
    }
    if (group.length > 3) {
      for (const at of group) {
        const i = at * 4
        const k = KEY[tone[at]!.tone!]
        data[i] = k[0]
        data[i + 1] = k[1]
        data[i + 2] = k[2]
        fixed++
      }
      continue
    }
    const counts = new Map<number, number>()
    for (const at of group) {
      for (const n of neighbours(size, at * 4)) {
        if (tone[n / 4]) continue
        if (data[n + 3] === 0) continue
        const k = (data[n]! << 16) | (data[n + 1]! << 8) | data[n + 2]!
        counts.set(k, (counts.get(k) ?? 0) + 1)
      }
    }
    let best = -1
    let pick = 0
    for (const [k, count] of counts) {
      if (count > best) {
        best = count
        pick = k
      }
    }
    if (best >= 0) {
      for (const at of group) {
        const i = at * 4
        data[i] = (pick >> 16) & 255
        data[i + 1] = (pick >> 8) & 255
        data[i + 2] = pick & 255
        fixed++
      }
    }
  }
  return rewritten + fixed
}
