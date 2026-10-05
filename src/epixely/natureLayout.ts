/**
 * The scatter of one meadow of the nature page, deterministic in the kind
 * and in the count: the same kind and count always lay out the same meadow,
 * and another count lays out another one. Pure numbers, so the server's
 * tests and the page's drawing read one rule.
 */
export interface Scatter {
  /** Where on the ground its foot stands, in tiles. */
  x: number
  y: number
  /** Which picture of the kind it is. */
  image: number
  /** Flipped left to right; a meadow looks lived-in when its trees differ. */
  mirror: boolean
}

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

/** `count` things of `images` pictures on a `map`-tile meadow, deepest last. */
export function scatterOf(kind: string, count: number, images: number, map: number, mirror: boolean): Scatter[] {
  const rng = seeded(`${kind}:${count}`)
  const at: Scatter[] = []
  for (let i = 0; i < count; i++) {
    const x = 2 + rng() * (map - 5)
    const y = 2 + rng() * (map - 5)
    at.push({ x, y, image: images > 1 ? Math.floor(rng() * images) : 0, mirror: mirror && rng() < 0.5 })
  }
  return at.sort((a, b) => a.x + a.y - (b.x + b.y))
}
