import { drawnOrMirrored, nearest, type Dir } from "../facing.ts"
import { hex, PLAYERS } from "../recolor.ts"
import type { CatalogRow } from "../catalog.ts"
import type { CharacterData } from "../character.ts"
import { setMarkWindow } from "../despots.ts"
import { urlsOf } from "./cast.ts"
import { blit } from "./draw.ts"
import { feetOf, forgetPictures, registerPalette, tinted, whenLoaded } from "./pixels.ts"
import { paintStandGround, placeStand, projectStand } from "./standGround.ts"

/**
 * The character page: one figure large on the game's own ground, turning
 * through its directions and playing every loop it has, beside the table of
 * what is drawn, mirrored or missing, and the files of its folder. The page
 * watches its data and rebuilds itself when the art changes, without a
 * reload.
 */
declare const ONE: CharacterData

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const canvas = $<HTMLCanvasElement>("scene")
const ctx = canvas.getContext("2d")!
const query = new URLSearchParams(location.search)
const ZOOMS = [2, 3, 4, 5, 6, 8]
const view = {
  zoom: ZOOMS.includes(Number(query.get("zoom"))) ? Number(query.get("zoom")) : 4,
  color: 0,
  camX: 0,
  camY: 0,
}
const DIR_LABEL: Record<Dir, string> = {
  south: "Ю", "south-east": "ЮВ", east: "В", "north-east": "СВ", north: "С", "north-west": "СЗ", west: "З", "south-west": "ЮЗ",
}
const LOOP_TITLE: Record<string, string> = {
  rotations: "стойки", walk: "ходьба", idle: "дыхание", attack: "удар", death: "падение",
  carry: "перенос", build: "стройка", butcher: "разделка",
  rest1: "покой 1", rest2: "покой 2", rest3: "покой 3", rest4: "покой 4",
}
const loopTitle = (n: string) => LOOP_TITLE[n] ?? n

let data = ONE
let ground: HTMLCanvasElement | null = null
/** The placing the ground and the centre come from, rebuilt when the data changes. */
let spots = data.character ? placeStand([], [data.character]) : placeStand([], [])
/** When the turning began, so a click on a cell restarts the round from there. */
let started = performance.now()
const STEP_MS = 2400

/** One place of the round: what is shown for a loop in a direction, and how it stands in. */
interface Step {
  loop: string
  dir: Dir
  frames: string[]
  fps: number
  flip: boolean
  /** Shown by the flip of the opposite direction, or by the nearest drawn one. */
  stood: "" | "отражение" | "ближайшее"
}

function stepsOf(): Step[] {
  const c = data.character
  if (!c) return []
  const stillHeld = (Object.keys(c.stills) as Dir[]).filter((d) => c.stills[d])
  const round = (loop: string, fps: number, framesOf: (d: Dir) => string[] | undefined, have: Dir[]): Step[] =>
    data.dirs.map((dir) => {
      const own = framesOf(dir)
      if (own?.length) return { loop, dir, frames: own, fps, flip: false, stood: "" }
      const mirror = drawnOrMirrored(dir, have)
      if (mirror) return { loop, dir, frames: framesOf(mirror.dir) ?? [], fps, flip: mirror.flip, stood: "отражение" }
      const near = nearest(dir, have)
      return { loop, dir, frames: framesOf(near.dir) ?? [], fps, flip: near.flip, stood: "ближайшее" }
    })
  const steps = round("rotations", 0, (d) => (c.stills[d] ? [c.stills[d]!] : undefined), stillHeld)
  for (const [name, loop] of Object.entries(c.loops)) {
    const held = (Object.keys(loop.frames) as Dir[]).filter((d) => loop.frames[d]?.length)
    steps.push(...round(name, loop.fps, (d) => loop.frames[d], held))
  }
  return steps
}

let steps = stepsOf()
const stepNow = (): Step | undefined => {
  if (steps.length === 0) return undefined
  return steps[Math.floor((performance.now() - started) / STEP_MS) % steps.length]!
}

