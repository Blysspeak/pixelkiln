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

export interface Spots {
  /** One place for every building, then one for every character. */
  spots: { x: number; y: number }[]
  /** The side of the ground, in tiles. */
  map: number
}

let placed: Spots = { spots: [], map: 30 }

export function placeStand(buildings: { width: number; height: number }[], characters: unknown[]): Spots {
  const rows = Math.max(1, Math.ceil(Math.max(1, buildings.length) / PER_ROW))
  const map = Math.max(30, rows * 9 + 16)
  const spots: { x: number; y: number }[] = []
  buildings.forEach((b, i) => {
    spots.push({ x: 4 + (i % PER_ROW) * 7 + b.width / 2, y: 6 + Math.floor(i / PER_ROW) * 9 + b.height / 2 })
  })
  characters.forEach((_, i) => {
    spots.push({ x: 5 + (i % PER_ROW) * 12, y: rows * 9 + 8 + Math.floor(i / PER_ROW) * 14 })
  })
  return (placed = { spots, map })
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
