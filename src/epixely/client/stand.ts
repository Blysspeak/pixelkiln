import { DIRS, type Dir } from "../facing.ts"
import { hex, PLAYERS } from "../recolor.ts"
import type { StandData as Data } from "../stand.ts"
import { characterCast, type Cast } from "./cast.ts"
import { blit, type View } from "./draw.ts"
import type { Frame } from "./cast.ts"
import { paintStandGround, placeStand, projectStand, standBounds } from "./standGround.ts"
import { feetOf, forgetPictures, registerPalette, tinted, whenLoaded } from "./pixels.ts"
import { setMarkWindow } from "../despots.ts"
import { urlsOf } from "./cast.ts"

/**
 * The stand page: every building of the game in rows on its own ground, and
 * every character of the project in a ring of its directions, playing the
 * loops it has in turn where it stands. The letters keep their size on the
 * screen at any zoom, so they never run into each other; a character with no
 * walk loop says so. The page watches its data and rebuilds itself when the
 * art changes, without a reload.
 */
declare const STAND: Data

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const canvas = $<HTMLCanvasElement>("scene")
const ctx = canvas.getContext("2d")!
const query = new URLSearchParams(location.search)
const numberOf = (name: string, fallback: number, allowed: number[]) => {
  const v = Number(query.get(name))
  return allowed.includes(v) ? v : fallback
}
const ZOOMS = [1, 2, 3, 4, 5, 6]
const SIZES = [0.5, 0.75, 1]
const view: View = {
  zoom: numberOf("zoom", 2, ZOOMS),
  size: numberOf("size", 0.75, SIZES),
  color: numberOf("color", 0, PLAYERS.map((_, i) => i)),
  camX: 0,
  camY: 0,
}

interface Thing {
  depth: number
  draw: () => void
}

let ground: HTMLCanvasElement | null = null
let stand: Data = STAND

/** One standing picture of a character, in a direction or its own first one. */
/** Whether the character carries a player's mark at all: after the cut, a mark stays
 * behind as the key tones (the first player's colour), so look for one such pixel. */
function hasMark(c: Data["characters"][number]): boolean {
  for (const url of Object.values(c.stills)) {
    const image = url ? tinted(url, 0) : undefined
    if (!image) continue
    const ctx = image.getContext("2d", { willReadFrequently: true })
    if (!ctx) continue
    const data = ctx.getImageData(0, 0, image.width, image.height).data
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue
      const isKey =
        (data[i] === 0xb6 && data[i + 1] === 0x20 && data[i + 2] === 0x2b) ||
        (data[i] === 0xff && data[i + 1] === 0x70 && data[i + 2] === 0x5c) ||
        (data[i] === 0xf9 && data[i + 1] === 0xa8 && data[i + 2] === 0x95)
      if (isKey) return true
    }
  }
  return false
}

function stillFrame(cast: Cast, color: number, dir?: Dir): Frame | null {
  if (cast.kind !== "character") return null
  const url = dir ? cast.character.stills[dir] : cast.character.stills.south
  const standing = cast.character.stills.south ?? url
  const image = url ? tinted(url, color) : undefined
  const feet = standing ? feetOf(standing) : undefined
  if (!image || !feet) return null
  return { image, sx: 0, sy: 0, w: image.width, h: image.height, footX: image.width / 2, footY: feet.y, flip: false, pixel: view.size }
}

function label(text: string, x: number, y: number, tone = "#e8e2d0"): void {
  ctx.font = "11px ui-monospace, monospace"
  ctx.textAlign = "center"
  ctx.fillStyle = "#0b0d0acc"
  ctx.fillText(text, x + 1, y + 1)
  ctx.fillStyle = tone
  ctx.fillText(text, x, y)
}

