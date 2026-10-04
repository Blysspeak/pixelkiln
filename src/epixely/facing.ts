/**
 * Which drawn direction a figure is shown from, by the way it moves on the
 * screen. Shared by the isometric scene in the browser and by the export of
 * a character to a sheet of the game.
 */

export const DIRS = ["south", "south-east", "east", "north-east", "north", "north-west", "west", "south-west"] as const
export type Dir = (typeof DIRS)[number]

/** The suffix of a row in a sheet of the game: `walk_s`, `walk_e`, `walk_n`, `walk_w`. */
export const DIR_SUFFIX: Record<Dir, string> = {
  south: "s", "south-east": "se", east: "e", "north-east": "ne",
  north: "n", "north-west": "nw", west: "w", "south-west": "sw",
}

const MIRROR: Partial<Record<Dir, Dir>> = {
  west: "east", east: "west", "north-west": "north-east", "north-east": "north-west",
  "south-west": "south-east", "south-east": "south-west",
}

export function isDir(name: string): name is Dir {
  return (DIRS as readonly string[]).includes(name)
}

export function dirOfSuffix(suffix: string): Dir | null {
  return DIRS.find((d) => DIR_SUFFIX[d] === suffix) ?? null
}

const diagonal = (d: Dir) => d.includes("-")

/** A picture to draw: of direction `dir`, mirrored left to right when `flip`. */
export interface Facing {
  dir: Dir
  flip: boolean
}

/** `want` itself when it is drawn, else its mirror image flipped; null when neither is. */
export function drawnOrMirrored(want: Dir, have: readonly Dir[]): Facing | null {
  if (have.includes(want)) return { dir: want, flip: false }
  const mirror = MIRROR[want]
  return mirror && have.includes(mirror) ? { dir: mirror, flip: true } : null
}

/** Steps of 45 degrees between two directions, 0 to 4. */
function apart(a: Dir, b: Dir): number {
  const d = Math.abs(DIRS.indexOf(a) - DIRS.indexOf(b))
  return Math.min(d, 8 - d)
}

/**
 * The drawn picture nearest to `want`: itself, its mirror, else the nearest
 * of what is drawn (a mirror counts as drawn). South when nothing is drawn.
 */
export function nearest(want: Dir, have: readonly Dir[]): Facing {
  const exact = drawnOrMirrored(want, have)
  if (exact) return exact
  let best: Facing = { dir: "south", flip: false }
  let bestGap = 9
  for (const d of DIRS) {
    const f = drawnOrMirrored(d, have)
    if (f && apart(d, want) < bestGap) {
      best = f
      bestGap = apart(d, want)
    }
  }
  return best
}

/**
 * The direction a screen offset points to (x right, y down). With `eight`,
 * the nearest of the eight. Without, the game's own rule: an offset that is
 * nearly diagonal keeps `keep`, and so does none at all, so a figure drawn in
 * four directions does not flip at every step.
 */
export function headingOf(sx: number, sy: number, eight: boolean, keep: Dir): Dir {
  if (sx === 0 && sy === 0) return keep
  if (eight) {
    const turn = Math.round(Math.atan2(sy, sx) / (Math.PI / 4)) // 0 east, 2 south, -2 north
    return DIRS[(((2 - turn) % 8) + 8) % 8]!
  }
  const ax = Math.abs(sx)
  const ay = Math.abs(sy)
  if (ax * 4 > ay * 5) return sx > 0 ? "east" : "west"
  if (ay * 4 > ax * 5) return sy > 0 ? "south" : "north"
  if (!diagonal(keep)) return keep
  return ax >= ay ? (sx > 0 ? "east" : "west") : sy > 0 ? "south" : "north"
}

/** What a figure is drawn from: the facing, the heading it was chosen for, and whether the loop plays. */
export interface Pose extends Facing {
  heading: Dir
  animated: boolean
}

/**
 * What a figure moving by (sx, sy) on the screen is drawn from. `stills` are
 * the directions its standing pictures are drawn in, `moving` those of the
 * loop wanted (none: standing). The loop is used where it is drawn for the
 * heading or for its mirror; elsewhere the standing picture of the heading
 * stands in and `animated` is false.
 */
export function poseOf(sx: number, sy: number, stills: readonly Dir[], moving: readonly Dir[], keep: Dir): Pose {
  const heading = headingOf(sx, sy, [...stills, ...moving].some(diagonal), keep)
  const loop = drawnOrMirrored(heading, moving)
  if (loop) return { ...loop, heading, animated: true }
  if (stills.length === 0 && moving.length > 0) return { ...nearest(heading, moving), heading, animated: true }
  return { ...nearest(heading, stills), heading, animated: false }
}
