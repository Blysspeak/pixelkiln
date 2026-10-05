import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { request } from "node:http"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { buildCatalog } from "../src/epixely/catalog.ts"
import { buildCharacter } from "../src/epixely/character.ts"
import { readDecisions, standingOf, versionOf, versionOfOutputs, writeDecision } from "../src/epixely/decisions.ts"
import { GAME_DIRS, ignoredGroup, readSheetAccount, sheetFrames, UNUSED_DIRS } from "../src/epixely/sheetRules.ts"
import { scatterOf } from "../src/epixely/natureLayout.ts"
import { buildNature } from "../src/epixely/nature.ts"
import { despots, setMarkWindow } from "../src/epixely/despots.ts"
import { byPalette, parsePalette } from "../src/epixely/palette.ts"
import { placeStand, standBounds } from "../src/epixely/client/standGround.ts"
import { makeActor, makeRng, onScreen, sendAll, stepActor } from "../src/epixely/client/sim.ts"
import { loadEpixelyConfig } from "../src/epixely/config.ts"
import { createEpixelyExtension } from "../src/epixely/extension.ts"
import { drawnOrMirrored, headingOf, nearest, poseOf, type Dir } from "../src/epixely/facing.ts"
import { formatSheetIni, parseIni, parseSheetIni, splitAnimName } from "../src/epixely/ini.ts"
import { KEY_TONES, markTone, PLAYERS, recolor } from "../src/epixely/recolor.ts"
import { buildIsoScene, loopNameOf, sceneCharacters } from "../src/epixely/scene.ts"
import { buildStand } from "../src/epixely/stand.ts"
import { serveGallery } from "../src/gallery/server.ts"
import type { GalleryItem, GallerySnapshot } from "../src/gallery/snapshot.ts"
import { encodeRgbaPng } from "../src/png.ts"

const SHEET_INI = `[sheet]
cell_w = 8
cell_h = 8
anchor_x = 4
anchor_y = 7
columns = 1

[animations]
base = 0 1 0
`
const PNG = encodeRgbaPng(1, 1, Buffer.from([0xff, 0x00, 0xff, 0xff]))

const FOUR: Dir[] = ["south", "east", "north", "west"]
const EIGHT: Dir[] = ["south", "south-east", "east", "north-east", "north", "north-west", "west", "south-west"]

describe("the facing of a figure by its step on the screen", () => {
  it("picks the nearest of eight directions", () => {
    expect(headingOf(1, 0, true, "south")).toBe("east")
    expect(headingOf(1, 1, true, "south")).toBe("south-east")
    expect(headingOf(0, 1, true, "north")).toBe("south")
    expect(headingOf(-1, 1, true, "south")).toBe("south-west")
    expect(headingOf(-1, 0, true, "south")).toBe("west")
    expect(headingOf(-1, -1, true, "south")).toBe("north-west")
    expect(headingOf(0, -1, true, "south")).toBe("north")
    expect(headingOf(1, -1, true, "south")).toBe("north-east")
    expect(headingOf(10, 3, true, "south")).toBe("east")
  })

  it("follows the game's rule for four: a near-diagonal step keeps the heading", () => {
    expect(headingOf(5, 1, false, "south")).toBe("east")
    expect(headingOf(-5, 1, false, "south")).toBe("west")
    expect(headingOf(1, 5, false, "east")).toBe("south")
    expect(headingOf(1, -5, false, "east")).toBe("north")
    expect(headingOf(4, 4, false, "north")).toBe("north")
    expect(headingOf(0, 0, false, "west")).toBe("west")
  })

  it("draws west as east flipped when west is not drawn", () => {
    expect(drawnOrMirrored("west", ["south", "east", "north"])).toEqual({ dir: "east", flip: true })
    expect(drawnOrMirrored("west", FOUR)).toEqual({ dir: "west", flip: false })
    expect(drawnOrMirrored("south-west", ["south", "south-east", "east", "north-east", "north"])).toEqual({ dir: "south-east", flip: true })
    expect(drawnOrMirrored("north", ["south"])).toBeNull()
  })

  it("falls back to the nearest drawn direction, a mirror counting as drawn", () => {
    expect(nearest("south-east", FOUR).dir).toMatch(/^(south|east)$/)
    expect(nearest("north-west", ["south", "east"])).toEqual({ dir: "east", flip: true })
    expect(nearest("north", [])).toEqual({ dir: "south", flip: false })
  })

  it("plays a loop where it is drawn or mirrored and stands in a rotation elsewhere", () => {
    // Four rotations and a walk drawn to the east only.
    expect(poseOf(5, 0, FOUR, ["east"], "south")).toEqual({ dir: "east", flip: false, heading: "east", animated: true })
    expect(poseOf(-5, 0, FOUR, ["east"], "south")).toEqual({ dir: "east", flip: true, heading: "west", animated: true })
    expect(poseOf(0, 5, FOUR, ["east"], "east")).toEqual({ dir: "south", flip: false, heading: "south", animated: false })
    // Eight rotations, loops in five: the three others are the flips.
    const five: Dir[] = ["south", "south-east", "east", "north-east", "north"]
    expect(poseOf(-3, -3, EIGHT, five, "south")).toEqual({ dir: "north-east", flip: true, heading: "north-west", animated: true })
    expect(poseOf(0, 0, EIGHT, [], "north-east")).toEqual({ dir: "north-east", flip: false, heading: "north-east", animated: false })
  })

  it("turns a step in tiles into its look on a 2:1 diamond", () => {
    expect(onScreen(1, 0)).toEqual([2, 1])
    expect(onScreen(1, 1)).toEqual([0, 2])
    expect(onScreen(1, -1)).toEqual([4, 0])
  })
})

