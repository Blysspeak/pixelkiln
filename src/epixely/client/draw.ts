import type { IsoScene } from "../scene.ts"
import { frameOf, type Cast, type Frame } from "./cast.ts"
import { project, type Layout } from "./ground.ts"
import { tinted } from "./pixels.ts"
import type { Actor } from "./sim.ts"

/** Everything one frame of the scene is drawn from. */
export interface View {
  zoom: number
  /** Where the ground picture's corner is on the canvas. */
  camX: number
  camY: number
  /** The player whose colour everything wears. */
  color: number
  /** How big a pixel of a project character is against the game's usual one. */
  size: number
}

/** A walker that stands still for comparison, with the name written under it. */
export interface Standing {
  cast: Cast
  x: number
  y: number
  label: string
}

interface Drawable {
  depth: number
  draw: () => void
}

export function blit(ctx: CanvasRenderingContext2D, f: Frame, x: number, y: number, zoom: number): void {
  const px = f.pixel * zoom
  const w = Math.round(f.w * px)
  const h = Math.round(f.h * px)
  const left = Math.round(x - f.footX * px)
  const top = Math.round(y - f.footY * px)
  if (!f.flip) {
    ctx.drawImage(f.image, f.sx, f.sy, f.w, f.h, left, top, w, h)
    return
  }
  ctx.save()
  ctx.translate(Math.round(x + f.footX * px), top)
  ctx.scale(-1, 1)
  ctx.drawImage(f.image, f.sx, f.sy, f.w, f.h, 0, 0, w, h)
  ctx.restore()
}

export function drawScene(
  ctx: CanvasRenderingContext2D, scene: IsoScene, layout: Layout, ground: HTMLCanvasElement | null,
  casts: Cast[], actors: Actor[], standing: Standing[], view: View,
): void {
  const { zoom, camX, camY, color } = view
  ctx.imageSmoothingEnabled = false
  ctx.fillStyle = "#0b0d0a"
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  if (ground) ctx.drawImage(ground, camX, camY, ground.width * zoom, ground.height * zoom)
  const at = (x: number, y: number): [number, number] => {
    const [u, v] = project(x, y)
    return [camX + u * zoom, camY + v * zoom]
  }
  const things: Drawable[] = []

  const tree = scene.tree
  const crowns = tree ? tinted(tree.url, color) : undefined
  const crown = tree?.meta.anims.find((a) => a.name === "base")
  if (tree && crowns && crown) {
    const m = tree.meta
    for (const t of layout.trees) {
      things.push({
        depth: t.x + t.y,
        draw: () => {
          const [x, y] = at(t.x, t.y)
          blit(ctx, { image: crowns, sx: t.frame * m.cellW, sy: crown.row * m.cellH, w: m.cellW, h: m.cellH, footX: m.anchorX, footY: m.anchorY, flip: false, pixel: m.scale }, x, y, zoom)
        },
      })
    }
  }
  for (const b of layout.buildings) {
    const m = b.building.sheet.meta
    const image = tinted(b.building.sheet.url, color)
    const base = m.anims.find((a) => a.name === "base")
    if (!image || !base) continue
    const cx = b.x + b.building.width / 2
    const cy = b.y + b.building.height / 2
    things.push({
      depth: cx + cy,
      draw: () => {
        const [x, y] = at(cx, cy)
        blit(ctx, { image, sx: 0, sy: base.row * m.cellH, w: m.cellW, h: m.cellH, footX: m.anchorX, footY: m.anchorY, flip: false, pixel: m.scale }, x, y, zoom)
      },
    })
  }
  for (const a of actors) {
    const cast = casts[a.cast]
    if (!cast) continue
    const { frame, heading } = frameOf(cast, a, color, view.size)
    a.keep = heading
    if (!frame) continue
    things.push({ depth: a.x + a.y, draw: () => blit(ctx, frame, ...at(a.x, a.y), zoom) })
  }
  ctx.font = `${Math.max(10, 4 * zoom)}px ui-monospace, monospace`
  ctx.textAlign = "center"
  for (const s of standing) {
    const { frame } = frameOf(s.cast, { moving: false, sx: 0, sy: 0, keep: "south", clock: 0 }, color, view.size)
    things.push({
      depth: s.x + s.y,
      draw: () => {
        const [x, y] = at(s.x, s.y)
        if (frame) blit(ctx, frame, x, y, zoom)
        ctx.fillStyle = "#0b0d0acc"
        ctx.fillText(s.label, x + 1, y + 5 * zoom + 1)
        ctx.fillStyle = "#e8e2d0"
        ctx.fillText(s.label, x, y + 5 * zoom)
      },
    })
  }
  things.sort((a, b) => a.depth - b.depth)
  for (const t of things) t.draw()
}
