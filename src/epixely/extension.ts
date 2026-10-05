import { randomBytes } from "node:crypto"
import { readFile } from "node:fs/promises"
import type { IncomingMessage, ServerResponse } from "node:http"
import { galleryContentSecurityPolicy } from "../gallery/page.ts"
import type { GalleryExtension } from "../gallery/server.ts"
import { buildCatalog, type GameUnitFacts } from "./catalog.ts"
import { buildCharacter } from "./character.ts"
import { loadEpixelyConfig } from "./config.ts"
import { readDecisions, writeDecision, type Decision } from "./decisions.ts"
import { buildNature } from "./nature.ts"
import { readSheetAccount } from "./sheetRules.ts"
import { renderCatalogPage, renderCharacterPage, renderIsoPage, renderNaturePage, renderStandPage } from "./page.ts"
import { buildIsoScene, GAME_ROUTE } from "./scene.ts"
import { buildStand } from "./stand.ts"

/**
 * The fork's pages as an extension of the gallery server: `/cast` is the
 * catalog (a card for a character, a tile for a building or an icon), `/iso`
 * the isometric scene, `/api/cast.json` and `/api/iso.json` their data, and
 * `/iso/game/<name>` a sheet of the game. Everything is rebuilt on each page
 * load, as the gallery's snapshot is, and only the files the last scene
 * names are ever read. Null when the project has no `epixely.json`, so the
 * gallery of any other project is unchanged.
 */