function draw(): void {
  ctx.imageSmoothingEnabled = false
  ctx.fillStyle = "#0b0d0a"
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const step = stepNow()
  ground ??= paintStandGround(data.grass, spots)
  if (ground) ctx.drawImage(ground, view.camX, view.camY, ground.width * view.zoom, ground.height * view.zoom)
  if (!step) {
    // Anything but a character: its one picture, large, on the same ground.
    const image = data.image ? tinted(data.image, view.color) : undefined
    if (image) blit(ctx, { image, sx: 0, sy: 0, w: image.width, h: image.height, footX: image.width / 2, footY: image.height, flip: false, pixel: 1 }, canvas.width / 2, canvas.height / 2, view.zoom)
    $("note").textContent = data.title ? `${data.title}` : ""
    return
  }
  if (!data.character) return
  const [u, v] = projectStand(spots.map / 2, spots.map / 2)
  const x = view.camX + u * view.zoom
  const y = view.camY + v * view.zoom
  const standing = data.character.stills.south ?? data.character.stills[Object.keys(data.character.stills)[0] as Dir]
  const feet = standing ? feetOf(standing) : undefined
  const url = step.fps > 0 && step.frames.length > 1
    ? step.frames[Math.floor(((performance.now() - started) / 1000) * step.fps) % step.frames.length] ?? step.frames[0]
    : step.frames[0]
  const image = url ? tinted(url, view.color) : undefined
  if (image && feet) blit(ctx, { image, sx: 0, sy: 0, w: image.width, h: image.height, footX: image.width / 2, footY: feet.y, flip: step.flip, pixel: 1 }, x, y, view.zoom)
  $("note").textContent = `${loopTitle(step.loop)} · ${DIR_LABEL[step.dir]}${step.stood ? " · " + step.stood : ""}${step.frames.length > 1 ? ` · ${step.frames.length} кадр., ${step.fps} к/с` : ""}`
  markTable(step)
}

const cells = new Map<string, HTMLTableCellElement>()
function markTable(step: Step): void {
  const at = `${step.loop}|${step.dir}`
  for (const [key, cell] of cells) cell.classList.toggle("cur", key === at)
}

function table(): void {
  cells.clear()
  const main = document.createElement("table")
  fillHead(main, data.dirs)
  for (const row of data.rows) fillRow(main, row, data.dirs)
  const host = $("table")
  host.replaceChildren(data.rows.length > 0 ? main : document.createElement("span"))
  if (data.unusedDirs.length > 0) {
    // The straight facings of the old poses: drawn in the folder, but the game turns a unit only four ways.
    const details = document.createElement("details")
    details.className = "old"
    const summary = document.createElement("summary")
    summary.textContent = `старые направления (${data.unusedDirs.map((d) => DIR_LABEL[d]).join(", ")}) — игра их не использует`
    details.append(summary)
    const old = document.createElement("table")
    fillHead(old, data.unusedDirs)
    for (const row of data.rows) fillRow(old, row, data.unusedDirs)
    details.append(old)
    host.append(details)
  }
  $("title").textContent = [data.title, data.width && data.height ? `${data.width}×${data.height}` : null].filter(Boolean).join(" · ")
  $("files").replaceChildren(...data.files.map((f) => {
    const li = document.createElement("li")
    const name = document.createElement("span")
    name.className = "name"
    name.textContent = f.name
    li.append(name)
    if (f.sha) li.append(Object.assign(document.createElement("span"), { className: "sha", textContent: f.sha }))
    if (f.bytes != null) li.append(Object.assign(document.createElement("span"), { className: "bytes", textContent: f.bytes + " Б" }))
    return li
  }))
}

function fillHead(table: HTMLTableElement, dirs: readonly Dir[]): void {
  const top = document.createElement("tr")
  top.append(document.createElement("th"))
  for (const d of dirs) top.append(Object.assign(document.createElement("th"), { textContent: DIR_LABEL[d] }))
  table.append(top)
}