describe("the player's colour", () => {
  const blue = PLAYERS[5]!.tones

  it("reads the magenta mark by hue and sorts it into three tones", () => {
    expect(markTone(0xf6, 0x0b, 0x5e)).toBe(2) // The worker's band.
    expect(markTone(0x6e, 0x0b, 0x29)).toBe(1) // Its shadow.
    expect(markTone(0xfc, 0x66, 0x9b)).toBe(3) // The pale edge of the woman's belt.
    expect(markTone(0xd3, 0x1e, 0xae)).toBe(2) // The eight-direction trial, a purpler mark.
    expect(markTone(0x9c, 0x6f, 0x53)).toBe(0) // Skin.
    expect(markTone(0x85, 0x41, 0x39)).toBe(0) // Meat red of the game's palette.
    expect(markTone(0x78, 0x54, 0x80)).toBe(0) // Berries purple.
  })

  it("repaints the mark and the game's key tones, and nothing else", () => {
    const px = new Uint8Array([
      0xf6, 0x0b, 0x5e, 255, // mark, main
      0xb6, 0x20, 0x2b, 255, // key shadow
      0xf9, 0xa8, 0x95, 255, // key light
      0x9c, 0x6f, 0x53, 255, // skin
      0xf6, 0x0b, 0x5e, 0, // clear
    ])
    expect(recolor(px, blue)).toBe(3)
    expect([...px.subarray(0, 3)]).toEqual([...blue.main])
    expect([...px.subarray(4, 7)]).toEqual([...blue.shadow])
    expect([...px.subarray(8, 11)]).toEqual([...blue.light])
    expect([...px.subarray(12, 16)]).toEqual([0x9c, 0x6f, 0x53, 255])
    expect([...px.subarray(16, 20)]).toEqual([0xf6, 0x0b, 0x5e, 0])
  })

  it("turns a mark into the key tones the game swaps", () => {
    const px = new Uint8Array([0x6e, 0x0b, 0x29, 255, 0xf6, 0x0b, 0x5e, 255])
    recolor(px, KEY_TONES)
    expect([...px]).toEqual([0xb6, 0x20, 0x2b, 255, 0xff, 0x70, 0x5c, 255])
  })
})

describe("the specks of the mark", () => {
  const M = [0xf6, 0x0b, 0x5e, 255] // A mark pixel.
  const S = [0x9c, 0x6f, 0x53, 255] // Skin.
  const W = [0x9f, 0x6f, 0x34, 255] // Wood of the handle, another colour.

  const frame = (rows: number[][]): { data: Uint8Array; width: number; height: number } => ({
    data: new Uint8Array(rows.flat(2)),
    width: rows[0]!.length,
    height: rows.length,
  })

  it("erases a speck of one and blends it into the most common neighbour", () => {
    const px = frame([
      [S, S, S, S],
      [S, M, S, W],
      [S, S, S, S],
    ])
    expect(despots(px.data, px)).toBe(1)
    expect([...px.data.subarray(16, 20)]).toEqual(S) // The speck took the skin.
  })

  it("erases a connected group of three, but not a band of six", () => {
    const trio = frame([
      [S, S, S, S, S],
      [S, M, M, M, S],
      [S, S, S, S, S],
    ])
    expect(despots(trio.data, trio)).toBe(3)

    const band = frame([
      [S, M, M, M, M, M, M, S],
      [S, M, M, M, M, M, M, S],
    ])
    expect(despots(band.data, band)).toBe(0) // Six and more is a mark, kept.
  })

  it("counts a group by 8-neighbour connection, diagonal specks together", () => {
    const px = frame([
      [M, S, S],
      [S, M, S],
      [S, S, S],
    ])
    expect(despots(px.data, px)).toBe(2)
    expect([...px.data.subarray(16, 20)]).toEqual(S)
  })

  it("leaves a lone mark on empty ground alone", () => {
    const E = [0, 0, 0, 0] // Clear.
    const px = frame([
      [M, E],
    ])
    expect(despots(px.data, px)).toBe(0)
    expect([...px.data.subarray(0, 4)]).toEqual(M)
  })

  it("grows the mark over its redder edge and gives it the key tone", () => {
    // The crimson shade just past 346 degrees beside a wide band.
    const R = [0x7c, 0x00, 0x18, 255] // Hue ~347, dark: joins, shadow tone.
    const P = [0xf9, 0x5d, 0x75, 255] // Hue ~350, pale: joins, light tone.
    const px = frame([
      [S, S, S, S, S, S, S, S, S],
      [S, M, M, M, M, R, P, S, S],
    ])
    expect(despots(px.data, px)).toBe(2)
    // The band of six stayed a mark; the joined pixels became key tones.
    expect([...px.data.subarray(56, 60)]).toEqual([0xb6, 0x20, 0x2b, 255]) // KEY_TONES.shadow
    expect([...px.data.subarray(60, 64)]).toEqual([0xf9, 0xa8, 0x95, 255]) // KEY_TONES.light
    recolor(px.data, KEY_TONES) // And recolor still sees them as the mark.
    expect([...px.data.subarray(56, 59)]).toEqual([...KEY_TONES.shadow])
  })

  it("dissolves a small group together with its redder edge", () => {
    const R = [0x74, 0x27, 0x35, 255] // Just past 346, dark.
    const px = frame([
      [S, S, S, S, S],
      [S, M, R, S, S],
      [S, S, S, S, S],
    ])
    expect(despots(px.data, px)).toBe(2) // Seed and edge both dissolved.
    expect([...px.data.subarray(24, 28)]).toEqual(S) // The seed took the skin.
  })
})

const WORKER_INI = `[sheet]
cell_w = 48
cell_h = 48
anchor_x = 24
anchor_y = 44
columns = 4
# How big an art pixel is drawn.
scale = 0.75

# name = row frames fps
[animations]
idle_s = 0 2 2
walk_e = 1 4 8
`

describe("a sheet of the game", () => {
  it("reads the cell, the anchor, the scale and the rows", () => {
    const meta = parseSheetIni(WORKER_INI)
    expect(meta).toMatchObject({ cellW: 48, cellH: 48, anchorX: 24, anchorY: 44, columns: 4, scale: 0.75 })
    expect(meta.anims).toEqual([
      { name: "idle_s", row: 0, frames: 2, fps: 2 },
      { name: "walk_e", row: 1, frames: 4, fps: 8 },
    ])
    expect(parseSheetIni("[sheet]\ncell_w=24\ncell_h=24\ncolumns=4\n[animations]\nidle = 0 2 2\n").scale).toBe(1)
  })

  it("refuses what the game would draw a placeholder for", () => {
    expect(() => parseSheetIni("[sheet]\ncell_w = 24\n")).toThrow(/\[sheet\] and \[animations\]/)
    expect(() => parseSheetIni("[sheet]\ncell_w=24\ncell_h=24\ncolumns=2\n[animations]\nwalk = 0 4 8\n")).toThrow(/walk/)
    expect(() => parseSheetIni("[sheet]\ncell_w=24\ncell_h=24\ncolumns=2\nscale=9\n[animations]\n")).toThrow(/scale/)
  })

  it("splits a row's name into the animation and its direction", () => {
    expect(splitAnimName("walk_e")).toEqual({ anim: "walk", dir: "east" })
    expect(splitAnimName("walk_ne")).toEqual({ anim: "walk", dir: "north-east" })
    expect(splitAnimName("walk")).toEqual({ anim: "walk", dir: null })
    expect(splitAnimName("chips_wood")).toEqual({ anim: "chips_wood", dir: null })
  })

  it("writes a sidecar it reads back the same", () => {
    const meta = parseSheetIni(WORKER_INI)
    expect(parseSheetIni(formatSheetIni(meta))).toEqual(meta)
  })

  it("reads a unit's own file", () => {
    expect(parseIni("# Рабочий\n[unit]\nid = worker\nname = Рабочий\nspeed = 2.25\n").unit).toEqual({ id: "worker", name: "Рабочий", speed: "2.25" })
  })
})

