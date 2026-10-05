import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

/**
 * Where the game lives, read from `epixely.json` beside the manifest. The
 * manifest's own schema refuses unknown fields, and these settings are the
 * fork's, so they keep a file of their own:
 *
 *   { "game": "../empire-epixely", "buildings": ["settlement", "storehouse"],
 *     "units": { "worker_iso8": "worker" } }
 *
 * `game` is the root of the game's repository (its `data/` is read, never
 * written, by the scene). `buildings` are the buildings set on the ground of
 * the isometric scene. `units` names the unit of the game a character stands
 * for where its asset id is not that unit's id.
 */
export interface EpixelyConfig {
  /** Absolute path of `<game>/data`. */
  data: string
  /** Absolute path of the art project (`art/`, where the manifest is). */
  art: string
  buildings: string[]
  units: Record<string, string>
  /** The hue band a mark is cut by when a character has no palette.json. */
  mark: { hue: [number, number]; minSaturation: number }
}

export const EPIXELY_CONFIG = "epixely.json"

/** The settings beside `manifestPath`, or null when the project has none. */
export function loadEpixelyConfig(manifestPath: string): EpixelyConfig | null {
  const dir = path.dirname(path.resolve(manifestPath))
  const file = path.join(dir, EPIXELY_CONFIG)
  if (!existsSync(file)) return null
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, "utf8"))
  } catch (err) {
    throw new Error(`${file} is not valid JSON: ${err instanceof Error ? err.message : String(err)}`)
  }
  const o = (raw ?? {}) as { game?: unknown; buildings?: unknown; units?: unknown; mark?: unknown }
  if (typeof o.game !== "string" || o.game === "") throw new Error(`${file} needs "game": the path of the game's repository`)
  const data = path.resolve(dir, o.game, "data")
  if (!existsSync(path.join(data, "sprites"))) throw new Error(`${file}: no data/sprites under ${path.resolve(dir, o.game)}`)
  const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === "string")
  if (o.buildings !== undefined && !strings(o.buildings)) throw new Error(`${file}: "buildings" is a list of building ids`)
  const units = (o.units ?? {}) as Record<string, unknown>
  if (typeof units !== "object" || Array.isArray(units) || Object.values(units).some((v) => typeof v !== "string")) {
    throw new Error(`${file}: "units" maps an asset id to a unit id of the game`)
  }
  const m = (o.mark ?? {}) as { hue?: unknown; minSaturation?: unknown }
  const hue: [number, number] = Array.isArray(m.hue) && m.hue.length === 2 && m.hue.every((v) => typeof v === "number" && v >= 0 && v <= 360)
    ? [m.hue[0] as number, m.hue[1] as number]
    : [295, 346]
  const minSaturation = typeof m.minSaturation === "number" && m.minSaturation > 0 && m.minSaturation <= 1 ? m.minSaturation : 0.55
  return {
    data,
    art: dir,
    buildings: o.buildings ?? ["settlement", "storehouse"],
    units: units as Record<string, string>,
    mark: { hue, minSaturation },
  }
}