function fillRow(table: HTMLTableElement, row: CatalogRow, dirs: readonly Dir[]): void {
  const tr = document.createElement("tr")
  tr.append(Object.assign(document.createElement("th"), { className: "row", textContent: loopTitle(row.name) }))
  for (const d of dirs) {
    const td = document.createElement("td")
    const cell = row.cells[d]
    const what = `${loopTitle(row.name)} · ${DIR_LABEL[d]}`
    if (!cell || cell.frames.length === 0) {
      td.className = "none"
      td.textContent = cell ? "…" : "—"
      td.title = `${what}: ${cell ? "объявлено, рисунка нет" : "нет"}`
    } else {
      const img = document.createElement("img")
      img.loading = "lazy"
      img.src = cell.frames[0]!
      img.alt = what
      if (cell.mirror === "drawn") img.className = "flip"
      td.append(img)
      if (cell.total > cell.frames.length) td.append(Object.assign(document.createElement("span"), { className: "count", textContent: `${cell.frames.length} из ${cell.total}` }))
      if (cell.mirror) {
        td.classList.add("mirror")
        td.append(Object.assign(document.createElement("span"), { className: "mark", textContent: "⇋" }))
      }
      td.title = what + (cell.frames.length > 1 ? `: ${cell.frames.length} кадр., ${row.fps} к/с` : "") +
        (cell.total > cell.frames.length ? ` · в игру идут ${cell.frames.length} из ${cell.total}` : "") +
        (cell.mirror === "file" ? " · отражение (файл)" : cell.mirror === "drawn" ? " · отражение: своего рисунка нет" : "")
      td.onclick = () => {
        const at = steps.findIndex((s) => s.loop === row.name && s.dir === d)
        if (at < 0) return
        started = performance.now() - at * STEP_MS
        draw()
      }
    }
    if (dirs === data.dirs) cells.set(`${row.name}|${d}`, td)
    tr.append(td)
  }
  table.append(tr)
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
  const colors = $("color")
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
  const [u, v] = projectStand(spots.map / 2, spots.map / 2)
  view.camX = Math.round(canvas.width / 2 - u * view.zoom)
  view.camY = Math.round(canvas.height / 2 - v * view.zoom)
}

function populate(): void {
  setMarkWindow(data.mark)
  if (data.character) registerPalette(urlsOf(data.character), data.character.palette ?? null)
}

/** The owner's standing word, as the page says it. */
function word(): void {
  const host = $("word")
  const d = data.decision
  host.className = d ? (d.verdict === "accepted" ? "ok" : "bad") : ""
  host.textContent = !d
    ? "ждёт решения"
    : `${d.verdict === "accepted" ? "утверждено" : "на переделку"}${d.note ? `: ${d.note}` : ""} · ${d.at.slice(0, 16).replace("T", " ")}`
}

async function decide(verdict: "accepted" | "redo"): Promise<void> {
  const note = ($("why") as HTMLInputElement).value.trim()
  const got = await fetch(`/api/cast/${encodeURIComponent(data.name)}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ verdict, note }),
  })
  if (!got.ok) return
  const d = (await got.json()) as { verdict: "accepted" | "redo"; note: string; at: string }
  data.decision = d
  word()
}

/** The page's data, fetched anew every second and a half; a change rebuilds the page in place. */
async function watch(): Promise<void> {
  let before: string | null = null
  for (;;) {
    await new Promise((r) => setTimeout(r, 1500))
    try {
      const got = await fetch(`/api/cast/${encodeURIComponent(data.name)}.json`, { cache: "no-store" })
      const text = await got.text()
      if (before === null) {
        before = text
        continue
      }
      if (text === before) continue
      before = text
      data = JSON.parse(text) as CharacterData
      steps = stepsOf()
      spots = data.character ? placeStand([], [data.character]) : placeStand([], [])
      forgetPictures("")
      ground = null
      populate()
      table()
      word()
      resize()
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
table()
word()
$("accept").onclick = () => void decide("accepted")
$("redo").onclick = () => void decide("redo")
whenLoaded(() => {})
requestAnimationFrame(function tick() {
  draw()
  requestAnimationFrame(tick)
})
watch()