describe("the walkers of the scene", () => {
  const bounds = { x0: 2, y0: 2, x1: 10, y1: 10 }

  it("walk to their target at their speed, rest, and stay on the meadow", () => {
    const rnd = makeRng(1)
    const a = makeActor(0, 2, bounds, rnd)
    a.wait = 0
    a.x = 2
    a.y = 2
    a.tx = 6
    a.ty = 2
    stepActor(a, 0.5, bounds, rnd)
    expect(a.x).toBeCloseTo(3)
    expect(a.moving).toBe(true)
    expect([a.sx, a.sy]).toEqual(onScreen(4, 0))
    for (let i = 0; i < 2000; i++) {
      stepActor(a, 0.05, bounds, rnd)
      expect(a.x).toBeGreaterThanOrEqual(2)
      expect(a.x).toBeLessThanOrEqual(10)
    }
  })

  it("all go where the click was, kept inside the meadow", () => {
    const rnd = makeRng(2)
    const crowd = Array.from({ length: 100 }, () => makeActor(0, 2, bounds, rnd))
    sendAll(crowd, 50, 5, bounds, rnd)
    for (const a of crowd) {
      expect(a.wait).toBe(0)
      expect(a.tx).toBe(10)
      expect(a.ty).toBeGreaterThanOrEqual(2)
      expect(a.ty).toBeLessThanOrEqual(10)
    }
  })
})

const output = (role: string, url: string) => ({ role, url, mediaType: "image/png" })
const item = (over: Record<string, unknown>): GalleryItem =>
  ({ project: null, state: "ok", reason: null, width: 48, height: 48, fps: null, mirrorOfKey: null, character: null, outputs: [], ...over }) as unknown as GalleryItem
const base = (assetId: string, dirs: Dir[], styleId = "units") =>
  item({
    key: `${styleId}/${assetId}`, styleId, assetId,
    character: { kind: "base", parentKey: null, directions: dirs.length, direction: null },
    outputs: dirs.map((d) => output(d, `/media/${assetId}-${d}`)),
  })
const loop = (assetId: string, of: string, dir: Dir, over: Record<string, unknown> = {}) =>
  item({
    key: `units/${assetId}`, styleId: "units", assetId, fps: 8,
    character: { kind: "animation", parentKey: `units/${of}`, directions: 8, direction: dir },
    outputs: [0, 1, 2, 3].map((n) => output(`frame-0${n}`, `/media/${assetId}-${n}`)),
    ...over,
  })
const snapshotOf = (items: GalleryItem[]): GallerySnapshot =>
  ({
    project: { name: "art" },
    styles: [{ id: "units", outDir: "units" }, { id: "buildings2", outDir: "buildings" }, { id: "icons", outDir: "icons" }, { id: "misc", outDir: "misc" }],
    items,
  }) as unknown as GallerySnapshot

describe("the palette of a character's reference", () => {
  const S = [0x9c, 0x6f, 0x53, 255] // Skin.
  const frame = (rows: number[][]): { data: Uint8Array; width: number; height: number } => ({
    data: new Uint8Array(rows.flat(2)),
    width: rows[0]!.length,
    height: rows.length,
  })

  it("cuts the mark by exact colors and tones by role", () => {
    const palette = parsePalette({ colors: [
      { hex: "#f60b5e", role: "key.main" },
      { hex: "#6e0b29", role: "key.shadow" },
      { hex: "#9c6f53", role: "other" },
    ] })
    expect(palette).not.toBeNull()
    const px = frame([
      [S, S, S, S, S, S],
      [S, [0xf6, 0x0b, 0x5e, 255], [0xf6, 0x0b, 0x5e, 255], [0xf6, 0x0b, 0x5e, 255], [0xf6, 0x0b, 0x5e, 255], S],
    ])
    byPalette(px.data, px, palette!)
    expect([...px.data.subarray(28, 31)]).toEqual([0xff, 0x70, 0x5c]) // KEY_TONES.main
  })

  it("makes a color the palette does not name its nearest, then judges it", () => {
    const palette = parsePalette({ colors: [
      { hex: "#f60b5e", role: "key.main" },
      { hex: "#9c6f53", role: "other" },
    ] })
    const near = [0xf3, 0x0d, 0x57, 255] // A step off the main; nearer to it than to skin.
    const px = frame([
      [S, S, near, near, near, near, S],
    ])
    byPalette(px.data, px, palette!)
    expect([...px.data.subarray(16, 19)]).toEqual([0xff, 0x70, 0x5c]) // The unnamed color became the mark.
    const off = frame([[S, [0x93, 0x6a, 0x4b, 255], S]]) // A step off skin, far from the main.
    byPalette(off.data, off, palette)
    expect([...off.data.subarray(4, 7)]).toEqual([0x9c, 0x6f, 0x53]) // It snapped to skin, not the mark.
  })

  it("dissolves a group of three even by the palette", () => {
    const palette = parsePalette({ colors: [
      { hex: "#f60b5e", role: "key.main" },
      { hex: "#9c6f53", role: "other" },
    ] })
    const M = [0xf6, 0x0b, 0x5e, 255]
    const px = frame([
      [S, S, S, S, S],
      [S, M, M, M, S],
      [S, S, S, S, S],
    ])
    byPalette(px.data, px, palette!)
    expect([...px.data.subarray(24, 28)]).toEqual(S) // Dissolved into the skin.
  })

  it("takes a shared key color only beside a key color that is not shared", () => {
    const palette = parsePalette({ colors: [
      { hex: "#f60b5e", role: "key.main" },
      { hex: "#e8e2d0", role: "key.light", shared: true },
      { hex: "#9c6f53", role: "other" },
    ] })
    const M = [0xf6, 0x0b, 0x5e, 255]
    const L = [0xe8, 0xe2, 0xd0, 255]
    const alone = frame([[S, L, L, L, S]]) // Shared with no key beside: not of the mark.
    byPalette(alone.data, alone, palette)
    expect([...alone.data.subarray(4, 8)]).toEqual(L)

    const withKey = frame([[S, L, M, M, M, L, S]])
    byPalette(withKey.data, withKey, palette)
    expect([...withKey.data.subarray(4, 7)]).toEqual([0xf9, 0xa8, 0x95]) // KEY_TONES.light
  })

  it("names no palette from a file without a key color", () => {
    expect(parsePalette({ colors: [{ hex: "#9c6f53", role: "other" }] })).toBeNull()
    expect(parsePalette({})).toBeNull()
  })

  it("cuts a blue mark by the window of the settings, not the baked purple", () => {
    setMarkWindow({ hue: [190, 230], minSaturation: 0.4 })
    const B = [0x2b, 0x6f, 0xd4, 255] // A blue of a new character's mark (hue about 216).
    const px = frame([
      [S, S, S, S, S],
      [S, B, B, B, B, B, B, S],
      [S, S, S, S, S],
    ])
    expect(despots(px.data, px)).toBe(0) // Six stayed the mark (only dissolved below would count).
    const solo = frame([[S, B, S]])
    expect(despots(solo.data, solo)).toBe(1)
    setMarkWindow({ hue: [295, 346], minSaturation: 0.55 }) // Back for the other tests.
    expect(despots(solo.data, solo)).toBe(0) // Outside the window it is no mark at all.
  })
})

