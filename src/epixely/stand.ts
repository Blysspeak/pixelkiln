import { existsSync, readdirSync } from "node:fs"
import path from "node:path"
import type { GallerySnapshot } from "../gallery/snapshot.ts"
import type { EpixelyConfig } from "./config.ts"
import { sceneCharacters, sheetCollector, type GameBuilding, type GameSheet, type SceneCharacter } from "./scene.ts"

/**
 * The stand: every building the game can draw and every unit of the project
 * on the game's own ground, each in its own place, so a change shows at a
 * glance against everything else. Built beside the scene, from the same
 * game's data and gallery snapshot.
 */
export interface StandData {
  /** The hue window of the settings, for characters without a palette. */
  mark: { hue: [number, number]; minSaturation: number }
  grass: GameSheet | null
  buildings: GameBuilding[]
  characters: SceneCharacter[]
  problems: string[]
}

export function buildStand(config: EpixelyConfig, snapshot: GallerySnapshot): { stand: StandData; files: Map<string, string> } {
  const { sheet, required, facts, files, problems } = sheetCollector(config)
  const dir = path.join(config.data, "sprites", "iso", "buildings")
  const all = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".ini")).map((f) => f.slice(0, -4)).sort() : []
  // A series with a number tail (shipyard_00 … _15) is one building the client turns; one
  // look stands for it. The eras are different buildings and all stay.
  const ids = all.filter((id) => !/_\d+$/.test(id) || id.endsWith("_00"))
  const buildings: GameBuilding[] = []
  for (const id of ids) {
    const art = sheet(`iso/buildings/${id}`)
    if (!art) continue
    const known = facts(id)
    if (!known) {
      problems.push(`buildings/${id.replace(/_(era\d+|\d+)$/, "")}.ini: no such building in the game's data`)
      continue
    }
    const one = id.replace(/_\d+$/, "")
    buildings.push({ id: one, name: `${known.name} (${one})`, width: known.width, height: known.height, sheet: art })
  }
  const grass = required("iso/terrain/grass")
  return { stand: { mark: config.mark, grass, buildings, characters: sceneCharacters(snapshot, config, new Set()), problems }, files }
}
