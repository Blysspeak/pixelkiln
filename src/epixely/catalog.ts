import type { GalleryItem, GallerySnapshot } from "../gallery/snapshot.ts"
import { standingOf, versionOfOutputs, type Decision } from "./decisions.ts"
import { DIRS, drawnOrMirrored, isDir, type Dir } from "./facing.ts"
import { loopNameOf } from "./scene.ts"
import { ignoredGroup, readSheetAccount, sheetFrames, type SheetAccount } from "./sheetRules.ts"

/**
 * The project as a catalog of things rather than of pictures: one card for
 * a character with its rotations and a table of loops by direction, one
 * tile for a building or an icon, in the groups an owner thinks in. Built
 * from the gallery snapshot; the page links each card back to the gallery
 * record, where the provenance and the actions are.
 */
export const GROUPS = ["characters", "buildings", "icons", "other"] as const
export type Group = (typeof GROUPS)[number]

/** One direction of a row: what is drawn for it, or what stands in. */
export interface CatalogCell {
  /** The pictures that go into the game's sheet, in order; one for a rotation. Empty: declared and not made yet, see `state`. */
  frames: string[]
  /** `file`: a mirror asset, flipped into a file of its own. `drawn`: nothing is declared for this direction and the page flips its opposite. */
  mirror: "file" | "drawn" | null
  /** The plan state of the asset behind the cell. */
  state: string
  /** The gallery record of the asset behind the cell. */
  key: string
  /** How many pictures the folder holds, when the sheet takes not all of them. */
  total: number
}

export interface CatalogRow {
  /** `walk`, `idle`; the rotations are the row named `rotations`. */
  name: string
  fps: number
  cells: Partial<Record<Dir, CatalogCell>>
}

export interface CatalogCard {
  key: string
  name: string
  /** The name the game gives the unit, when it has one. */
  title: string | null
  group: Group
  style: string
  state: string
  reason: string | null
  width: number | null
  height: number | null
  /** A character: the directions its table has, in turning order. */
  dirs: Dir[]
  rows: CatalogRow[]
  /** The game's animations of this unit that no loop of the character covers. */
  lacking: string[]
  /** Anything but a character: its one picture. */
  image: string | null
  /** The owner's standing word on this very version of the art: accepted, sent back, or still waiting. */
  decision: "accepted" | "redo" | null
}

export interface Catalog {
  project: string
  cards: CatalogCard[]
}

/** What the game knows of a unit: its name and the animations its present sheet has. */
export interface GameUnitFacts {
  name: string
  animations: string[]
}

const FOUR: Dir[] = ["south", "east", "north", "west"]

function groupOf(item: GalleryItem, outDir: string): Group {
  if (item.character) return "characters"
  const top = outDir.split(/[\\/]/)[0] ?? ""
  if (top.startsWith("building")) return "buildings"
  if (top.startsWith("icon")) return "icons"
  return "other"
}

/** Fills the directions nothing is declared for with the flip of their opposite, marked as drawn by the page. */
function withFlips(cells: Partial<Record<Dir, CatalogCell>>, dirs: Dir[]): void {
  const have = (Object.keys(cells) as Dir[]).filter((d) => cells[d]!.frames.length > 0)
  for (const d of dirs) {
    if (cells[d]) continue
    const from = drawnOrMirrored(d, have)
    if (from?.flip) cells[d] = { ...cells[from.dir]!, mirror: "drawn" }
  }
}

export function buildCatalog(
  snapshot: GallerySnapshot,
  units: Record<string, string>,
  game: ReadonlyMap<string, GameUnitFacts>,
  decisions: readonly Decision[] = [],
  sheet: SheetAccount = readSheetAccount(undefined),
): Catalog {
  const outDirs = new Map(snapshot.styles.map((s) => [s.id, s.outDir]))
  const stillPathOf = new Map<string, string>()
  const cards = new Map<string, CatalogCard>()
  for (const item of snapshot.items) {
    if (item.project) continue
    const c = item.character
    if (c && c.kind !== "base") continue
    const facts = game.get(units[item.assetId] ?? item.assetId)
    const card: CatalogCard = {
      key: item.key,
      name: item.assetId,
      title: facts?.name ?? null,
      group: groupOf(item, outDirs.get(item.styleId) ?? ""),
      style: item.styleId,
      state: item.state,
      reason: item.reason ?? null,
      width: item.width ?? null,
      height: item.height ?? null,
      dirs: [],
      rows: [],
      lacking: [],
      image: c ? null : (item.outputs.find((o) => o.url)?.url ?? null),
      decision: null,
    }
    if (c) {
      const cells: Partial<Record<Dir, CatalogCell>> = {}
      for (const out of item.outputs) {
        if (out.url && out.role && isDir(out.role)) {
          cells[out.role] = { frames: [out.url], mirror: null, state: item.state, key: item.key, total: 1 }
          stillPathOf.set(`${item.key}|${out.role}`, out.absolutePath)
        }
      }
      const drawn = Object.keys(cells) as Dir[]
      card.dirs = c.directions >= 8 || drawn.some((d) => d.includes("-")) ? [...DIRS] : FOUR
      withFlips(cells, card.dirs)
      card.rows.push({ name: "rotations", fps: 0, cells })
    }
    cards.set(item.key, card)
  }
  for (const item of snapshot.items) {
    const c = item.character
    if (c?.kind !== "animation" || !c.parentKey || !c.direction || !isDir(c.direction)) continue
    if (ignoredGroup(item.objectId, sheet)) continue
    const card = cards.get(c.parentKey)
    if (!card) continue
    const name = loopNameOf(item.assetId, c.direction)
    const framesOf = item.outputs.filter((o) => o.url && o.mediaType === "image/png")
    const frames = framesOf.map((o) => o.url!)
    const game = sheetFrames(name, item.assetId, frames, framesOf.map((o) => o.absolutePath), stillPathOf.get(`${c.parentKey}|${c.direction}`) ?? null, sheet)
    let row = card.rows.find((r) => r.name === name)
    if (!row) card.rows.push((row = { name, fps: item.fps ?? sheet.fps[name] ?? 8, cells: {} }))
    row.cells[c.direction] = {
      frames: game,
      mirror: item.mirrorOfKey ? "file" : null,
      state: item.state,
      key: item.key,
      total: frames.length,
    }
  }
  // The word that stands: a version is everything the asset wrote, its base
  // and its loops together, the way the thing's own page names it.
  const outsOf = new Map<string, { path?: string | null; sha256?: string | null }[]>()
  for (const item of snapshot.items) {
    const card = cards.get(item.character?.parentKey ?? item.key)
    if (!card) continue
    const list = outsOf.get(card.key) ?? []
    list.push(...item.outputs.filter((o) => o.url))
    outsOf.set(card.key, list)
  }
  for (const card of cards.values()) {
    if (card.group !== "characters") continue
    for (const row of card.rows.slice(1)) withFlips(row.cells, card.dirs)
    const facts = game.get(units[card.name] ?? card.name)
    const covered = new Set(card.rows.map((r) => r.name))
    // Standing is the rotations themselves; every other animation of the unit wants a loop.
    card.lacking = (facts?.animations ?? []).filter((a) => a !== "idle" && !covered.has(a))
  }
  for (const card of cards.values()) {
    card.decision = standingOf(decisions, card.name, versionOfOutputs(outsOf.get(card.key) ?? []))?.verdict ?? null
  }
  const order = (c: CatalogCard) => GROUPS.indexOf(c.group)
  return {
    project: snapshot.project?.name ?? "pixelkiln",
    cards: [...cards.values()].sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name)),
  }
}
