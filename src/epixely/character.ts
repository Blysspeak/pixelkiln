import type { GallerySnapshot } from "../gallery/snapshot.ts"
import { buildCatalog, type CatalogRow, type GameUnitFacts } from "./catalog.ts"
import type { EpixelyConfig } from "./config.ts"
import { readDecisions, standingOf, versionOfOutputs } from "./decisions.ts"
import type { Dir } from "./facing.ts"
import { sceneCharacters, sheetCollector, type GameSheet, type SceneCharacter } from "./scene.ts"
import { GAME_DIRS, readSheetAccount, UNUSED_DIRS } from "./sheetRules.ts"

/**
 * One thing of the project as a page of its own: a character's table of
 * loops by direction and the character itself for the live view, or
 * anything else's one picture, on the game's ground, with the files of its
 * folder and the owner's standing word on this very version — so a figure
 * can be judged, accepted and sent back without the rest of the stand
 * around it.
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
  /** The four ways the game turns a unit: two drawn diagonals and their mirrors. */
  dirs: Dir[]
  /** The straight facings of the old poses in this folder: drawn, but the game does not use them. */
  unusedDirs: Dir[]
  rows: CatalogRow[]
  lacking: string[]
  width: number | null
  height: number | null
  files: CharacterFile[]
  /** Anything but a character: its one picture. */
  image: string | null
  /** The digest of the files as they stand now. */
  version: string
  /** The owner's word that still stands for exactly this version. */
  decision: { verdict: "accepted" | "redo"; note: string; at: string } | null
}

export async function buildCharacter(
  config: EpixelyConfig,
  snapshot: GallerySnapshot,
  name: string,
  game: ReadonlyMap<string, GameUnitFacts>,
): Promise<{ data: CharacterData; files: Map<string, string> } | null> {
  const card = buildCatalog(snapshot, config.units, game, [], readSheetAccount(config.art)).cards.find((c) => c.name === name)
  if (!card) return null
  const { required, files } = sheetCollector(config)
  const character = sceneCharacters(snapshot, config, new Set()).find((c) => c.name === name) ?? null
  const drawn = (character ? Object.keys(character.stills) : []) as Dir[]
  const unusedDirs = UNUSED_DIRS.filter((d) => drawn.includes(d))
  // Every file of its folder: the base's rotations and every loop's frames.
  const art: CharacterFile[] = []
  const outs: { path?: string | null; sha256?: string | null }[] = []
  for (const item of snapshot.items) {
    if (item.key !== card.key && item.character?.parentKey !== card.key) continue
    for (const out of item.outputs) {
      if (!out.url) continue
      outs.push(out)
      art.push({
        name: (out.path ?? out.url).split(/[\\/]/).pop() ?? item.assetId,
        sha: out.sha256?.slice(0, 12) ?? null,
        bytes: out.bytes ?? null,
      })
    }
  }
  const stands = standingOf(await readDecisions(config.art), name, versionOfOutputs(outs))
  return {
    data: {
      name, title: card.title, mark: config.mark, grass: required("iso/terrain/grass"), character,
      dirs: GAME_DIRS, unusedDirs, rows: card.rows, lacking: card.lacking, width: card.width, height: card.height,
      files: art, image: card.image, version: versionOfOutputs(outs),
      decision: stands ? { verdict: stands.verdict, note: stands.note, at: stands.at } : null,
    },
    files,
  }
}
