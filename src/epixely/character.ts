import type { GallerySnapshot } from "../gallery/snapshot.ts"
import { buildCatalog, type CatalogRow, type GameUnitFacts } from "./catalog.ts"
import type { EpixelyConfig } from "./config.ts"
import type { Dir } from "./facing.ts"
import { sceneCharacters, sheetCollector, type GameSheet, type SceneCharacter } from "./scene.ts"

/**
 * One character of the project as a page of its own: the card's table of
 * loops by direction, the character itself for the live view, the game's
 * ground under it, and the files of its folder in the project — so one
 * figure can be judged without the rest of the stand around it.
 */
export interface CharacterFile {
  name: string
  sha: string | null
  bytes: number | null
}

export interface CharacterData {
  name: string
  title: string | null
  mark: { hue: [number, number]; minSaturation: number }
  grass: GameSheet | null
  character: SceneCharacter | null
  dirs: Dir[]
  rows: CatalogRow[]
  lacking: string[]
  width: number | null
  height: number | null
  files: CharacterFile[]
}

export function buildCharacter(
  config: EpixelyConfig,
  snapshot: GallerySnapshot,
  name: string,
  game: ReadonlyMap<string, GameUnitFacts>,
): { data: CharacterData; files: Map<string, string> } | null {
  const card = buildCatalog(snapshot, config.units, game).cards.find((c) => c.name === name && c.group === "characters")
  if (!card) return null
  const { required, files } = sheetCollector(config)
  const character = sceneCharacters(snapshot, config, new Set()).find((c) => c.name === name) ?? null
  // Every file of its folder: the base's rotations and every loop's frames.
  const art: CharacterFile[] = []
  for (const item of snapshot.items) {
    if (item.key !== card.key && item.character?.parentKey !== card.key) continue
    for (const out of item.outputs) {
      if (!out.url) continue
      art.push({
        name: (out.path ?? out.url).split(/[\\/]/).pop() ?? item.assetId,
        sha: out.sha256?.slice(0, 12) ?? null,
        bytes: out.bytes ?? null,
      })
    }
  }
  return {
    data: {
      name, title: card.title, mark: config.mark, grass: required("iso/terrain/grass"), character,
      dirs: card.dirs, rows: card.rows, lacking: card.lacking, width: card.width, height: card.height,
      files: art,
    },
    files,
  }
}
