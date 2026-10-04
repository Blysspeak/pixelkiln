import { dirOfSuffix, type Dir } from "./facing.ts"

/**
 * The .ini files of the game: sections of `key = value`, `#` comments. And a
 * sprite sheet's sidecar read from one: the cell, the anchor, and the rows
 * of animations, by the rules of the game's own loader (client/gfx/sheet.cpp).
 */
export type Ini = Record<string, Record<string, string>>

export function parseIni(text: string): Ini {
  const doc: Ini = {}
  let section = ""
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, "").trim()
    if (line === "" || line.startsWith("#") || line.startsWith(";")) continue
    const head = /^\[(.+)\]$/.exec(line)
    if (head) {
      section = head[1]!.trim()
      doc[section] ??= {}
      continue
    }
    const eq = line.indexOf("=")
    if (eq < 0) continue
    ;(doc[section] ??= {})[line.slice(0, eq).trim()] = line.slice(eq + 1).trim()
  }
  return doc
}

export interface SheetAnim {
  /** As written: `walk`, `walk_e`. */
  name: string
  row: number
  frames: number
  /** 0: a still set of variants. */
  fps: number
}

export interface SheetMeta {
  cellW: number
  cellH: number
  anchorX: number
  anchorY: number
  columns: number
  /** How big an art pixel is drawn against the usual one. */
  scale: number
  anims: SheetAnim[]
}

/** Throws, with the reason, where the game would draw a placeholder. */
export function parseSheetIni(text: string): SheetMeta {
  const doc = parseIni(text)
  const sheet = doc.sheet
  const rows = doc.animations
  if (!sheet || !rows) throw new Error("needs [sheet] and [animations]")
  const int = (key: string) => Number.parseInt(sheet[key] ?? "0", 10) || 0
  const meta: SheetMeta = {
    cellW: int("cell_w"),
    cellH: int("cell_h"),
    anchorX: int("anchor_x"),
    anchorY: int("anchor_y"),
    columns: int("columns"),
    scale: sheet.scale === undefined ? 1 : Number.parseFloat(sheet.scale),
    anims: [],
  }
  if (!(meta.scale > 0 && meta.scale <= 4)) throw new Error("bad scale")
  if (meta.cellW <= 0 || meta.cellH <= 0 || meta.columns <= 0) throw new Error("bad cell size or columns")
  for (const [name, value] of Object.entries(rows)) {
    const [row, frames, fps] = value.split(/\s+/).map(Number)
    if (
      row === undefined || frames === undefined || fps === undefined ||
      !Number.isInteger(row) || !Number.isInteger(frames) || !Number.isFinite(fps) ||
      row < 0 || frames <= 0 || frames > meta.columns
    ) {
      throw new Error(`animation '${name}' wants: row frames fps`)
    }
    meta.anims.push({ name, row, frames, fps })
  }
  return meta
}

/** `walk_e` is walk to the east; `walk` has no direction, nor has `base`. */
export function splitAnimName(name: string): { anim: string; dir: Dir | null } {
  const cut = name.lastIndexOf("_")
  const dir = cut > 0 ? dirOfSuffix(name.slice(cut + 1)) : null
  return dir ? { anim: name.slice(0, cut), dir } : { anim: name, dir: null }
}

/** Writes a sheet's sidecar the way the game reads it. */
export function formatSheetIni(meta: SheetMeta): string {
  const head = [
    "[sheet]",
    `cell_w = ${meta.cellW}`,
    `cell_h = ${meta.cellH}`,
    `anchor_x = ${meta.anchorX}`,
    `anchor_y = ${meta.anchorY}`,
    `columns = ${meta.columns}`,
    ...(meta.scale === 1 ? [] : [`scale = ${meta.scale}`]),
    "",
    "# name = row frames fps",
    "[animations]",
  ]
  return [...head, ...meta.anims.map((a) => `${a.name} = ${a.row} ${a.frames} ${a.fps}`), ""].join("\n")
}
