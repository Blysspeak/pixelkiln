import { KEY_TONES } from "./recolor.ts"

/**
 * The mark of the player's colour on a generated picture, made whole and
 * cleaned of specks. `markTone` alone sees only the purple band of hues
 * (295 to 346); the crimson shades and pink lights of a cloth fall just past
 * 346 and would stay unpainted, while a stray dot or two on a hand or a
 * chest would paint. So: the pixels `markTone` sees are seeds; a redder
 * neighbour (hue 346 to 360, saturation from 0.45) joins the group it
 * touches, again and again, and takes the key tone its own brightness
 * stands for, so `recolor` paints it with the rest. A finished group of at
 * most `SPECK` mark pixels is not a mark: each of its pixels takes the
 * colour of its most common opaque neighbour not of the mark. Measured on
 * worker_8 (the probe of 04.10): specks are 1 to 3 pixels in a group, a
 * real band or cloth is 6 and more.
 */
const SPECK = 3

interface Size {
  width: number
  height: number
}

/** The hue band a mark is cut by when a character has no palette: from the settings. */
export interface MarkWindow {
  hue: [number, number]
  minSaturation: number
}

/** The window the gallery has drawn marks in since it began; a project setting can move it. */
export const DEFAULT_MARK: MarkWindow = { hue: [295, 346], minSaturation: 0.55 }

let markWindow = DEFAULT_MARK

/** Sets the hue window every picture without a palette of its own is cut by. */
export function setMarkWindow(w: MarkWindow): void {
  markWindow = w
}

/** The redder edge of the mark: hue 346 to 360, saturation from 0.45, opaque. */
function joinsMark(r: number, g: number, b: number, a: number): boolean {
  if (a === 0) return false
  const max = Math.max(r, g, b)
  const spread = max - Math.min(r, g, b)
  if (max < 56 || spread === 0 || max !== r) return false
  const hue = (60 * ((((g - b) / spread) % 6) + 6)) % 360
  return hue > markWindow.hue[1] && hue < 360 && spread / max >= 0.45
}

/** The key tone a joined pixel stands for by the mark's own brightness rule. */
function joinedTone(r: number, g: number, b: number): 1 | 2 | 3 {
  const max = Math.max(r, g, b)
  const value = max / 255
  const saturation = (max - Math.min(r, g, b)) / max
  if (value < 0.62) return 1
  return saturation < 0.8 && value > 0.9 ? 3 : 2
}

/** The hue rule with the window of the settings, not the one baked into markTone. The
 * window is where the mark's colour lies, whatever channel of it is the largest. */
function seedTone(r: number, g: number, b: number): 0 | 1 | 2 | 3 {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const spread = max - min
  if (max < 56 || spread === 0) return 0
  let hue: number
  if (max === r) hue = 60 * (((g - b) / spread) % 6)
  else if (max === g) hue = 60 * ((b - r) / spread + 2)
  else hue = 60 * ((r - g) / spread + 4)
  hue = (hue + 360) % 360
  if (hue < markWindow.hue[0] || hue > markWindow.hue[1] || spread / max < markWindow.minSaturation) return 0
  const value = max / 255
  return value < 0.62 ? 1 : spread / max < 0.8 && value > 0.9 ? 3 : 2
}

const marked = (data: Uint8Array | Uint8ClampedArray, i: number): boolean =>
  data[i + 3] !== 0 && seedTone(data[i]!, data[i + 1]!, data[i + 2]!) !== 0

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

/**
 * Prepares the mark of an RGBA picture, in place: the redder edge joins its
 * group and takes a key tone, groups of at most 3 mark pixels dissolve into
 * their surroundings. Returns how many pixels were rewritten. Call once on
 * load, before `recolor`.
 */
export function despots(data: Uint8Array | Uint8ClampedArray, size: Size): number {
  // Grow the seeds to the whole mark: every seed, and what joins it.
  const mark = new Set<number>()
  const wave: number[] = []
  for (let p = 0; p < size.width * size.height; p++) {
    if (marked(data, p * 4)) {
      mark.add(p)
      wave.push(p)
    }
  }
  const joined = new Set<number>()
  while (wave.length) {
    const at = wave.pop()!
    for (const n of neighbours(size, at * 4)) {
      const q = n / 4
      if (mark.has(q)) continue
      if (!joinsMark(data[n]!, data[n + 1]!, data[n + 2]!, data[n + 3]!)) continue
      mark.add(q)
      joined.add(q)
      wave.push(q)
    }
  }

  // Split the mark into groups; a small one dissolves into its neighbours.
  const seen = new Set<number>()
  let fixed = 0
  for (const seedPixel of mark) {
    if (seen.has(seedPixel)) continue
    const group: number[] = []
    const stack = [seedPixel]
    seen.add(seedPixel)
    while (stack.length) {
      const at = stack.pop()!
      group.push(at)
      for (const n of neighbours(size, at * 4)) {
        const q = n / 4
        if (!seen.has(q) && mark.has(q)) {
          seen.add(q)
          stack.push(q)
        }
      }
    }
    if (group.length > SPECK) continue
    const counts = new Map<number, number>()
    for (const at of group) {
      for (const n of neighbours(size, at * 4)) {
        if (mark.has(n / 4)) continue
        if (data[n + 3] === 0) continue
        const key = (data[n]! << 16) | (data[n + 1]! << 8) | data[n + 2]!
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
    }
    let best = -1
    let pick = 0
    for (const [key, count] of counts) {
      if (count > best) {
        best = count
        pick = key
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
    mark.delete(seedPixel)
    for (const at of group) if (at !== seedPixel) mark.delete(at)
  }

  // What joined takes the key tone of its own brightness; recolor paints it.
  const by = [KEY_TONES.shadow, KEY_TONES.main, KEY_TONES.light]
  for (const q of joined) {
    if (!mark.has(q)) continue // It dissolved with its group.
    const i = q * 4
    const c = by[joinedTone(data[i]!, data[i + 1]!, data[i + 2]!) - 1]!
    data[i] = c[0]
    data[i + 1] = c[1]
    data[i + 2] = c[2]
    fixed++
  }
  return fixed
}
