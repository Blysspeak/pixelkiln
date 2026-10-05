import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import type { EpixelyConfig } from "./config.ts"
import { readDecisions, standingOf, versionOf } from "./decisions.ts"
import { GAME_ROUTE, sceneCharacters, sheetCollector, type GameSheet, type SceneCharacter } from "./scene.ts"
import { decodePng } from "../png.ts"

/**
 * The nature the map is seeded with: every folder of `art/nodes/<kind>/`
 * one kind of unmoving things, each picture of one breed and one palette.
 * The page scatters a kind over the game's own grass so the owner can look
 * at it and say his word on the version, the way he does on a character.
 */
export interface NatureImage {
  file: string
  url: string
  width: number
  height: number
  /** The colours it draws with, as hex; a kind of one breed shares them. */
  colors: string[]
  /** The colours only this picture holds, when the kind's pictures differ. */
  own: string[]
  sha: string
}

export interface NatureKind {
  name: string
  images: NatureImage[]
  version: string
  decision: { verdict: "accepted" | "redo"; note: string; at: string } | null
}

/** A figure of the project standing on the meadow for scale. */
export interface ScaleFigure {
  name: string
  still: string
  width: number
  palette: SceneCharacter["palette"]
}

export interface NatureData {
  mark: { hue: [number, number]; minSaturation: number }
  grass: GameSheet | null
  kinds: NatureKind[]
  scale: ScaleFigure[]
}

export async function buildNature(config: EpixelyConfig, snapshot: Parameters<typeof sceneCharacters>[0]): Promise<{ data: NatureData; files: Map<string, string> } | null> {
  const { required, files } = sheetCollector(config)
  const nodes = path.join(config.art, "nodes")
  const kinds: NatureKind[] = []
  if (existsSync(nodes)) {
    for (const name of readdirSync(nodes, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
      const dir = path.join(nodes, name)
      const images: NatureImage[] = []
      for (const file of readdirSync(dir).filter((f) => f.endsWith(".png")).sort()) {
        const bytes = readFileSync(path.join(dir, file))
        let width = 0
        let height = 0
        const colors = new Set<string>()
        try {
          const png = decodePng(bytes)
          width = png.width
          height = png.height
          for (let i = 0; i < png.pixels.length; i += 4) {
            if (png.pixels[i + 3]! === 0) continue
            colors.add(`#${[png.pixels[i], png.pixels[i + 1], png.pixels[i + 2]].map((v) => v!.toString(16).padStart(2, "0")).join("")}`)
          }
        } catch {
          // Not a picture the page can read; it still counts for the version.
        }
        const id = `node-${name}-${file}`
        files.set(id, path.join(dir, file))
        images.push({ file, url: `${GAME_ROUTE}${id}`, width, height, colors: [...colors].sort(), own: [], sha: createHash("sha256").update(bytes).digest("hex") })
      }
      if (images.length === 0) continue
      for (const image of images) {
        const others = new Set(images.filter((o) => o !== image).flatMap((o) => o.colors))
        image.own = image.colors.filter((c) => !others.has(c))
      }
      const version = versionOf(images.map((i) => ({ name: `${name}/${i.file}`, sha: i.sha })))
      const stands = standingOf(await readDecisions(config.art), name, version)
      kinds.push({ name, images, version, decision: stands ? { verdict: stands.verdict, note: stands.note, at: stands.at } : null })
    }
  }
  const scale: ScaleFigure[] = []
  for (const who of ["worker", "clubman"]) {
    const c = sceneCharacters(snapshot, config, new Set()).find((ch) => ch.name === who)
    const still = c?.stills["south-east"] ?? c?.stills.south ?? Object.values(c?.stills ?? {})[0]
    if (c && still) scale.push({ name: who, still, width: c.width, palette: c.palette })
  }
  return { data: { mark: config.mark, grass: required("iso/terrain/grass"), kinds, scale }, files }
}
