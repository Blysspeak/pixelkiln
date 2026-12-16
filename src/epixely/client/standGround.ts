import type { GameSheet } from "../scene.ts"
import { tinted } from "./pixels.ts"

/**
 * The ground and the places of the stand: a square of the game's grass big
 * enough for every building in rows and a ring for each character after
 * them. The placing is deterministic, so the rows keep their order as the
 * art changes. `project` reads the placing remembered for the pass, so the
 * draw code needs no map threading.
 */
const HALF_W = 16
const HALF_H = 8
const PER_ROW = 6
const RING_STEP = 12
const RING_START = 7
const RING_CLEAR = 8

export interface Spots {
  /** One place for every building, then one for every character. */
  spots: { x: number; y: number }[]
  /** The side of the ground, in tiles. */
  map: number
}

let placed: Spots = { spots: [], map: 30 }

export function placeStand(buildings: { width: number; height: number }[], characters: { width: number }[]): Spots {
  const rows = Math.max(1, Math.ceil(Math.max(1, buildings.length) / PER_ROW))
  const charRows = Math.max(1, Math.ceil(Math.max(1, characters.length) / PER_ROW))
  const cols = Math.min(Math.max(1, characters.length), PER_ROW)
  // The ground holds every row of buildings and every ring of characters, plus a
  // margin of clear grass, whatever the count of them grows to. The widest ring
  // row sets the side when it is wider than the rows are tall.
  const charSpan = RING_START + (cols - 1) * RING_STEP + RING_CLEAR
  const map = Math.max(30, rows * 9 + charRows * 15 + 14, charSpan)
  const spots: { x: number; y: number }[] = []
  buildings.forEach((b, i) => {
    spots.push({ x: 5 + (i % PER_ROW) * 8 + b.width / 2, y: 7 + Math.floor(i / PER_ROW) * 9 + b.height / 2 })
  })
  characters.forEach((_, i) => {
    spots.push({ x: RING_START + (i % PER_ROW) * RING_STEP, y: rows * 9 + 8 + Math.floor(i / PER_ROW) * 15 })
  })
  return (placed = { spots, map })
}

/** A bare square of grass `map` tiles on a side, with nothing placed on it. */
export function placeGround(map: number): Spots {
  return (placed = { spots: [], map })
}

/** The bounds of everything placed:every spot with its footprint or its ring. */
export function standBounds(spots: Spots, buildings: { width: number; height: number }[]): {
  x0: number
  y0: number
  x1: number
  y1: number
} {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  spots.spots.forEach((s, i) => {
    const b = buildings[i]
    const r = b ? Math.max(b.width, b.height) / 2 + 1 : 6.6
    x0 = Math.min(x0, s.x - r)
    y0 = Math.min(y0, s.y - r)
    x1 = Math.max(x1, s.x + r)
    y1 = Math.max(y1, s.y + r)
  })
  return {
    x0: Number.isFinite(x0) ? x0 : 0,
    y0: Number.isFinite(y0) ? y0 : 0,
    x1: Number.isFinite(x1) ? x1 : 0,
    y1: Number.isFinite(y1) ? y1 : 0,
  }
}

export const mapOf = (): number => placed.map

export function projectStand(x: number, y: number): [number, number] {
  return [placed.map * HALF_W + (x - y) * HALF_W, (x + y) * HALF_H]
}

/** The whole ground as one picture at zoom 1, laid tile by tile like the scene's own. */
export function paintStandGround(grass: GameSheet | null, spots: Spots): HTMLCanvasElement | null {
  if (!grass) return null
  const image = tinted(grass.url, 0)
  const base = grass.meta.anims.find((a) => a.name === "base")
  if (!image || !base) return null
  const canvas = document.createElement("canvas")
  canvas.width = spots.map * HALF_W * 2
  canvas.height = spots.map * HALF_H * 2
  const ctx = canvas.getContext("2d")!
  const { cellW, cellH, anchorX, anchorY } = grass.meta
  for (let y = 0; y < spots.map; y++) {
    for (let x = 0; x < spots.map; x++) {
      const variant = ((x * 73856093) ^ (y * 19349663)) >>> 0
      const [u, v] = projectStand(x, y)
      ctx.drawImage(image, (variant % base.frames) * cellW, base.row * cellH, cellW, cellH, u - anchorX, v - anchorY, cellW, cellH)
    }
  }
  return canvas
}
