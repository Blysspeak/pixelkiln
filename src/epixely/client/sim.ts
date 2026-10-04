import type { Dir } from "../facing.ts"

/**
 * The walkers of the isometric scene: where each one is, where it is going,
 * and how long it rests. No drawing and no DOM, so the rules can be tested.
 * Positions are in tiles of the game's map.
 */
export interface Bounds {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface Actor {
  /** Which member of the cast it is drawn as. */
  cast: number
  x: number
  y: number
  tx: number
  ty: number
  /** Seconds left to stand; 0 while walking. */
  wait: number
  /** Tiles a second. */
  speed: number
  moving: boolean
  /** The last step on the screen (x right, y down); the facing is chosen by it. */
  sx: number
  sy: number
  /** The heading it was last drawn in, kept through near-diagonal steps and rests. */
  keep: Dir
  /** Seconds since it was made; the frame of a loop is taken from it. */
  clock: number
}

/** A small seeded generator, so a scene looks the same on every load. */
export function makeRng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A step in tiles as it looks on the screen: a tile is a diamond twice as wide as it is high. */
export function onScreen(dx: number, dy: number): [number, number] {
  return [(dx - dy) * 2, dx + dy]
}

const within = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const spot = (b: Bounds, rnd: () => number): [number, number] => [b.x0 + rnd() * (b.x1 - b.x0), b.y0 + rnd() * (b.y1 - b.y0)]

export function makeActor(cast: number, speed: number, bounds: Bounds, rnd: () => number): Actor {
  const [x, y] = spot(bounds, rnd)
  const [tx, ty] = spot(bounds, rnd)
  return { cast, x, y, tx, ty, wait: rnd() * 1.5, speed, moving: false, sx: 0, sy: 0, keep: "south", clock: rnd() * 10 }
}

/** Moves one walker by `dt` seconds: towards its target, then a rest, then a new target. */
export function stepActor(a: Actor, dt: number, bounds: Bounds, rnd: () => number): void {
  a.clock += dt
  if (a.wait > 0) {
    a.moving = false
    a.wait -= dt
    if (a.wait <= 0) {
      a.wait = 0
      ;[a.tx, a.ty] = spot(bounds, rnd)
    }
    return
  }
  const dx = a.tx - a.x
  const dy = a.ty - a.y
  const left = Math.hypot(dx, dy)
  const pace = a.speed * dt
  if (left <= pace) {
    a.x = a.tx
    a.y = a.ty
    a.moving = false
    a.wait = 0.6 + rnd() * 2.4
    return
  }
  a.x += (dx / left) * pace
  a.y += (dy / left) * pace
  a.moving = true
  ;[a.sx, a.sy] = onScreen(dx, dy)
}

/** Sends every walker to a point, each to its own place of a loose crowd around it. */
export function sendAll(actors: Actor[], x: number, y: number, bounds: Bounds, rnd: () => number): void {
  const spread = Math.min(4, 0.35 * Math.sqrt(actors.length))
  for (const a of actors) {
    const angle = rnd() * Math.PI * 2
    const far = Math.sqrt(rnd()) * spread
    a.tx = within(x + Math.cos(angle) * far, bounds.x0, bounds.x1)
    a.ty = within(y + Math.sin(angle) * far, bounds.y0, bounds.y1)
    a.wait = 0
  }
}