export function createEpixelyExtension(manifestPath: string): GalleryExtension | null {
  if (!loadEpixelyConfig(manifestPath)) return null
  let files: ReadonlyMap<string, string> = new Map()
  const json = (res: ServerResponse, value: unknown) => {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" })
    res.end(JSON.stringify(value))
  }
  const html = (res: ServerResponse, render: (nonce: string) => string) => {
    const nonce = randomBytes(16).toString("base64")
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": galleryContentSecurityPolicy(nonce),
    })
    res.end(render(nonce))
  }
  /** The posted word of the owner on a version, or why the body is not one. */
  const wordBody = async (req: IncomingMessage): Promise<{ verdict: "accepted" | "redo"; note: string } | { bad: string }> => {
    const body = await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = []
      req.on("data", (c) => chunks.push(c as Buffer))
      req.on("end", () => resolve(Buffer.concat(chunks)))
      req.on("error", reject)
    })
    let parsed: { verdict?: unknown; note?: unknown }
    try {
      parsed = JSON.parse(body.toString("utf8")) as { verdict?: unknown; note?: unknown }
    } catch {
      return { bad: "the body is not a decision" }
    }
    if (parsed.verdict !== "accepted" && parsed.verdict !== "redo") return { bad: "the verdict is either accepted or redo" }
    return { verdict: parsed.verdict, note: String(parsed.note ?? "").slice(0, 2000) }
  }
  const takeWord = (req: IncomingMessage, res: ServerResponse, art: string, asset: string, version: string) =>
    wordBody(req).then(async (word) => {
      if ("bad" in word) {
        res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" })
        res.end(word.bad)
        return
      }
      const decision: Decision = { asset, ...word, at: new Date().toISOString(), version }
      await writeDecision(art, decision)
      json(res, decision)
    })
  return {
    links: [{ href: "/cast", label: "Каталог" }, { href: "/iso", label: "Изометрия" }, { href: "/stand", label: "Стенд" }, { href: "/nature", label: "Природа" }],
    posts: [/^\/api\/cast\/[A-Za-z0-9_.-]+\/decision$/, /^\/api\/nature\/[A-Za-z0-9_.-]+\/decision$/],
    async handle(req, res, url, gallery) {
      // One thing's own page, `/cast/worker`, and the owner's word on its
      // version, `POST /api/cast/worker/decision`: the specific routes before the bare ones.
      const one = /^\/(?:api\/)?cast\/([A-Za-z0-9_.-]+?)(?:\.json)?$/.exec(url.pathname)?.[1]
      const decide = /^\/api\/cast\/([A-Za-z0-9_.-]+)\/decision$/.exec(url.pathname)?.[1]
      const who = one ?? decide
      if (who) {
        const config = loadEpixelyConfig(manifestPath)
        if (!config) return false
        const { snapshot } = await gallery.load()
        const build = buildIsoScene(config, snapshot)
        const game = new Map<string, GameUnitFacts>(
          build.scene.units.map((u) => [u.id, { name: u.name, animations: u.sheet.meta.anims.map((a) => a.name) }]),
        )
        const built = await buildCharacter(config, snapshot, who, game)
        if (!built) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" })
          res.end("no such thing of the project")
          return true
        }
        files = build.files // The scene's sheets stay servable: the page names them too.
        if (decide) {
          if (req.method !== "POST") {
            res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8", Allow: "POST" })
            res.end("the owner's word is posted, not read")
            return true
          }
          await takeWord(req, res, config.art, built.data.name, built.data.version)
          return true
        }
        if (url.pathname.startsWith("/api/")) json(res, built.data)
        else html(res, (nonce) => renderCharacterPage(built.data, nonce))
        return true
      }
      // The nature the map is seeded with, `/nature`, and the owner's word on a kind of it.
      const natureWord = /^\/api\/nature\/([A-Za-z0-9_.-]+)\/decision$/.exec(url.pathname)?.[1]
      const nature = /^\/(?:api\/)?nature(?:\.json)?$/.test(url.pathname)
      if (natureWord || nature) {
        const config = loadEpixelyConfig(manifestPath)
        if (!config) return false
        const { snapshot } = await gallery.load()
        const built = await buildNature(config, snapshot)
        if (!built) return false
        const kind = built.data.kinds.find((k) => k.name === natureWord)
        if (natureWord) {
          if (req.method !== "POST") {
            res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8", Allow: "POST" })
            res.end("the owner's word is posted, not read")
            return true
          }
          if (!kind) {
            res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" })
            res.end("no such kind of the nature")
            return true
          }
          await takeWord(req, res, config.art, kind.name, kind.version)
          return true
        }
        files = new Map([...files, ...built.files])
        if (url.pathname.startsWith("/api/")) json(res, built.data)
        else html(res, (nonce) => renderNaturePage(built.data, nonce))
        return true
      }
      const page = /^\/(?:api\/)?(iso|cast|stand)(?:\.json)?$/.exec(url.pathname)?.[1]
      if (page) {
        // Read again each time: the settings and the game's data may have changed since the server started.
        const config = loadEpixelyConfig(manifestPath)
        if (!config) return false
        const { snapshot } = await gallery.load()
        const build = buildIsoScene(config, snapshot)
        files = build.files
        const asJson = url.pathname.startsWith("/api/")
        if (page === "iso") {
          if (asJson) json(res, build.scene)
          else html(res, (nonce) => renderIsoPage(build.scene, snapshot.project?.name ?? "pixelkiln", nonce))
          return true
        }
        if (page === "stand") {
          const built = buildStand(config, snapshot)
          files = built.files
          if (asJson) json(res, built.stand)
          else html(res, (nonce) => renderStandPage(built.stand, snapshot.project?.name ?? "pixelkiln", nonce))
          return true
        }
        const game = new Map<string, GameUnitFacts>(
          build.scene.units.map((u) => [u.id, { name: u.name, animations: u.sheet.meta.anims.map((a) => a.name) }]),
        )
        const catalog = buildCatalog(snapshot, config.units, game, await readDecisions(config.art), readSheetAccount(config.art))
        if (asJson) json(res, catalog)
        else html(res, (nonce) => renderCatalogPage(catalog, nonce))
        return true
      }
      if (url.pathname.startsWith(GAME_ROUTE)) {
        const file = files.get(url.pathname.slice(GAME_ROUTE.length))
        let bytes: Buffer | undefined
        try {
          if (file) bytes = await readFile(file)
        } catch {
          // Falls through to the 404 below: the sheet was removed since the scene was built.
        }
        if (!bytes) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" })
          res.end("no such sheet of the game; reload the scene")
          return true
        }
        res.writeHead(200, { "Content-Type": "image/png", "Content-Length": bytes.length, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" })
        res.end(req.method === "HEAD" ? undefined : bytes)
        return true
      }
      return false
    },
  }
}
