import { despots } from "../despots.ts"
import { byPalette, type Palette } from "../palette.ts"
import { PLAYERS, recolor } from "../recolor.ts"

/**
 * Pictures of the scene in a player's colour. A picture is loaded once and
 * kept as plain pixels; each colour asked for is painted from those once and
 * kept as a canvas, so a crowd of a hundred draws from a handful of them.
 */
interface Base {
  width: number
  height: number
  pixels: ImageData
  /** One past the lowest row with anything in it: where a figure's feet are. */
  floor: number
}

const bases = new Map<string, Base | null>()
const painted = new Map<string, HTMLCanvasElement>()
/** The palette a picture's character stands for, by its URL; none: the hue rule cuts the mark. */
const palettes = new Map<string, Palette>()
let onLoad = () => {}
let bust = ""

/** Names the palette of every URL of a character (or none); call before the pictures load. */
export function registerPalette(urls: Iterable<string>, palette: Palette | null): void {
  for (const url of urls) palettes.set(url, palette ?? { colors: [] })
}

/** Forgets every loaded picture, so the next ask loads them anew; `v` busts the browser cache. */
export function forgetPictures(v: string): void {
  bust = v ? "?" + v : ""
  bases.clear()
  painted.clear()
}

/** Called whenever a picture finishes loading, so a still scene redraws. */
export function whenLoaded(fn: () => void): void {
  onLoad = fn
}

function floorOf(pixels: ImageData): number {
  for (let y = pixels.height - 1; y >= 0; y--) {
    for (let x = 0; x < pixels.width; x++) {
      if (pixels.data[(y * pixels.width + x) * 4 + 3]) return y + 1
    }
  }
  return pixels.height
}

function base(url: string): Base | null {
  const known = bases.get(url)
  if (known !== undefined) return known
  bases.set(url, null)
  const img = new Image()
  img.onload = () => {
    const canvas = document.createElement("canvas")
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!
    ctx.drawImage(img, 0, 0)
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const palette = palettes.get(url)
    if (palette && palette.colors.length > 0) byPalette(pixels.data, { width: canvas.width, height: canvas.height }, palette)
    else despots(pixels.data, { width: canvas.width, height: canvas.height })
    bases.set(url, { width: canvas.width, height: canvas.height, pixels, floor: floorOf(pixels) })
    onLoad()
  }
  img.src = url + bust
  return null
}

/** The picture at `url` in the colour of player `color`; undefined until it has loaded. */
export function tinted(url: string, color: number): HTMLCanvasElement | undefined {
  const key = color + "|" + url
  const done = painted.get(key)
  if (done) return done
  const from = base(url)
  if (!from) return undefined
  const canvas = document.createElement("canvas")
  canvas.width = from.width
  canvas.height = from.height
  const pixels = new ImageData(new Uint8ClampedArray(from.pixels.data), from.width, from.height)
  recolor(pixels.data, PLAYERS[color]!.tones)
  canvas.getContext("2d")!.putImageData(pixels, 0, 0)
  painted.set(key, canvas)
  return canvas
}

/** Where the feet are in the picture at `url`: the middle of its lowest row; undefined until it has loaded. */
export function feetOf(url: string): { x: number; y: number } | undefined {
  const from = base(url)
  return from ? { x: from.width / 2, y: from.floor } : undefined
}