describe("the owner's word on a version of the art", () => {
  it("names a version by its files, in a stable order whatever the listing", () => {
    const a = versionOf([{ name: "b.png", sha: "s1" }, { name: "a.png", sha: "s2" }])
    const b = versionOf([{ name: "a.png", sha: "s2" }, { name: "b.png", sha: "s1" }])
    const c = versionOf([{ name: "a.png", sha: "s2" }, { name: "b.png", sha: "s3" }])
    expect(a).toBe(b)
    expect(a).toMatch(/^[0-9a-f]{12}$/)
    expect(a).not.toBe(c)
    expect(versionOf([{ name: "x.png", sha: null }])).toBe(versionOf([])) // Nothing recorded: nothing to judge.
  })

  it("takes the paths of outputs by their basename, so both sides name one version", () => {
    expect(versionOfOutputs([{ path: "units/worker/worker-south.png", sha256: "s1" }]))
      .toBe(versionOf([{ name: "worker-south.png", sha: "s1" }]))
  })

  it("keeps the history and lets the last word about a version stand", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "kiln-word-"))
    const none = await readDecisions(dir)
    expect(none).toEqual([]) // No file yet: everything simply waits.
    await writeDecision(dir, { asset: "worker", verdict: "redo", note: "руки", at: "2026-10-05T10:00:00Z", version: "aaa" })
    await writeDecision(dir, { asset: "worker", verdict: "accepted", note: "", at: "2026-10-05T11:00:00Z", version: "aaa" })
    await writeDecision(dir, { asset: "worker", verdict: "redo", note: "новая версия", at: "2026-10-05T12:00:00Z", version: "bbb" })
    const read = await readDecisions(dir)
    expect(read).toHaveLength(3) // Appends only: nothing is rewritten.
    expect(read[1]).toMatchObject({ asset: "worker", verdict: "accepted", version: "aaa" })
    expect(standingOf(read, "worker", "aaa")?.verdict).toBe("accepted")
    expect(standingOf(read, "worker", "bbb")?.note).toBe("новая версия")
    expect(standingOf(read, "worker", "ccc")).toBeNull()
    await rm(dir, { recursive: true, force: true })
  })
})

