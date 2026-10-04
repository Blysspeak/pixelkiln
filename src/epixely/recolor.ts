/**
 * The player's colour on a picture. The sheets of the game carry three key
 * tones that its client swaps for the owner's (client/gfx/recolor.cpp,
 * palette.hpp); the generated pictures carry a magenta mark instead (bands,
 * belts, cloths), in whatever shades the generator drew it.
 */

export type Rgb = readonly [number, number, number]

export interface Tones {
  shadow: Rgb
  main: Rgb
  light: Rgb
}

const rgb = (v: number): Rgb => [v >> 16, (v >> 8) & 255, v & 255]
const tones = (shadow: number, main: number, light: number): Tones => ({ shadow: rgb(shadow), main: rgb(main), light: rgb(light) })

/** client/gfx/palette.hpp kKeyTones. */
export const KEY_TONES: Tones = tones(0xb6202b, 0xff705c, 0xf9a895)

/** client/gfx/palette.cpp kPlayers, P01 to P12 in palette order. */
export const PLAYERS: readonly { name: string; tones: Tones }[] = [
  { name: "красный", tones: tones(0xb6202b, 0xff705c, 0xf9a895) },
  { name: "оранжевый", tones: tones(0xb75904, 0xfe9c48, 0xfbc99e) },
  { name: "жёлтый", tones: tones(0xcb9e07, 0xfae431, 0xfefbb4) },
  { name: "зелёный", tones: tones(0x008a2a, 0x0dd36e, 0x97e2b2) },
  { name: "голубой", tones: tones(0x1ca8b9, 0x86e9ff, 0xe7f9fe) },
  { name: "синий", tones: tones(0x0266ad, 0x5ba3fe, 0x9fbff2) },
  { name: "фиолетовый", tones: tones(0x6b4dbb, 0xb28aff, 0xcbb3f2) },
  { name: "розовый", tones: tones(0xbf7a94, 0xffc1d0, 0xffedf0) },
  { name: "белый", tones: tones(0xaab2bb, 0xf1f6fa, 0xf5f7f9) },
  { name: "бирюзовый", tones: tones(0x08957e, 0x24dec8, 0xa9eee5) },
  { name: "лаймовый", tones: tones(0x88a708, 0xb2f340, 0xeaffdb) },
  { name: "пурпурный", tones: tones(0xac20a6, 0xfe65e1, 0xfca8e0) },
]

const same = (r: number, g: number, b: number, c: Rgb) => r === c[0] && g === c[1] && b === c[2]

/** Which key tone a pixel is, exactly: 0 none, 1 shadow, 2 main, 3 light. */
export function keyTone(r: number, g: number, b: number): 0 | 1 | 2 | 3 {
  if (same(r, g, b, KEY_TONES.shadow)) return 1
  if (same(r, g, b, KEY_TONES.main)) return 2
  return same(r, g, b, KEY_TONES.light) ? 3 : 0
}

/**
 * Which tone a pixel of the magenta mark stands for, 0 when it is not of the
 * mark. The mark is a saturated hue between purple and crimson (295 to 346
 * degrees; the first generated characters measured 312 to 342); dark shades
 * are the shadow, pale ones the light, the rest the main tone. The
 * thresholds are fixed, not spread over one picture, so a band keeps its
 * tones from frame to frame.
 */
export function markTone(r: number, g: number, b: number): 0 | 1 | 2 | 3 {
  const max = Math.max(r, g, b)
  const spread = max - Math.min(r, g, b)
  if (max < 56 || spread === 0 || max !== r) return 0 // In this band of hues red is the largest.
  const hue = (60 * ((((g - b) / spread) % 6) + 6)) % 360
  const saturation = spread / max
  if (hue < 295 || hue > 346 || saturation < 0.55) return 0
  const value = max / 255
  if (value < 0.62) return 1
  return saturation < 0.8 && value > 0.9 ? 3 : 2
}

/** The player's tone a pixel carries by either way: a key tone or the magenta mark. */
export function playerTone(r: number, g: number, b: number): 0 | 1 | 2 | 3 {
  return keyTone(r, g, b) || markTone(r, g, b)
}

/**
 * Paints the player's pixels of an RGBA picture in `to`, in place; alpha is
 * left as it is and clear pixels are skipped. Returns how many pixels were
 * painted. `recolor(px, KEY_TONES)` turns a magenta mark into the key tones
 * a sheet of the game carries.
 */
export function recolor(rgba: Uint8Array | Uint8ClampedArray, to: Tones): number {
  const by = [to.shadow, to.shadow, to.main, to.light] as const
  let painted = 0
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) continue
    const tone = playerTone(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!)
    if (tone === 0) continue
    const c = by[tone]
    rgba[i] = c[0]
    rgba[i + 1] = c[1]
    rgba[i + 2] = c[2]
    painted++
  }
  return painted
}

export const hex = (c: Rgb) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("")
