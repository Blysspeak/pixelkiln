import { playerTone } from "./recolor.ts"

/**
 * Specks of the magenta mark the generator leaves by mistake: a stray pixel or
 * two on a hand or a chest that recolor would paint in the player's colour.
 * A connected group (8 neighbours) of at most `SPECK` mark pixels is not a
 * mark; each of its pixels takes the colour of its most common neighbour that
 * is opaque and not of the mark. Measured on worker_8 (the probe script of
 * 04.10): 80 groups of 1 to 3 pixels in 39 of 48 pictures, while a real band
 * or cloth is 6 and more — 3 leaves a gap either way.
 */
const SPECK = 3

interface Size {
  width: number
  height: number
}

const marked = (data: Uint8Array | Uint8ClampedArray, i: number): boolean =>
  data[i + 3] !== 0 && playerTone(data[i]!, data[i + 1]!, data[i + 2]!) !== 0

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
 * Removes the specks of the mark from an RGBA picture, in place: every group
 * of at most 3 connected mark pixels takes its neighbours' most common
 * opaque non-mark colour. Returns how many pixels were rewritten. Call once
 * on load; the walk of the groups is one pass over the picture.
 */
export function despots(data: Uint8Array | Uint8ClampedArray, size: Size): number {
  const seen = new Uint8Array(size.width * size.height)
  let fixed = 0
  for (let p = 0; p < seen.length; p++) {
    if (seen[p] || !marked(data, p * 4)) continue
    // Collect the whole connected group of mark pixels from here.
    const group: number[] = []
    const wave: number[] = [p]
    seen[p] = 1
    while (wave.length) {
      const at = wave.pop()!
      group.push(at)
      for (const n of neighbours(size, at * 4)) {
        const q = n / 4
        if (!seen[q] && marked(data, n)) {
          seen[q] = 1
          wave.push(q)
        }
      }
    }
    if (group.length > SPECK) continue
    const counts = new Map<number, number>()
    for (const at of group) {
      for (const n of neighbours(size, at * 4)) {
        if (marked(data, n)) continue
        const a = data[n + 3]!
        if (a === 0) continue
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
    if (best < 0) continue // Mark alone on empty ground: nothing to blend into.
    for (const at of group) {
      const i = at * 4
      data[i] = (pick >> 16) & 255
      data[i + 1] = (pick >> 8) & 255
      data[i + 2] = pick & 255
      fixed++
    }
  }
  return fixed
}