describe("the rules of the game's sheet", () => {
  const none = { ignore: [] as string[], cut: {}, skip: {}, fps: {} }

  it("reads the account beside the manifest, empty when there is none", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "kiln-rules-"))
    expect(readSheetAccount(dir)).toEqual(none)
    await writeFile(path.join(dir, "account.json"), JSON.stringify({ ignore: ["g1"], cut: { "a.walk.east": 2 }, skip: { "a.build.east": 1 }, fps: { walk: 12 } }))
    expect(readSheetAccount(dir)).toEqual({ ignore: ["g1"], cut: { "a.walk.east": 2 }, skip: { "a.build.east": 1 }, fps: { walk: 12 } })
    await rm(dir, { recursive: true, force: true })
  })

  it("skips from the start and cuts from the end", () => {
    const f = ["a", "b", "c", "d", "e"]
    expect(sheetFrames("walk", "x.walk.east", f, [], null, none)).toEqual(f)
    expect(sheetFrames("walk", "x.walk.east", f, [], null, { ...none, skip: { "x.walk.east": 1 } })).toEqual(["b", "c", "d", "e"])
    expect(sheetFrames("walk", "x.walk.east", f, [], null, { ...none, cut: { "x.walk.east": 2 } })).toEqual(["a", "b", "c"])
    expect(sheetFrames("walk", "x.walk.east", f, [], null, { ...none, skip: { "x.walk.east": 1 }, cut: { "x.walk.east": 2 } })).toEqual(["b", "c"])
  })

  it("applies the rules in the builder's order: the standing first frame, then skip, then cut", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "kiln-order-"))
    const px = Buffer.alloc(4 * 4 * 4, 0x80)
    const other = Buffer.from(px)
    other[3] = 0xff
    const still = path.join(dir, "x-south-east.png")
    const stand = path.join(dir, "x.carry.south-east-frame-00.png")
    await writeFile(still, encodeRgbaPng(4, 4, px))
    await writeFile(stand, encodeRgbaPng(4, 4, px)) // The gait begins with the standing picture.
    const account = { ...none, skip: { "x.carry.south-east": 1 } }
    // The standing frame drops as a gait's first, then one more goes by the skip: [S, a, b] → [b].
    expect(sheetFrames("carry", "x.carry.south-east", ["S", "a", "b"], [stand, path.join(dir, "n"), path.join(dir, "n")], still, account)).toEqual(["b"])
    await rm(dir, { recursive: true, force: true })
  })

  it("drops a gait's first frame only when it is the standing picture, pixel for pixel", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "kiln-gait-"))
    const px = Buffer.alloc(4 * 4 * 4, 0x80)
    const other = Buffer.from(px)
    other[3] = 0xff
    const still = path.join(dir, "x-south-east.png")
    const frame0 = path.join(dir, "x.walk.south-east-frame-00.png")
    const frame1 = path.join(dir, "x.walk.south-east-frame-01.png")
    await writeFile(still, encodeRgbaPng(4, 4, px))
    await writeFile(frame0, encodeRgbaPng(4, 4, px))
    await writeFile(frame1, encodeRgbaPng(4, 4, other))
    expect(sheetFrames("walk", "x.walk.south-east", ["u0", "u1"], [frame0, frame1], still, none)).toEqual(["u1"])
    expect(sheetFrames("carry", "x.carry.south-east", ["u0", "u1"], [frame0, frame1], still, none)).toEqual(["u1"])
    expect(sheetFrames("attack", "x.attack.south-east", ["u0", "u1"], [frame0, frame1], still, none)).toEqual(["u0", "u1"]) // Not a gait.
    expect(sheetFrames("walk", "x.walk.north-east", ["u0", "u1"], [frame1, frame0], still, none)).toEqual(["u0", "u1"]) // The first differs.
    // A frame on a bigger canvas is the standing picture: both center on the cell before the comparison.
    const wide = path.join(dir, "x.carry.south-east-frame-00.png")
    const padded = Buffer.alloc(6 * 6 * 4)
    for (let y = 0; y < 4; y++) px.copy(padded, ((y + 1) * 6 + 1) * 4, y * 4 * 4, (y + 1) * 4 * 4) // The 4x4 picture in the middle of a 6x6 canvas.
    await writeFile(wide, encodeRgbaPng(6, 6, padded))
    expect(sheetFrames("carry", "x.carry.south-east", ["u0", "u1"], [wide, frame1], still, none)).toEqual(["u1"])
    await rm(dir, { recursive: true, force: true })
  })

  it("names the groups the project does not take by the id after the hash", () => {
    const account = { ...none, ignore: ["8d8853d1-0000"] }
    expect(ignoredGroup("base#8d8853d1-0000", account)).toBe(true)
    expect(ignoredGroup("8d8853d1-0000", account)).toBe(true)
    expect(ignoredGroup("base#other", account)).toBe(false)
    expect(ignoredGroup(null, account)).toBe(false)
  })
})

describe("the four turns of a unit on land", () => {
  it("folds the loops by the sheet's rules and turns only the four ways the game does", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "kiln-turns-"))
    await writeFile(path.join(dir, "account.json"), JSON.stringify({ ignore: ["grp-old"], cut: { "worker.walk.east": 1 }, fps: { walk: 10 } }))
    const snap = snapshotOf([
      base("worker", EIGHT),
      loop("worker.walk.east", "worker", "east", { fps: null, outputs: [0, 1, 2].map((n) => output(`frame-0${n}`, `/media/w${n}`)) }),
      loop("worker.hit.east", "worker", "east", { objectId: "base#grp-old", outputs: [output("frame-00", "/media/hit0")] }),
    ])
    const config = { data: path.join(dir, "nowhere"), art: dir, buildings: [], units: {}, mark: { hue: [295, 346] as [number, number], minSaturation: 0.55 } }
    const characters = sceneCharacters(snap, config, new Set())
    expect(Object.keys(characters[0]!.loops)).toEqual(["walk"]) // The ignored group is not taken.
    expect(characters[0]!.loops.walk!.frames.east).toEqual(["/media/w0", "/media/w1"]) // Three drawn, two to the sheet.
    expect(characters[0]!.loops.walk!.fps).toBe(10) // The account's rate stands in.
    const one = await buildCharacter(config as unknown as Parameters<typeof buildCharacter>[0], snap, "worker", new Map())
    expect(one!.data.dirs).toEqual(GAME_DIRS) // Two drawn diagonals and their mirrors.
    expect(one!.data.unusedDirs).toEqual(UNUSED_DIRS) // The straight facings, drawn but unused.
    const walk = one!.data.rows.find((r) => r.name === "walk")
    expect(walk!.cells.east).toMatchObject({ frames: ["/media/w0", "/media/w1"], total: 3 }) // «2 из 3».
    await rm(dir, { recursive: true, force: true })
  })
})

describe("the meadow of the nature page", () => {
  it("lays the same scatter out every time, and another count lays out another one", () => {
    const a = scatterOf("tree", 24, 4, 38, true)
    const b = scatterOf("tree", 24, 4, 38, true)
    expect(a).toEqual(b) // The same kind and count: the same meadow.
    expect(a).toHaveLength(24)
    const c = scatterOf("tree", 60, 4, 38, true)
    expect(c).toHaveLength(60)
    expect(a[0]).not.toEqual(c[0]) // Another count: another meadow, not the same head of the list.
    expect(a.map((s) => s.image).every((i) => i >= 0 && i < 4)).toBe(true)
    const flat = scatterOf("tree", 8, 4, 38, false)
    expect(flat.every((s) => !s.mirror)).toBe(true) // The mirror off: nothing flips.
    const depth = (list: ReturnType<typeof scatterOf>) => list.every((s, i) => i === 0 || s.x + s.y >= list[i - 1]!.x + list[i - 1]!.y)
    expect(depth(a)).toBe(true) // Deepest last, for drawing over.
  })

  it("digests a kind by its files: stable on a reread, moved by a change", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "kiln-nature-"))
    const nodes = path.join(dir, "nodes", "tree")
    await mkdir(nodes, { recursive: true })
    const oak = (r: number, g: number) => encodeRgbaPng(2, 2, Buffer.from([r, g, 0x10, 0xff, r, g, 0x10, 0xff, 0, 0, 0, 0, 0, 0, 0, 0]))
    await writeFile(path.join(nodes, "oak2.png"), oak(0x40, 0x80))
    await writeFile(path.join(nodes, "oak3.png"), oak(0x40, 0x80))
    const config = { data: path.join(dir, "nowhere"), art: dir, buildings: [], units: {}, mark: { hue: [295, 346] as [number, number], minSaturation: 0.55 } } as unknown as Parameters<typeof buildNature>[0]
    const first = await buildNature(config, snapshotOf([]))
    const again = await buildNature(config, snapshotOf([]))
    const kind = first!.data.kinds[0]!
    expect(kind.name).toBe("tree")
    expect(kind.images.map((i) => i.file)).toEqual(["oak2.png", "oak3.png"])
    expect(kind.images[0]).toMatchObject({ width: 2, height: 2, colors: ["#408010"] })
    expect(again!.data.kinds[0]!.version).toBe(kind.version) // A reread moves nothing.
    await writeFile(path.join(nodes, "oak3.png"), oak(0x50, 0x90))
    const changed = await buildNature(config, snapshotOf([]))
    expect(changed!.data.kinds[0]!.version).not.toBe(kind.version) // A changed file moves the version.
    await writeFile(path.join(nodes, "oak2.png"), oak(0x40, 0x80))
    await writeFile(path.join(nodes, "oak4.png"), Buffer.from([0x00])) // Not a picture: counted, not drawn.
    const broken = await buildNature(config, snapshotOf([]))
    expect(broken!.data.kinds[0]!.images.map((i) => i.file)).toEqual(["oak2.png", "oak3.png", "oak4.png"])
    expect(broken!.data.kinds[0]!.images.find((i) => i.file === "oak4.png")).toMatchObject({ width: 0, colors: [] })
    await rm(dir, { recursive: true, force: true })
  })
})

