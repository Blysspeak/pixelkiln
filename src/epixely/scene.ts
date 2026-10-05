import { existsSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import type { GallerySnapshot } from "../gallery/snapshot.ts"
import type { EpixelyConfig } from "./config.ts"
import { isDir, type Dir } from "./facing.ts"
import { parsePalette, type Palette } from "./palette.ts"
import { ignoredGroup, readSheetAccount, sheetFrames } from "./sheetRules.ts"
import { parseIni, parseSheetIni, splitAnimName, type SheetMeta } from "./ini.ts"

/**
 * What the isometric scene is drawn from: the game's own ground, trees,
 * buildings and units, and the project's characters. Built on the server
 * from the game's data and the gallery snapshot; the page gets it as JSON
 * and loads the pictures by the URLs it names.
 */
export interface GameSheet {
  url: string
  meta: SheetMeta
}

export interface GameUnit {
  id: string
  name: string
  /** Tiles a second. */
  speed: number
  sheet: GameSheet
}

export interface GameBuilding {
  id: string
  name: string
  /** The footprint, in tiles. */
  width: number
  height: number
  sheet: GameSheet
}

export interface SceneLoop {
  fps: number
  frames: Partial<Record<Dir, string[]>>
}

export interface SceneCharacter {
  /** The gallery key of the base: `<style>/<asset>`. */
  key: string
  name: string
  /** The palette of its reference (palette.json); null when the character has none. */
  palette: Palette | null
  /** The unit of the game it stands for, when the game has one. */
  unit: string | null
  width: number
  height: number
  stills: Partial<Record<Dir, string>>
  /** By the loop's own name: `walk`, `idle`. */
  loops: Record<string, SceneLoop>
}

export interface IsoScene {
  /** The hue window of the settings, for characters without a palette. */
  mark: { hue: [number, number]; minSaturation: number }
  grass: GameSheet | null
  earth: GameSheet | null
  tree: GameSheet | null
  buildings: GameBuilding[]
  units: GameUnit[]
  characters: SceneCharacter[]
  /** Why something of the game could not be read; shown on the page. */
  problems: string[]
}

export interface IsoSceneBuild {
  scene: IsoScene
  /** Exactly the files of the game the page may load, by the name in their URL. */
  files: Map<string, string>
}

export const GAME_ROUTE = "/iso/game/"

/** The last name of a loop's asset id without its direction: `worker.walk.east` is `walk`. */
export function loopNameOf(assetId: string, direction: string | null): string {
  const stem = direction && assetId.endsWith("." + direction) ? assetId.slice(0, -(direction.length + 1)) : assetId
  return stem.slice(stem.lastIndexOf(".") + 1)
}

/** A collector of the game's sheets: the scene and the stand share one, so a sheet is read and named once. */
export function sheetCollector(config: EpixelyConfig) {
  const files = new Map<string, string>()
  const problems: string[] = []
  const sprites = path.join(config.data, "sprites")

  /** A sheet of the game by its path below `sprites/`, without the extension. */
  const sheet = (rel: string): GameSheet | null => {
    const png = path.join(sprites, rel + ".png")
    const ini = path.join(sprites, rel + ".ini")
    if (!existsSync(png) || !existsSync(ini)) return null
    try {
      const meta = parseSheetIni(readFileSync(ini, "utf8"))
      const name = rel.replace(/[^A-Za-z0-9_-]/g, "-") + ".png"
      files.set(name, png)
      return { url: GAME_ROUTE + name, meta }
    } catch (err) {
      problems.push(`${rel}.ini: ${err instanceof Error ? err.message : String(err)}`)
      return null
    }
  }
  const required = (rel: string): GameSheet | null => {
    const found = sheet(rel)
    if (!found && !problems.some((p) => p.startsWith(rel))) problems.push(`${rel}: no sheet in the game's data`)
    return found
  }
  /** The game's name and footprint of a building id, with the era and turn numbers taken off. */
  const facts = (id: string): { name: string; width: number; height: number } | null => {
    const base = id.replace(/_era\d+$/, "").replace(/_\d+$/, "")  // The era and the turn are not the name.
    const file = path.join(config.data, "buildings", base + ".ini")
    if (!existsSync(file)) return null
    const section = parseIni(readFileSync(file, "utf8"))["building"] ?? {}
    return {
      name: section.name ?? id,
      width: Number.parseInt(section.width ?? "", 10) || 1,
      height: Number.parseInt(section.height ?? "", 10) || 1,
    }
  }
  return { sheet, required, facts, files, problems }
}

export function buildIsoScene(config: EpixelyConfig, snapshot: GallerySnapshot): IsoSceneBuild {
  const { sheet, required, facts, files, problems } = sheetCollector(config)
  const ids = (dir: string): string[] => {
    const at = path.join(config.data, dir)
    return existsSync(at) ? readdirSync(at).filter((f) => f.endsWith(".ini")).map((f) => f.slice(0, -4)).sort() : []
  }
  const section = (dir: string, id: string, name: string): Record<string, string> =>
    parseIni(readFileSync(path.join(config.data, dir, id + ".ini"), "utf8"))[name] ?? {}

  const units: GameUnit[] = []
  for (const id of ids("units")) {
    const art = sheet(`iso/units/${id}`) ?? sheet(`units/${id}`)
    // A sheet of the new kind is what this project exports; the scene compares against the old ones.
    if (!art || art.meta.anims.some((a) => splitAnimName(a.name).dir)) continue
    const unit = section("units", id, "unit")
    units.push({ id, name: unit.name ?? id, speed: Number.parseFloat(unit.speed ?? "") || 2.25, sheet: art })
  }
  // The woman worker is a look of the worker with a sheet of her own and no unit file.
  const worker = units.find((u) => u.id === "worker")
  const woman = sheet("units/worker_woman")
  if (worker && woman) units.push({ id: "worker_woman", name: "Рабочая", speed: worker.speed, sheet: woman })

  const buildings: GameBuilding[] = []
  for (const id of config.buildings) {
    const base = id.replace(/_era\d+$/, "")
    if (!existsSync(path.join(config.data, "buildings", base + ".ini"))) {
      problems.push(`buildings/${base}.ini: no such building in the game's data`)
      continue
    }
    const art = required(`iso/buildings/${id}`)
    if (!art) continue
    const building = facts(id)
    if (!building) continue
    buildings.push({ id, name: building.name, width: building.width, height: building.height, sheet: art })
  }

  return {
    scene: {
      mark: config.mark,
      grass: required("iso/terrain/grass"),
      earth: sheet("iso/terrain/earth"),
      tree: sheet("nodes/tree"),
      buildings,
      units,
      characters: sceneCharacters(snapshot, config, new Set(units.map((u) => u.id))),
      problems,
    },
    files,
  }
}

/** palette.json of `art/units/<assetId>`, parsed; null when the file is missing or names no key color. */
function paletteOf(artDir: string | undefined, assetId: string): Palette | null {
  if (!artDir) return null
  const file = path.join(artDir, "units", assetId, "palette.json")
  if (!existsSync(file)) return null
  try {
    return parsePalette(JSON.parse(readFileSync(file, "utf8")))
  } catch {
    return null // A broken palette falls back to the hue rule, not to a broken page.
  }
}

/** The project's character bases with their standing pictures and loops, from the gallery snapshot. */
export function sceneCharacters(snapshot: GallerySnapshot, config: Pick<EpixelyConfig, "units" | "art">, gameUnits: ReadonlySet<string>): SceneCharacter[] {
  const artDir = config.art
  const account = readSheetAccount(artDir)
  const characters = new Map<string, SceneCharacter>()
  const stillPathOf = new Map<string, string>()
  for (const item of snapshot.items) {
    if (item.character?.kind !== "base" || item.project) continue
    const stills: Partial<Record<Dir, string>> = {}
    for (const out of item.outputs) {
      if (out.url && out.role && isDir(out.role)) {
        stills[out.role] = out.url
        stillPathOf.set(`${item.key}|${out.role}`, out.absolutePath)
      }
    }
    if (Object.keys(stills).length === 0) continue
    const unit = config.units[item.assetId] ?? item.assetId
    characters.set(item.key, {
      key: item.key,
      name: item.assetId,
      palette: paletteOf(artDir, item.assetId),
      unit: gameUnits.has(unit) ? unit : null,
      width: item.width ?? 0,
      height: item.height ?? 0,
      stills,
      loops: {},
    })
  }
  for (const item of snapshot.items) {
    const c = item.character
    if (c?.kind !== "animation" || !c.parentKey || !c.direction || !isDir(c.direction)) continue
    if (ignoredGroup(item.objectId, account)) continue
    const parent = characters.get(c.parentKey)
    const framesOf = item.outputs.filter((o) => o.url && o.mediaType === "image/png")
    const frames = framesOf.map((o) => o.url!)
    if (!parent || frames.length === 0) continue
    const pose = loopNameOf(item.assetId, c.direction)
    const game = sheetFrames(pose, item.assetId, frames, framesOf.map((o) => o.absolutePath), stillPathOf.get(`${c.parentKey}|${c.direction}`) ?? null, account)
    if (game.length === 0) continue
    const loop = (parent.loops[pose] ??= { fps: item.fps ?? account.fps[pose] ?? 8, frames: {} })
    loop.frames[c.direction] = game
  }
  return [...characters.values()]
}
