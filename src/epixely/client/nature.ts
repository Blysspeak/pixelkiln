import type { NatureData, NatureKind } from "../nature.ts"
import { scatterOf } from "../natureLayout.ts"
import { setMarkWindow } from "../despots.ts"
import { blit } from "./draw.ts"
import { feetOf, forgetPictures, registerPalette, tinted, whenLoaded } from "./pixels.ts"
import { paintStandGround, placeStand, projectStand } from "./standGround.ts"

/**
 * The nature page: every kind of unmoving thing the map is seeded with,
 * scattered over the game's own grass with a worker and a clubman for
 * scale, so the owner can look at a kind and say his word on it. The page
 * watches its data and rebuilds itself when the art changes, without a
 * reload.
 */
declare const NATURE: NatureData

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const canvas = $<HTMLCanvasElement>("scene")
const ctx = canvas.getContext("2d")!
const query = new URLSearchParams(location.search)
const ZOOMS = [2, 3, 4, 5, 6, 8]
const view = { zoom: ZOOMS.includes(Number(query.get("zoom"))) ? Number(query.get("zoom")) : 3, camX: 0, camY: 0 }
/** The placing of the meadow: one square of grass, the same for every kind. */
const spots = placeStand([], Array.from({ length: 6 }, () => ({ width: 48 })))

let data = NATURE
let kind: string = data.kinds[0]?.name ?? ""
const asked = Number(query.get("count"))
let count = asked >= 1 && asked <= 120 ? Math.floor(asked) : 24
let mirror = true
let ground: HTMLCanvasElement | null = null

const kindOf = (): NatureKind | undefined => data.kinds.find((k) => k.name === kind)

function draw(): void {
  ctx.imageSmoothingEnabled = false
  ctx.fillStyle = "#0b0d0a"
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ground ??= paintStandGround(data.grass, spots)
  if (ground) ctx.drawImage(ground, view.camX, view.camY, ground.width * view.zoom, ground.height * view.zoom)
  const at = (x: number, y: number): [number, number] => {
    const [u, v] = projectStand(x, y)
    return [view.camX + u * view.zoom, view.camY + v * view.zoom]
  }
  const things: { depth: number; draw: () => void }[] = []
  const now = kindOf()
  if (now) {
    for (const s of scatterOf(now.name, count, now.images.length, spots.map, mirror)) {
      const image = now.images[s.image] ?? now.images[0]
      things.push({
        depth: s.x + s.y,
        draw: () => {
          const canvasOf = image ? tinted(image.url, 0) : undefined
          if (canvasOf) blit(ctx, { image: canvasOf, sx: 0, sy: 0, w: canvasOf.width, h: canvasOf.height, footX: canvasOf.width / 2, footY: canvasOf.height, flip: s.mirror, pixel: 0.75 }, ...at(s.x, s.y), view.zoom)
        },
      })
    }
  }
  for (const [i, f] of data.scale.entries()) {
    const x = spots.map / 2 - 3 + i * 5
    const y = spots.map - 5
    things.push({
      depth: x + y,
      draw: () => {
        const image = tinted(f.still, 0)
        const feet = feetOf(f.still)
        const [sx, sy] = at(x, y)
        if (image && feet) blit(ctx, { image, sx: 0, sy: 0, w: image.width, h: image.height, footX: image.width / 2, footY: feet.y, flip: false, pixel: 0.75 }, sx, sy, view.zoom)
        ctx.font = "11px ui-monospace, monospace"
        ctx.textAlign = "center"
        ctx.fillStyle = "#0b0d0acc"
        ctx.fillText(f.name, sx + 1, sy + 13)
        ctx.fillStyle = "#e8e2d0"
        ctx.fillText(f.name, sx, sy + 12)
      },
    })
  }
  things.sort((a, b) => a.depth - b.depth)
  for (const t of things) t.draw()
}

function word(): void {
  const host = $("word")
  const d = kindOf()?.decision ?? null
  host.className = d ? (d.verdict === "accepted" ? "ok" : "bad") : ""
  host.textContent = !d ? "ждёт решения" : `${d.verdict === "accepted" ? "утверждено" : "на переделку"}${d.note ? `: ${d.note}` : ""} · ${d.at.slice(0, 16).replace("T", " ")}`
}

async function decide(verdict: "accepted" | "redo"): Promise<void> {
  const note = ($("why") as HTMLInputElement).value.trim()
  const got = await fetch(`/api/nature/${encodeURIComponent(kind)}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ verdict, note }),
  })
  if (!got.ok) return
  const d = (await got.json()) as { verdict: "accepted" | "redo"; note: string; at: string }
  const now = kindOf()
  if (now) now.decision = d
  word()
}

function controls(): void {
  const tabs = $("kinds")
  const paint = () => tabs.replaceChildren(...data.kinds.map((k) => {
    const b = document.createElement("button")
    b.type = "button"
    b.textContent = k.name
    b.className = k.name === kind ? "on" : ""
    b.onclick = () => {
      kind = k.name
      controls()
      strip()
      word()
    }
    return b
  }))
  paint()
  const slider = $("count") as HTMLInputElement
  slider.value = String(count)
  $("many").textContent = String(count)
  slider.oninput = () => {
    count = Number(slider.value)
    $("many").textContent = String(count)
  }
  $("mirror").onchange = () => {
    mirror = ($("mirror") as HTMLInputElement).checked
  }
  const zoomHost = $("zoom")
  zoomHost.replaceChildren(...ZOOMS.map((z) => {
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
      controls()
    }
    return b
  }))
}

function strip(): void {
  const now = kindOf()
  $("strip").replaceChildren()
  if (!now) return
  for (const image of now.images) {
    const one = document.createElement("div")
    one.className = "one"
    const pic = document.createElement("img")
    pic.src = image.url
    pic.alt = image.file
    one.append(pic)
    const note = document.createElement("span")
    note.textContent = `${image.file} · ${image.width}×${image.height} · ${image.colors.length} цв.`
    one.append(note)
    if (image.own.length) {
      const own = document.createElement("span")
      own.className = "own"
      own.textContent = `только здесь: ${image.own.join(" ")}`
      one.append(own)
    }
    $("strip").append(one)
  }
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
  const [u, v] = projectStand(spots.map / 2, spots.map / 2)
  view.camX = Math.round(canvas.width / 2 - u * view.zoom)
  view.camY = Math.round(canvas.height / 2 - v * view.zoom)
}

function populate(): void {
  setMarkWindow(data.mark)
  for (const f of data.scale) registerPalette([f.still], f.palette)
}

/** The page's data, fetched anew every second and a half; a change rebuilds the page in place. */
async function watch(): Promise<void> {
  let before: string | null = null
  for (;;) {
    await new Promise((r) => setTimeout(r, 1500))
    try {
      const text = await (await fetch("/api/nature.json", { cache: "no-store" })).text()
      if (before === null) {
        before = text
        continue
      }
      if (text === before) continue
      before = text
      data = JSON.parse(text) as NatureData
      if (!data.kinds.some((k) => k.name === kind)) kind = data.kinds[0]?.name ?? ""
      forgetPictures("")
      ground = null
      populate()
      controls()
      strip()
      word()
    } catch {
      // The server is between restarts; the next round will tell.
    }
  }
}

window.addEventListener("resize", resize)
resize()
controls()
pointer()
populate()
strip()
word()
$("accept").onclick = () => void decide("accepted")
$("redo").onclick = () => void decide("redo")
whenLoaded(() => {})
requestAnimationFrame(function tick() {
  draw()
  requestAnimationFrame(tick)
})
watch()
