import { readFileSync } from "node:fs"
import path from "node:path"
import { decodePng } from "../png.ts"
import type { Dir } from "./facing.ts"

/**
 * The rules by which the game's tools/art/pixellab_sheet.py folds the art
 * into a sheet, so the gallery can play exactly what the game will draw:
 * the frames a loop gives the sheet — the skip at the start, the standing
 * first picture of a gait, the cut at the end — and the animation groups
 * the project does not take, all read from art/account.json again on every
 * rebuild the way art/ itself is read. A unit on land turns four ways: the
 * two drawn diagonals and their mirrors.
 */
export interface SheetAccount {
  /** Animation group ids (the part after `#` of an item's objectId) the project does not take. */
  ignore: string[]
  cut: Record<string, number>
  skip: Record<string, number>
  fps: Record<string, number>
}

/** The four ways a unit on land turns: two drawn diagonals and their mirrors. */
export const GAME_DIRS: Dir[] = ["south-east", "north-east", "south-west", "north-west"]
/** The straight facings of the old poses: drawn in art/, unused by the game. */
export const UNUSED_DIRS: Dir[] = ["south", "east", "north", "west"]
/** A gait drawn from the standing picture begins with that very picture; the sheet leaves it out. */
export const GAITS = new Set(["walk", "carry"])

export function readSheetAccount(art: string | undefined): SheetAccount {
  if (!art) return { ignore: [], cut: {}, skip: {}, fps: {} }
  try {
    const raw = JSON.parse(readFileSync(path.join(art, "account.json"), "utf8")) as Partial<SheetAccount>
    return {
      ignore: Array.isArray(raw.ignore) ? raw.ignore : [],
      cut: raw.cut ?? {},
      skip: raw.skip ?? {},
      fps: raw.fps ?? {},
    }
  } catch {
    return { ignore: [], cut: {}, skip: {}, fps: {} }
  }
}

/** Whether an animation item belongs to a group the project does not take. */
export function ignoredGroup(objectId: string | null, account: SheetAccount): boolean {
  if (!objectId || account.ignore.length === 0) return false
  const group = objectId.split("#")[1] ?? objectId
  return account.ignore.includes(group)
}

const pixelsOf = new Map<string, Buffer | null>()
const CELL = 48

/** The picture centered on the sheet's cell, cropped or padded the way the game's builder loads one. */
function centered(png: { pixels: Buffer; width: number; height: number }): Buffer {
  if (png.width === CELL && png.height === CELL) return png.pixels
  const out = Buffer.alloc(CELL * CELL * 4)
  const x0 = Math.floor((CELL - png.width) / 2)
  const y0 = Math.floor((CELL - png.height) / 2)
  for (let sy = 0; sy < png.height; sy++) {
    const ty = y0 + sy
    if (ty < 0 || ty >= CELL) continue
    for (let sx = 0; sx < png.width; sx++) {
      const tx = x0 + sx
      if (tx < 0 || tx >= CELL) continue
      png.pixels.copy(out, (ty * CELL + tx) * 4, (sy * png.width + sx) * 4, (sy * png.width + sx) * 4 + 4)
    }
  }
  return out
}

function pixelsEqual(a: string, b: string): boolean {
  if (a === b) return true
  for (const p of [a, b]) {
    if (!pixelsOf.has(p)) {
      let px: Buffer | null = null
      try {
        px = centered(decodePng(readFileSync(p)))
      } catch {
        // The file is gone or unreadable: not equal, and not worth retrying either.
      }
      pixelsOf.set(p, px)
    }
  }
  const pa = pixelsOf.get(a)
  const pb = pixelsOf.get(b)
  if (pa == null || pb == null || pa.length !== pb.length) return false
  for (let i = 0; i < pa.length; i += 4) {
    const alpha = pa[i + 3]!
    if (alpha !== pb[i + 3]) return false
    // The colour under full transparency is bleed the game never draws; the builder's loader drops it.
    if (alpha > 0 && (pa[i] !== pb[i] || pa[i + 1] !== pb[i + 1] || pa[i + 2] !== pb[i + 2])) return false
  }
  return true
}

/**
 * The frames of one loop that go into the sheet, in the builder's own order:
 * a gait's standing first picture drops, then the skip from the start, then
 * the cut from the end. `key` is the asset id the rules name
 * (`worker.walk.north-east`), `paths` the files of `frames` in the same
 * order, `stillPath` the standing picture of that direction.
 */
export function sheetFrames(
  pose: string,
  key: string,
  frames: string[],
  paths: string[],
  stillPath: string | null,
  account: SheetAccount,
): string[] {
  let from = 0
  if (GAITS.has(pose) && frames.length > 1 && stillPath && paths[0] && pixelsEqual(paths[0]!, stillPath)) from = 1
  from += Math.max(0, account.skip[key] ?? 0)
  const to = frames.length - Math.max(0, account.cut[key] ?? 0)
  return frames.slice(from, Math.max(0, to))
}