function draw(clock: number): void {
  const { zoom, camX, camY, color } = view
  ctx.imageSmoothingEnabled = false
  ctx.fillStyle = "#0b0d0a"
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  if (ground) ctx.drawImage(ground, camX, camY, ground.width * zoom, ground.height * zoom)
  const at = (x: number, y: number): [number, number] => {
    const [u, v] = projectStand(x, y)
    return [camX + u * zoom, camY + v * zoom]
  }
  const things: Thing[] = []
  const spots = placeStand(stand.buildings, stand.characters)

  stand.buildings.forEach((b, i) => {
    const m = b.sheet.meta
    const base = m.anims.find((a) => a.name === "base")
    things.push({
      depth: spots.spots[i]!.x + spots.spots[i]!.y,
      draw: () => {
        const image = tinted(b.sheet.url, color)
        const [x, y] = at(spots.spots[i]!.x, spots.spots[i]!.y)
        if (image && base) blit(ctx, { image, sx: 0, sy: base.row * m.cellH, w: m.cellW, h: m.cellH, footX: m.anchorX, footY: m.anchorY, flip: false, pixel: m.scale }, x, y, zoom)
        label(b.name, x, y + 13)
      },
    })
  })

  stand.characters.forEach((c, ci) => {
    const cast = characterCast(c, [])
    const at0 = spots.spots[stand.buildings.length + ci]!
    const walking = cast.kind === "character" && cast.walk
    // The ring of directions: each picture stands where its compass point is. The
    // direction needs no word — the figure itself shows it — so the rings stay quiet.
    for (const dir of DIRS) {
      const url = c.stills[dir]
      if (!url) continue
      const angle = (DIRS.indexOf(dir) / DIRS.length) * 2 * Math.PI
      const radius = 4.4 + Math.max(0, (c.width - 48) / 8) // A big figure's ring is wider.
      const x = at0.x + Math.cos(angle) * radius
      const y = at0.y + Math.sin(angle) * radius
      things.push({
        depth: x + y,
        draw: () => {
          const [sx, sy] = at(x, y)
          const f = stillFrame(cast, color, dir)
          if (f) blit(ctx, f, sx, sy, zoom)
        },
      })
    }
    // The figure itself: walking when it can, otherwise its loops one after another.
    things.push({
      depth: at0.x + at0.y,
      draw: () => {
        const [sx, sy] = at(at0.x, at0.y - 3)
        if (cast.kind !== "character") return
        const names = Object.keys(cast.character.loops)
        const url = (() => {
          if (cast.walk) {
            const dirs = Object.keys(cast.walk.frames) as Dir[]
            if (dirs.length === 0) return c.stills.south
            const dir = dirs[Math.floor(clock) % dirs.length]!
            const frames = cast.walk.frames[dir]!
            return frames[Math.floor(clock * cast.walk.fps) % frames.length] ?? frames[0]
          }
          if (names.length === 0) return c.stills.south
          const which = names[Math.floor(clock / 2.5) % names.length]!
          const loop = cast.character.loops[which]!
          const dirs = Object.keys(loop.frames) as Dir[]
          if (dirs.length === 0) return c.stills.south
          const dir = dirs[Math.floor(clock) % dirs.length]!
          const frames = loop.frames[dir]!
          const url = frames[Math.floor(clock * loop.fps) % frames.length] ?? frames[0]
          void which
          return url
        })()
        const image = url ? tinted(url, color) : undefined
        const standing = c.stills.south ?? url
        const feet = standing ? feetOf(standing) : undefined
        if (image && feet) blit(ctx, { image, sx: 0, sy: 0, w: image.width, h: image.height, footX: image.width / 2, footY: feet.y, flip: false, pixel: view.size }, sx, sy, zoom)
        label(c.name, sx, sy + 13, "#e8e2d0")
        // An animal with no mark at all needs no palette: the note is only for a figure
        // whose colour the fallback would have to guess at.
        const notes = [walking ? "" : "нет ходьбы", c.palette || !hasMark(c) ? "" : "нет палитры"]
          .filter(Boolean)
          .join(", ")
        label(notes, sx, sy + 25, "#e8b46a")
      },
    })
  })

  things.sort((a, b) => a.depth - b.depth)
  for (const t of things) t.draw()
}