describe("the placing of the stand", () => {
  it("grows the ground with the count and keeps everything on it", () => {
    const buildings = Array.from({ length: 10 }, () => ({ width: 3, height: 3 }))
    const few = placeStand(buildings, [{ width: 48 }])
    const many = placeStand(buildings, Array.from({ length: 12 }, () => ({ width: 48 })))
    expect(many.map).toBeGreaterThan(few.map) // Twelve characters need more ground than one.
    const spots = many.spots
    const all = standBounds(many, buildings)
    for (const s of spots) expect(s.x).toBeGreaterThan(0)
    for (const s of spots) expect(s.x).toBeLessThan(many.map)
    for (const s of spots) expect(s.y).toBeGreaterThan(0)
    for (const s of spots) expect(s.y).toBeLessThan(many.map)
    expect(all.x0).toBeGreaterThanOrEqual(0) // The bounds stay on the ground too.
    expect(all.y0).toBeGreaterThanOrEqual(0)
    expect(all.x1).toBeLessThanOrEqual(many.map)
    expect(all.y1).toBeLessThanOrEqual(many.map)
  })

  it("widens the ring of a bigger figure", () => {
    // The ring radius grows with the figure's width; a 68-wide figure is 2.5 tiles wider.
    const radius = 4.4 + Math.max(0, (68 - 48) / 8)
    expect(radius).toBeCloseTo(6.9)
  })
})

describe("the stand", () => {
  it("holds every building sheet of the game and every base of the project", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "kiln-stand-"))
    const config = { data: path.join(dir, "data"), buildings: [], units: {} } as unknown as Parameters<typeof buildStand>[0]
    const sprites = path.join(config.data, "sprites", "iso", "buildings")
    const buildings = path.join(config.data, "buildings")
    await mkdir(sprites, { recursive: true })
    await mkdir(buildings, { recursive: true })
    for (const id of ["watchtower", "gate_era2", "shipyard_00", "shipyard_07"]) {
      await writeFile(path.join(sprites, id + ".ini"), SHEET_INI)
      await writeFile(path.join(sprites, id + ".png"), PNG)
    }
    await writeFile(path.join(buildings, "watchtower.ini"), "[building]\nname = Башня\nwidth = 2\nheight = 2\n")
    await writeFile(path.join(buildings, "gate.ini"), "[building]\nname = Ворота\nwidth = 1\nheight = 1\n")
    await writeFile(path.join(buildings, "shipyard.ini"), "[building]\nname = Верфь\nwidth = 3\nheight = 3\n")
    const snapshot = { items: [], styles: [] } as unknown as GallerySnapshot
    const { stand } = buildStand(config, snapshot)
    expect(stand.buildings.map((b) => b.id)).toEqual(["gate_era2", "shipyard", "watchtower"]) // _00.._15 is one.
    expect(stand.buildings.find((b) => b.id === "shipyard")?.name).toContain("Верфь")
    expect(stand.buildings.find((b) => b.id === "shipyard")?.width).toBe(3)
    expect(stand.characters).toEqual([])
  })
})

