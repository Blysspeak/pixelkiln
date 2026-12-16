/**
 * The grove of the nature page, deterministic in the kind and in the count:
 * the same kind and count always lay out the same grove, and another count
 * lays out another one. Everything is in pixels of the ground at zoom 1,
 * measured from the grove's centre, x to the right and y down the screen.
 * Pure numbers, so the server's tests and the page's drawing read one rule.
 */
export interface Scatter {
  /** Where its foot stands, in ground pixels from the grove's centre. */
  x: number
  y: number
  /** Which picture of the kind it is. */
  image: number
  /** Flipped left to right; a grove looks lived-in when its trees differ. */
  mirror: boolean
}

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export interface Grove {
  /** The pictures, the farthest first, for drawing over. */
  things: Scatter[]
  /** Where the feet of the figures for the size stand, beside the grove. */
  figures: { x: number; y: number }[]
  /** What the camera is set by: every picture and every figure, whole. */
  bounds: Box
}

/**
 * How thick the grove is: the ground one picture gets, as a share of the
 * picture's width. The grove's half-width is this share of the width times
 * the square root of the count, so a grove of any count is equally thick.
 * 0.41 is the grove the owner approved: 26 oaks 64 wide, 270 pixels across.
 */
export const GROVE_STEP = 0.41
/** Two neighbours stand no closer than this share of the step across, and half of it down. */
const GROVE_GAP = 0.65
/** How many places are tried for one picture before the gap is given up. */
const TRIES = 400

function seeded(seed: string): () => number {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    h ^= h >>> 16
    return (h >>> 0) / 4294967296
  }
}

/**
 * `count` things of `images` pictures, each `picture` big on the ground, in
 * an ellipse twice as wide as tall, with one figure of each of the `figures`
 * widths standing at its near edge: the first on the left, the next on the right.
 */
export function groveOf(
  kind: string, count: number, images: number, mirror: boolean,
  picture: { width: number; height: number }, figures: number[],
): Grove {
  const rng = seeded(`${kind}:${count}`)
  const step = GROVE_STEP * picture.width
  const across = step * Math.sqrt(count)
  const down = across / 2
  const gapX = step * GROVE_GAP
  const gapY = gapX / 2
  const feet: { x: number; y: number }[] = []
  while (feet.length < count) {
    let x = 0
    let y = 0
    for (let tries = 0; tries < TRIES; tries++) {
      const u = rng() * 2 - 1
      const v = rng() * 2 - 1
      if (u * u + v * v > 1) continue
      x = Math.round(u * across)
      y = Math.round(v * down)
      if (feet.every((f) => Math.abs(f.x - x) > gapX || Math.abs(f.y - y) > gapY)) break
    }
    feet.push({ x, y })
  }
  const things = feet
    .map((f): Scatter => ({ ...f, image: images > 1 ? Math.floor(rng() * images) : 0, mirror: mirror && rng() < 0.5 }))
    .sort((a, b) => a.y - b.y || a.x - b.x)
  const bounds: Box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
  const take = (left: number, top: number, right: number, bottom: number): void => {
    bounds.left = Math.min(bounds.left, left)
    bounds.top = Math.min(bounds.top, top)
    bounds.right = Math.max(bounds.right, right)
    bounds.bottom = Math.max(bounds.bottom, bottom)
  }
  for (const t of things) take(t.x - picture.width / 2, t.y - picture.height, t.x + picture.width / 2, t.y)
  // The figures stand in front of the grove and clear of it: half a picture beyond the
  // ellipse's side, an eighth below its near edge, a further one a figure's width out.
  const stand = figures.map((width, i) => {
    const out = Math.round(across + picture.width / 2 + Math.floor(i / 2) * width)
    return { x: i % 2 === 0 ? -out : out, y: Math.round(down + picture.width / 8) }
  })
  // A figure is drawn in a square of its width, its feet a little above the square's bottom.
  stand.forEach((f, i) => take(f.x - figures[i]! / 2, f.y - figures[i]!, f.x + figures[i]! / 2, f.y + figures[i]! / 4))
  return { things, figures: stand, bounds }
}

/**
 * The camera a box is wholly seen by on a canvas: the largest of `zooms` at
 * which the box fits with `margin` screen pixels around it and `below` more
 * under it (the names of the figures), and where the grove's centre then
 * lands. When none fits, the smallest zoom, centred all the same.
 */
export function frameOf(
  box: Box, width: number, height: number, zooms: number[], margin = 12, below = 16,
): { zoom: number; x: number; y: number } {
  const sorted = [...zooms].sort((a, b) => a - b)
  const fits = (z: number) => (box.right - box.left) * z + margin * 2 <= width && (box.bottom - box.top) * z + margin * 2 + below <= height
  const zoom = sorted.filter(fits).pop() ?? sorted[0] ?? 1
  return {
    zoom,
    x: Math.round((width - (box.left + box.right) * zoom) / 2),
    y: Math.round((height - below - (box.top + box.bottom) * zoom) / 2),
  }
}