function controls(): void {
  const zoomHost = $("zoom")
  const paint = () => zoomHost.replaceChildren(...ZOOMS.map((z) => {
    const b = document.createElement("button")
    b.type = "button"
    b.textContent = "×" + z
    b.className = z === view.zoom ? "on" : ""
    b.onclick = () => {
      const [mx, my] = [canvas.width / 2, canvas.height / 2]
      const [u, v] = [(mx - view.camX) / view.zoom, (my - view.camY) / view.zoom]
      view.zoom = z
      view.camX = Math.round(mx - u * z)
      view.camY = Math.round(my - v * z)
      paint()
    }
    return b
  }))
  paint()
  $("size").replaceChildren(...SIZES.map((s) => {
    const b = document.createElement("button")
    b.type = "button"
    b.textContent = String(s)
    b.className = s === view.size ? "on" : ""
    b.onclick = () => {
      view.size = s
      controls()
    }
    return b
  }))
  const colors = $("color")
  colors.replaceChildren()
  PLAYERS.forEach((p, i) => {
    const b = document.createElement("button")
    b.type = "button"
    b.title = p.name
    b.className = "swatch" + (i === view.color ? " on" : "")
    b.style.background = hex(p.tones.main)
    b.onclick = () => {
      view.color = i
      colors.querySelectorAll("button").forEach((o, at) => o.classList.toggle("on", at === i))
    }
    colors.append(b)
  })
}

function pointer(): void {
  let drag: { x: number; y: number; camX: number; camY: number } | null = null
  canvas.oncontextmenu = (e) => e.preventDefault()
  canvas.onpointerdown = (e) => {
    drag = { x: e.clientX, y: e.clientY, camX: view.camX, camY: view.camY }
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    if (!drag) return
    view.camX = drag.camX + e.clientX - drag.x
    view.camY = drag.camY + e.clientY - drag.y
  }
  canvas.onpointerup = () => (drag = null)
  canvas.onwheel = (e) => {
    e.preventDefault()
    const next = ZOOMS[ZOOMS.indexOf(view.zoom) + (e.deltaY < 0 ? 1 : -1)]
    if (next) ($("zoom").children[ZOOMS.indexOf(next)] as HTMLButtonElement).click()
  }
}

function resize(): void {
  canvas.width = canvas.clientWidth
  canvas.height = canvas.clientHeight
  const spots = placeStand(stand.buildings, stand.characters)
  const all = standBounds(spots, stand.buildings) // Everything placed, rings included.
  const cx = (all.x0 + all.x1) / 2
  const cy = (all.y0 + all.y1) / 2
  const [u, v] = projectStand(cx, cy)
  view.camX = Math.round(canvas.width / 2 - u * view.zoom)
  view.camY = Math.round(canvas.height / 2 - v * view.zoom)
}

/** The data of the stand, fetched anew every second and a half; a change rebuilds the page in place. */
async function watch(): Promise<void> {
  let before: string | null = null
  for (;;) {
    await new Promise((r) => setTimeout(r, 1500))
    try {
      const got = await fetch("/api/stand.json", { cache: "no-store" })
      const text = await got.text()
      if (before === null) {
        before = text // The first read is the page it was built from, not a change.
        continue
      }
      if (text === before) continue
      before = text
      stand = JSON.parse(text) as Data
      forgetPictures("") // The pictures load anew; the server serves them without a cache.
      ground = null // Painted anew from the fresh sheets.
      populate()
      resize()
    } catch {
      // The server is between restarts; the next round will tell.
    }
  }
}

function populate(): void {
  placeStand(stand.buildings, stand.characters)
  setMarkWindow(stand.mark)
  for (const c of stand.characters) registerPalette(urlsOf(c), c.palette ?? null)
}

window.addEventListener("resize", resize)
resize()
controls()
pointer()
populate()
whenLoaded(() => {})
requestAnimationFrame(function tick(now) {
  ground ??= paintStandGround(stand.grass, placeStand(stand.buildings, stand.characters))
  draw(now / 1000)
  requestAnimationFrame(tick)
})
watch()