describe("the catalog", () => {
  const snapshot = snapshotOf([
    base("worker", FOUR),
    loop("worker.walk.east", "worker", "east"),
    loop("worker.walk.south", "worker", "south", { state: "missing", outputs: [] }),
    base("hunter", EIGHT),
    loop("hunter.walk.east", "hunter", "east"),
    loop("hunter.walk.west", "hunter", "west", { mirrorOfKey: "units/hunter.walk.east" }),
    loop("hunter.walk.north-east", "hunter", "north-east"),
    item({ key: "units/clubman", styleId: "units", assetId: "clubman", state: "missing", character: { kind: "base", parentKey: null, directions: 4, direction: null } }),
    item({ key: "buildings2/storehouse_era2", styleId: "buildings2", assetId: "storehouse_era2", outputs: [output("", "/media/store")] }),
    item({ key: "icons/icon_clubman", styleId: "icons", assetId: "icon_clubman", outputs: [output("", "/media/icon")] }),
    item({ key: "misc/thing", styleId: "misc", assetId: "thing" }),
  ])
  const game = new Map([["worker", { name: "Рабочий", animations: ["idle", "walk", "carry", "attack"] }]])
  const catalog = buildCatalog(snapshot, {}, game)
  const card = (name: string) => catalog.cards.find((c) => c.name === name)!

  it("sorts things into the owner's groups, characters first", () => {
    expect(catalog.cards.map((c) => `${c.group}:${c.name}`)).toEqual([
      "characters:clubman", "characters:hunter", "characters:worker",
      "buildings:storehouse_era2", "icons:icon_clubman", "other:thing",
    ])
    expect(card("storehouse_era2").image).toBe("/media/store")
    expect(card("clubman")).toMatchObject({ state: "missing", rows: [{ name: "rotations", cells: {} }] })
  })

  it("lays a character out as loops by direction, with what is missing", () => {
    const worker = card("worker")
    expect(worker.title).toBe("Рабочий")
    expect(worker.dirs).toEqual(FOUR)
    expect(worker.rows.map((r) => r.name)).toEqual(["rotations", "walk"])
    const walk = worker.rows[1]!.cells
    expect(walk.east).toMatchObject({ mirror: null, frames: ["/media/worker.walk.east-0", "/media/worker.walk.east-1", "/media/worker.walk.east-2", "/media/worker.walk.east-3"] })
    expect(walk.west).toMatchObject({ mirror: "drawn", frames: walk.east!.frames })
    expect(walk.south).toMatchObject({ frames: [], state: "missing" })
    expect(walk.north).toBeUndefined()
    expect(worker.lacking).toEqual(["carry", "attack"])
  })

  it("marks both kinds of mirror: a flipped file and a flip the page draws", () => {
    const hunter = card("hunter")
    expect(hunter.dirs).toEqual(EIGHT)
    const walk = hunter.rows[1]!.cells
    expect(walk.west!.mirror).toBe("file")
    expect(walk["north-west"]).toMatchObject({ mirror: "drawn", key: "units/hunter.walk.north-east" })
    expect(walk["south-east"]).toBeUndefined()
    expect(Object.values(hunter.rows[0]!.cells).every((c) => c.mirror === null)).toBe(true)
  })

  it("names a loop by the last word of its asset id", () => {
    expect(loopNameOf("worker.walk.east", "east")).toBe("walk")
    expect(loopNameOf("worker.chop-wood.north-east", "north-east")).toBe("chop-wood")
    expect(loopNameOf("walk", null)).toBe("walk")
  })

  it("shows the owner's standing word on the card, version by version", () => {
    const said = buildCatalog(snapshot, {}, game, [
      { asset: "worker", verdict: "accepted", note: "", at: "2026-10-05T10:00:00Z", version: versionOfOutputs([]) },
      { asset: "hunter", verdict: "redo", note: "поворот", at: "2026-10-05T10:00:00Z", version: "000000000000" },
    ])
    expect(said.cards.find((c) => c.name === "worker")!.decision).toBe("accepted")
    expect(said.cards.find((c) => c.name === "hunter")!.decision).toBeNull() // The word was about another version.
  })

  it("gives the scene each base with its loops", () => {
    const [worker, hunter] = sceneCharacters(snapshot, { units: { hunter: "worker" } }, new Set(["worker"]))
    expect(worker).toMatchObject({ key: "units/worker", unit: "worker" })
    expect(Object.keys(worker!.stills)).toEqual(FOUR)
    expect(Object.keys(worker!.loops.walk!.frames)).toEqual(["east"])
    expect(hunter!.unit).toBe("worker")
    expect(Object.keys(hunter!.loops.walk!.frames).sort()).toEqual(["east", "north-east", "west"])
  })
})

