import { hex, PLAYERS } from "../recolor.ts"
import type { IsoScene } from "../scene.ts"
import { characterCast, unitCast, type Cast } from "./cast.ts"
import { drawScene, type Standing, type View } from "./draw.ts"
import { HALF_H, HALF_W, layOut, MAP, paintGround, unproject } from "./ground.ts"
import { whenLoaded } from "./pixels.ts"
import { makeActor, makeRng, sendAll, stepActor, type Actor } from "./sim.ts"

/**
 * The isometric scene: the project's characters walking on the game's own
 * ground, by themselves and after a click, with the controls that answer
 * "how will it look in the game": zoom, the size of a figure's pixel, the
 * player's colour, the size of the crowd, and the game's present units
 * beside the new ones.
 */
declare const SCENE: IsoScene

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const canvas = $<HTMLCanvasElement>("scene")
const ctx = canvas.getContext("2d")!
const layout = layOut(SCENE)
const query = new URLSearchParams(location.search)
const numberOf = (name: string, fallback: number, allowed: number[]) => {
  const v = Number(query.get(name))
  return allowed.includes(v) ? v : fallback
}

const ZOOMS = [1, 2, 3, 4, 5, 6]
const SIZES = [0.5, 0.75, 1]
const COUNTS = [1, 10, 100]
const view: View = {
  zoom: numberOf("zoom", 3, ZOOMS),
  size: numberOf("size", 0.75, SIZES),
  color: numberOf("color", 0, PLAYERS.map((_, i) => i)),
  camX: 0,
  camY: 0,
}
let count = numberOf("count", 10, COUNTS)
let withOld = query.get("old") !== "0"
const chosen = new Set(SCENE.characters.map((c) => c.key))

let casts: Cast[] = []
let actors: Actor[] = []
let standing: Standing[] = []
let ground: HTMLCanvasElement | null = null
const rnd = makeRng(20261005)

/** The crowd anew: the chosen characters in turn, and the game's units among them when asked. */
function populate(): void {
  const characters = SCENE.characters.filter((c) => chosen.has(c.key))
  casts = characters.map((c) => characterCast(c, SCENE.units))
  const fresh = casts.length
  actors = []
  for (let i = 0; i < count && fresh > 0; i++) actors.push(makeActor(i % fresh, casts[i % fresh]!.speed, layout.meadow, rnd))
  standing = []
  const paired = characters.map((c) => SCENE.units.find((u) => u.id === c.unit))
  const olds = withOld ? [...new Set(paired.filter((u) => u !== undefined))] : []
  // With no character chosen the game's units walk alone, so the ground is never empty.
  const alone = fresh === 0 ? SCENE.units.slice(0, 6) : []
  for (const unit of [...olds, ...alone]) {
    casts.push(unitCast(unit))
    const n = fresh === 0 ? Math.ceil(count / alone.length) : Math.max(1, Math.round(count / 5 / olds.length))
    for (let i = 0; i < n; i++) actors.push(makeActor(casts.length - 1, unit.speed, layout.meadow, rnd))
  }
  characters.forEach((c, i) => {
    const x = layout.lineup.x + i * 2.4
    standing.push({ cast: casts[i]!, x, y: layout.lineup.y, label: c.name })
    const unit = paired[i]
    if (withOld && unit) standing.push({ cast: unitCast(unit), x: x + 0.9, y: layout.lineup.y - 0.9, label: "сейчас" })
  })
}

function centre(): void {
  view.camX = Math.round(canvas.width / 2 - MAP * HALF_W * view.zoom)
  view.camY = Math.round(canvas.height / 2 - MAP * HALF_H * view.zoom * 0.8)
}

function resize(): void {
  canvas.width = canvas.clientWidth
  canvas.height = canvas.clientHeight
  centre()
}

/** A row of buttons of which one is on. */
function choice<T>(host: HTMLElement, values: T[], label: (v: T) => string, current: () => T, pick: (v: T) => void): void {
  const paint = () => {
    host.replaceChildren(...values.map((v) => {
      const b = document.createElement("button")
      b.type = "button"
      b.textContent = label(v)
      b.className = v === current() ? "on" : ""
      b.onclick = () => {
        pick(v)
        paint()
      }
      return b
    }))
  }
  paint()
}

function controls(): void {
  choice($("zoom"), ZOOMS, (z) => "×" + z, () => view.zoom, (z) => {
    // Keep the middle of the window where it is.
    const [mx, my] = [canvas.width / 2, canvas.height / 2]
    const [u, v] = [(mx - view.camX) / view.zoom, (my - view.camY) / view.zoom]
    view.zoom = z
    view.camX = Math.round(mx - u * z)
    view.camY = Math.round(my - v * z)
  })
  choice($("size"), SIZES, String, () => view.size, (s) => (view.size = s))
  choice($("count"), COUNTS, String, () => count, (n) => {
    count = n
    populate()
  })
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
  const old = $<HTMLInputElement>("old")
  old.checked = withOld
  old.onchange = () => {
    withOld = old.checked
    populate()
  }
  const cast = $("cast")
  for (const c of SCENE.characters) {
    const b = document.createElement("button")
    b.type = "button"
    b.className = "on"
    const dirs = Object.keys(c.stills).length
    const loops = Object.keys(c.loops)
    b.textContent = c.name
    b.title = `${c.key}: ${dirs} направл., ${loops.length ? "петли: " + loops.join(", ") : "без анимаций: идёт стоячим кадром"}`
    b.onclick = () => {
      if (chosen.has(c.key)) chosen.delete(c.key)
      else chosen.add(c.key)
      b.classList.toggle("on", chosen.has(c.key))
      populate()
    }
    cast.append(b)
  }
  if (SCENE.characters.length === 0) cast.textContent = "в проекте нет персонажей: ходят нынешние юниты игры"
  const problems = $("problems")
  problems.textContent = SCENE.problems.join(" · ")
  problems.hidden = SCENE.problems.length === 0
}

function pointer(): void {
  let drag: { x: number; y: number; camX: number; camY: number } | null = null
  canvas.oncontextmenu = (e) => e.preventDefault()
  canvas.onpointerdown = (e) => {
    if (e.button === 0) {
      const [x, y] = unproject((e.offsetX - view.camX) / view.zoom, (e.offsetY - view.camY) / view.zoom)
      sendAll(actors, x, y, layout.meadow, rnd)
      return
    }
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

let last = performance.now()
function tick(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000)
  last = now
  for (const a of actors) stepActor(a, dt, layout.meadow, rnd)
  ground ??= paintGround(SCENE, layout)
  drawScene(ctx, SCENE, layout, ground, casts, actors, standing, view)
  requestAnimationFrame(tick)
}

whenLoaded(() => {})
window.addEventListener("resize", resize)
resize()
controls()
pointer()
populate()
requestAnimationFrame(tick)
