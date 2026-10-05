import { poseOf, type Dir } from "../facing.ts"
import type { GameUnit, SceneCharacter, SceneLoop } from "../scene.ts"
import type { Actor } from "./sim.ts"
import { feetOf, tinted } from "./pixels.ts"

/**
 * What a walker is drawn as: a character of the project, by direction, or a
 * unit of the game from its old sheet, which has one side and is flipped to
 * face left. `frameOf` picks the picture for a walker's moment.
 */
export type Cast =
  | { kind: "character"; name: string; speed: number; character: SceneCharacter; stills: Dir[]; walk: SceneLoop | null; idle: SceneLoop | null }
  | { kind: "unit"; name: string; speed: number; unit: GameUnit }

const dirsOf = (o: Partial<Record<Dir, unknown>>) => Object.keys(o) as Dir[]
const loopNamed = (c: SceneCharacter, word: string) =>
  Object.entries(c.loops).find(([name]) => name.toLowerCase().includes(word))?.[1] ?? null

export function characterCast(character: SceneCharacter, units: GameUnit[]): Cast {
  const speed = units.find((u) => u.id === character.unit)?.speed ?? 2.25
  return {
    kind: "character", name: character.name, speed, character,
    stills: dirsOf(character.stills), walk: loopNamed(character, "walk"), idle: loopNamed(character, "idle"),
  }
}

/** Every URL a character is drawn from: its standing pictures and every loop frame. */
export function urlsOf(c: SceneCharacter): string[] {
  const urls = Object.values(c.stills)
  for (const loop of Object.values(c.loops)) {
    for (const frames of Object.values(loop.frames)) urls.push(...frames)
  }
  return urls
}

export function unitCast(unit: GameUnit): Cast {
  return { kind: "unit", name: unit.name, speed: unit.speed, unit }
}

/** A picture, the part of it to draw, the point of that part that stands on the ground, and the size of its pixel. */
export interface Frame {
  image: HTMLCanvasElement
  sx: number
  sy: number
  w: number
  h: number
  footX: number
  footY: number
  flip: boolean
  /** Against the usual art pixel of the game. */
  pixel: number
}

/**
 * The picture of a walker now, or undefined while it loads. `size` is how
 * big a pixel of a character of the project is drawn; a unit of the game
 * keeps the scale its sheet names.
 */
export function frameOf(cast: Cast, actor: Pick<Actor, "moving" | "sx" | "sy" | "keep" | "clock">, color: number, size: number): { frame: Frame | undefined; heading: Dir } {
  if (cast.kind === "unit") {
    const { meta, url } = cast.unit.sheet
    const anim = meta.anims.find((a) => a.name === (actor.moving ? "walk" : "idle")) ?? meta.anims.find((a) => a.name === "idle") ?? meta.anims[0]
    const image = tinted(url, color)
    const heading: Dir = actor.sx < 0 ? "west" : actor.sx > 0 ? "east" : actor.keep
    if (!image || !anim) return { frame: undefined, heading }
    const n = anim.fps > 0 ? Math.floor(actor.clock * anim.fps) % anim.frames : 0
    return {
      heading,
      frame: {
        image, sx: n * meta.cellW, sy: anim.row * meta.cellH, w: meta.cellW, h: meta.cellH,
        footX: meta.anchorX, footY: meta.anchorY, flip: heading === "west", pixel: meta.scale,
      },
    }
  }
  const loop = actor.moving ? cast.walk : cast.idle
  const pose = poseOf(actor.sx, actor.sy, cast.stills, loop ? (Object.keys(loop.frames) as Dir[]) : [], actor.keep)
  const frames = pose.animated && loop ? loop.frames[pose.dir] : undefined
  const url = frames?.length ? frames[Math.floor(actor.clock * loop!.fps) % frames.length] : cast.character.stills[pose.dir]
  const image = url ? tinted(url, color) : undefined
  // The feet are measured once, on a standing picture, so a loop does not bob with its own lowest pixel.
  const standing = cast.character.stills.south ?? cast.character.stills[cast.stills[0]!] ?? url
  const feet = standing ? feetOf(standing) : undefined
  if (!image || !feet) return { frame: undefined, heading: pose.heading }
  return {
    heading: pose.heading,
    frame: { image, sx: 0, sy: 0, w: image.width, h: image.height, footX: image.width / 2, footY: feet.y, flip: pose.flip, pixel: size },
  }
}