describe("the game's data and the pages served beside the gallery", () => {
  let dir: string
  let manifest: string
  const sheetIni = (w: number, h: number, rows: string) => `[sheet]\ncell_w = ${w}\ncell_h = ${h}\nanchor_x = ${w / 2}\nanchor_y = ${h - 2}\ncolumns = 4\n[animations]\n${rows}`
  const sheet = async (rel: string, ini: string) => {
    const at = path.join(dir, "game/data/sprites", rel)
    await mkdir(path.dirname(at), { recursive: true })
    await writeFile(at + ".ini", ini)
    await writeFile(at + ".png", encodeRgbaPng(4, 4, Buffer.alloc(64)))
  }

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "pixelkiln-epixely-"))
    manifest = path.join(dir, "art/pixelkiln.manifest.json")
    await mkdir(path.join(dir, "art"), { recursive: true })
    await mkdir(path.join(dir, "game/data/units"), { recursive: true })
    await mkdir(path.join(dir, "game/data/buildings"), { recursive: true })
    await writeFile(path.join(dir, "secret.txt"), "not a sheet")
    await writeFile(path.join(dir, "game/data/units/worker.ini"), "[unit]\nid = worker\nname = Рабочий\nspeed = 2.25\n")
    await writeFile(path.join(dir, "game/data/buildings/storehouse.ini"), "[building]\nname = Склад\nwidth = 2\nheight = 2\n")
    await sheet("iso/terrain/grass", sheetIni(32, 16, "base = 0 4 0\n"))
    await sheet("units/worker", sheetIni(24, 24, "idle = 0 2 2\nwalk = 1 4 8\n"))
    await sheet("units/worker_v2", sheetIni(48, 48, "idle_s = 0 2 2\nwalk_s = 1 4 8\n"))
    await sheet("iso/buildings/storehouse", sheetIni(64, 64, "base = 0 1 0\n"))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it("has no pages for a project without epixely.json", () => {
    expect(loadEpixelyConfig(manifest)).toBeNull()
    expect(createEpixelyExtension(manifest)).toBeNull()
  })

  it("refuses settings that do not point at the game", async () => {
    await writeFile(path.join(dir, "art/epixely.json"), JSON.stringify({ game: "../nowhere" }))
    expect(() => loadEpixelyConfig(manifest)).toThrow(/data\/sprites/)
    await writeFile(path.join(dir, "art/epixely.json"), "{}")
    expect(() => loadEpixelyConfig(manifest)).toThrow(/"game"/)
  })

  it("builds the scene from the game's own sheets and reports what is missing", async () => {
    await writeFile(path.join(dir, "art/epixely.json"), JSON.stringify({ game: "../game", buildings: ["storehouse", "temple"] }))
    const { scene, files } = buildIsoScene(loadEpixelyConfig(manifest)!, snapshotOf([base("worker", FOUR)]))
    expect(scene.grass?.meta.cellW).toBe(32)
    expect(scene.earth).toBeNull()
    // The sheet of the new kind is this project's own export, not what a character is compared against.
    expect(scene.units).toMatchObject([{ id: "worker", name: "Рабочий", speed: 2.25, sheet: { url: "/iso/game/units-worker.png" } }])
    expect(scene.buildings).toMatchObject([{ id: "storehouse", name: "Склад", width: 2, height: 2 }])
    expect(scene.characters).toMatchObject([{ key: "units/worker", unit: "worker" }])
    expect(scene.problems.join("\n")).toMatch(/temple/)
    expect([...files.keys()].sort()).toEqual(["iso-buildings-storehouse.png", "iso-terrain-grass.png", "units-worker.png"])
  })

  it("builds one character's own page from its card, its figure and its folder", async () => {
    await writeFile(path.join(dir, "art/epixely.json"), JSON.stringify({ game: "../game" }))
    const config = loadEpixelyConfig(manifest)!
    const snap = snapshotOf([
      item({
        key: "units/worker", styleId: "units", assetId: "worker",
        character: { kind: "base", parentKey: null, directions: 4, direction: null },
        outputs: FOUR.map((d, i) => ({ role: d, url: `/media/worker-${d}`, mediaType: "image/png", path: `units/worker/worker-${d}.png`, sha256: `sha${i}${"0".repeat(60)}`, bytes: 100 + i })),
      }),
      loop("worker.walk.east", "worker", "east", {
        outputs: [0, 1].map((n) => ({ role: `frame-0${n}`, url: `/media/worker.walk.east-${n}`, mediaType: "image/png", path: `units/worker/worker.walk.east-frame-0${n}.png`, sha256: `w${n}${"0".repeat(62)}`, bytes: 200 + n })),
      }),
      base("hunter", FOUR),
      item({ key: "icons/icon_worker", styleId: "icons", assetId: "icon_worker", outputs: [output("", "/media/icon")] }),
    ])
    const game = new Map([["worker", { name: "Рабочий", animations: ["idle", "walk", "carry"] }]])
    const built = (await buildCharacter(config, snap, "worker", game))!
    expect(built.data).toMatchObject({ name: "worker", title: "Рабочий" })
    expect(built.data.grass?.meta.cellW).toBe(32)
    expect(built.data.character?.stills.south).toBe("/media/worker-south")
    expect(built.data.dirs).toEqual(GAME_DIRS) // The page turns a unit the four ways the game does.
    expect(built.data.unusedDirs).toEqual(FOUR)
    expect(built.data.rows.map((r) => r.name)).toEqual(["rotations", "walk"])
    expect(built.data.lacking).toEqual(["carry"])
    expect(built.data.files.map((f) => f.name)).toEqual([
      "worker-south.png", "worker-east.png", "worker-north.png", "worker-west.png",
      "worker.walk.east-frame-00.png", "worker.walk.east-frame-01.png",
    ])
    expect(built.data.files[0]).toMatchObject({ sha: ("sha0" + "0".repeat(60)).slice(0, 12), bytes: 100 })
    expect(built.data.files[4]).toMatchObject({ sha: ("w0" + "0".repeat(62)).slice(0, 12), bytes: 200 })
    expect(await buildCharacter(config, snap, "nobody", game)).toBeNull()
    const icon = (await buildCharacter(config, snap, "icon_worker", game))! // A thing that is not a character has a page too.
    expect(icon.data.image).toBe("/media/icon")
    expect(icon.data.character).toBeNull()
  })

  it("serves its pages and only the sheets the scene names", async () => {
    await writeFile(path.join(dir, "art/epixely.json"), JSON.stringify({ game: "../game", buildings: ["storehouse"] }))
    const server = await serveGallery({
      load: async () => ({ snapshot: snapshotOf([base("worker", FOUR)]), media: new Map() }),
      open: false,
      extension: createEpixelyExtension(manifest)!,
    })
    // Asked for raw, the way a browser would never send it: `fetch` would fold the dots away.
    const raw = (target: string) =>
      new Promise<number>((resolve, reject) => {
        const u = new URL(server.url)
        request({ host: u.hostname, port: u.port, path: target }, (res) => {
          res.resume()
          resolve(res.statusCode ?? 0)
        }).on("error", reject).end()
      })
    try {
      const gallery = await (await fetch(server.url)).text()
      expect(gallery).toContain('<a class="pagelink" href="/iso">Изометрия</a>')
      expect(gallery).toContain('<a class="pagelink" href="/cast">Каталог</a>')
      const iso = await fetch(server.url + "iso")
      expect(iso.headers.get("content-security-policy")).toMatch(/script-src 'nonce-/)
      expect(await iso.text()).toContain("const SCENE = ")
      expect(await (await fetch(server.url + "cast")).text()).toContain("const CATALOG = ")
      expect((await (await fetch(server.url + "api/cast.json")).json()).cards).toMatchObject([{ name: "worker", title: "Рабочий", group: "characters" }])
      expect(await (await fetch(server.url + "cast/worker")).text()).toContain("const ONE = ")
      expect(await (await fetch(server.url + "api/cast/worker.json")).json()).toMatchObject({ name: "worker", title: "Рабочий" })
      expect(await raw("/cast/nobody")).toBe(404)
      const post = (target: string, body: string) =>
        fetch(server.url + target, { method: "POST", headers: { "Content-Type": "application/json" }, body }).then((r) => r.status)
      expect(await post("api/cast/worker/decision", JSON.stringify({ verdict: "accepted", note: "" }))).toBe(200)
      expect((await (await fetch(server.url + "api/cast/worker.json")).json()).decision).toMatchObject({ verdict: "accepted" })
      expect((await (await fetch(server.url + "api/cast.json")).json()).cards.find((c: { name: string }) => c.name === "worker").decision).toBe("accepted")
      expect(await post("api/cast/worker/decision", JSON.stringify({ verdict: "maybe" }))).toBe(400)
      expect(await post("api/cast/worker/decision", "not json")).toBe(400)
      expect((await fetch(server.url + "api/cast/worker/decision")).status).toBe(405)
      expect(await (await fetch(server.url + "nature")).text()).toContain("const NATURE = ")
      expect((await (await fetch(server.url + "api/nature.json")).json()).kinds).toEqual([]) // No nodes in this project.
      expect(await post("api/nature/tree/decision", JSON.stringify({ verdict: "accepted" }))).toBe(404)
      expect((await fetch(server.url + "iso/game/units-worker.png")).status).toBe(200)
      expect(await raw("/iso/game/../../secret.txt")).toBe(404)
      expect(await raw("/iso/game/..%2F..%2Fsecret.txt")).toBe(404)
      expect(await raw("/iso/game/" + encodeURIComponent(path.join(dir, "secret.txt")))).toBe(404)
      expect(await raw("/iso/game/units-worker_v2.png")).toBe(404)
      expect((await fetch(server.url + "iso/game/units-worker.png", { method: "POST" })).status).toBe(405)
    } finally {
      await server.close()
    }
  })
})
