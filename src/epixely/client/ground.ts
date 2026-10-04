import type { GameBuilding, GameSheet, IsoScene } from "../scene.ts"
import { makeRng, type Bounds } from "./sim.ts"
import { tinted } from "./pixels.ts"

/**
 * The lay of the scene: a square of the game's ground in 2:1 diamonds, the
 * buildings in a yard along its north side, trees round the edge, and an
 * open meadow in the middle for the walkers.
 */
export const MAP = 30
/** Half a tile on the screen at zoom 1: a diamond is 32 by 16 art pixels. */
export const HALF_W = 16
export const HALF_H = 8

export interface Placed {
  building: GameBuilding
  /** The top corner of its footprint, in tiles. */
  x: number
  y: number
}

export interface Tree {
  x: number
  y: number
  frame: number
}

export interface Layout {
  buildings: Placed[]
  trees: Tree[]
  earth: Set<number>
  /** Where the walkers go. */
  meadow: Bounds
  /** Where the standing pairs of new and old begin, and the row they stand along. */
  lineup: { x: number; y: number }
}

/** Where a point of the map is on the ground picture at zoom 1. */
export function project(x: number, y: number): [number, number] {
  return [MAP * HALF_W + (x - y) * HALF_W, (x + y) * HALF_H]
}

/** The point of the map under a point of the ground picture at zoom 1. */
export function unproject(u: number, v: number): [number, number] {
  const a = (u - MAP * HALF_W) / HALF_W
  const b = v / HALF_H
  return [(a + b) / 2, (b - a) / 2]
}

export function layOut(scene: IsoScene): Layout {
  const rnd = makeRng(7)
  const buildings: Placed[] = []
  const earth = new Set<number>()
  let x = 3
  let deepest = 0
  for (const building of scene.buildings) {
    if (x + building.width > MAP - 3) break
    buildings.push({ building, x, y: 3 })
    for (let ty = 2; ty < 3 + building.height + 2; ty++) {
      for (let tx = x - 1; tx < x + building.width + 1; tx++) earth.add(ty * MAP + tx)
    }
    x += building.width + 2
    deepest = Math.max(deepest, building.height)
  }
  const yard = 3 + deepest + 2
  const trees: Tree[] = []
  const variants = scene.tree?.meta.anims.find((a) => a.name === "base")?.frames ?? 1
  for (let ty = 0; ty < MAP; ty++) {
    for (let tx = 0; tx < MAP; tx++) {
      const edge = Math.min(tx, ty, MAP - 1 - tx, MAP - 1 - ty)
      const chance = edge === 0 ? 0.7 : edge === 1 ? 0.35 : 0
      if (rnd() < chance && !earth.has(ty * MAP + tx)) trees.push({ x: tx + 0.5, y: ty + 0.5, frame: Math.floor(rnd() * variants) })
    }
  }
  return {
    buildings,
    trees,
    earth,
    meadow: { x0: 3, y0: yard + 4.5, x1: MAP - 3, y1: MAP - 3 },
    lineup: { x: 5, y: yard + 2.8 },
  }
}

const row = (sheet: GameSheet, name: string) => sheet.meta.anims.find((a) => a.name === name)

/** The ground as one picture at zoom 1; null until the ground's own sheets have loaded. */
export function paintGround(scene: IsoScene, layout: Layout): HTMLCanvasElement | null {
  if (!scene.grass) return null
  const grass = tinted(scene.grass.url, 0)
  const earth = scene.earth ? tinted(scene.earth.url, 0) : undefined
  if (!grass || (scene.earth && !earth)) return null
  const canvas = document.createElement("canvas")
  canvas.width = MAP * HALF_W * 2
  canvas.height = MAP * HALF_H * 2
  const ctx = canvas.getContext("2d")!
  for (let y = 0; y < MAP; y++) {
    for (let x = 0; x < MAP; x++) {
      const trodden = earth && scene.earth && layout.earth.has(y * MAP + x)
      const sheet = trodden ? scene.earth! : scene.grass
      const base = row(sheet, "base")
      if (!base) continue
      const { cellW, cellH, anchorX, anchorY } = sheet.meta
      const variant = ((x * 73856093) ^ (y * 19349663)) >>> 0
      const [u, v] = project(x, y)
      ctx.drawImage(trodden ? earth! : grass, (variant % base.frames) * cellW, base.row * cellH, cellW, cellH, u - anchorX, v - anchorY, cellW, cellH)
    }
  }
  return canvas
}
