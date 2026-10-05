import type { Catalog, CatalogCard, CatalogCell, CatalogRow, Group } from "../catalog.ts"
import type { Dir } from "../facing.ts"

/**
 * The catalog page: the project's characters as cards (rotations, and a
 * table of loops by direction), buildings and icons as tiles, in groups,
 * with a search box and a filter by state. Loops play while the pointer is
 * over their card, so a page of hundreds stays still and quick.
 */
declare const CATALOG: Catalog

const GROUP_TITLE: Record<Group, string> = { characters: "Персонажи", buildings: "Здания", icons: "Значки", other: "Прочее" }
const DIR_LABEL: Record<Dir, string> = {
  south: "Ю", "south-east": "ЮВ", east: "В", "north-east": "СВ", north: "С", "north-west": "СЗ", west: "З", "south-west": "ЮЗ",
}
const STATE_TITLE: Record<string, string> = {
  ok: "готово", missing: "не сгенерирован", blocked: "ждёт основу", stale: "устарел", untracked: "без происхождения",
  "in-flight": "генерируется", orphaned: "файлов нет", recoverable: "можно вернуть", failed: "ошибка", undeclared: "вне манифеста",
}
const ROW_TITLE: Record<string, string> = { rotations: "повороты" }

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}
const stateOf = (s: string) => STATE_TITLE[s] ?? s
const recordUrl = (key: string) => "/#" + key
/** The owner's word on this very version of the art, as a chip. */
const wordChip = (card: CatalogCard) =>
  el("span", "word w-" + (card.decision ?? "wait"), card.decision === "accepted" ? "утверждён" : card.decision === "redo" ? "на переделку" : "ждёт")

/** The loops of the card under the pointer: each picture with its frames, stepped by one clock. */
let playing: { img: HTMLImageElement; frames: string[]; fps: number }[] = []
let started = 0
function play(now: number): void {
  for (const p of playing) {
    const at = p.frames[Math.floor(((now - started) / 1000) * p.fps) % p.frames.length]!
    if (!p.img.src.endsWith(at)) p.img.src = at
  }
  requestAnimationFrame(play)
}

function cellNode(cell: CatalogCell | undefined, row: CatalogRow, dir: Dir): HTMLElement {
  const td = el("td")
  if (!cell) {
    td.className = "none"
    td.title = `${ROW_TITLE[row.name] ?? row.name} · ${DIR_LABEL[dir]}: нет`
    return td
  }
  const what = `${ROW_TITLE[row.name] ?? row.name} · ${DIR_LABEL[dir]}`
  if (cell.frames.length === 0) {
    td.className = "wait"
    td.textContent = "…"
    td.title = `${what}: ${stateOf(cell.state)}`
    return td
  }
  const img = el("img")
  img.loading = "lazy"
  img.src = cell.frames[0]!
  img.alt = what
  if (cell.mirror === "drawn") img.className = "flip"
  if (cell.frames.length > 1) {
    img.dataset.frames = cell.frames.join(" ")
    img.dataset.fps = String(row.fps)
  }
  td.append(img)
  if (cell.mirror) {
    td.classList.add("mirror")
    td.append(el("span", "mark", "⇋"))
  }
  td.title = what + (cell.frames.length > 1 ? `: ${cell.frames.length} кадр., ${row.fps} к/с` : "") +
    (cell.total > cell.frames.length ? ` · в игру идут ${cell.frames.length} из ${cell.total}` : "") +
    (cell.mirror === "file" ? " · отражение (файл)" : cell.mirror === "drawn" ? " · отражение: своего рисунка нет" : "")
  return td
}

function characterCard(card: CatalogCard): HTMLElement {
  const node = el("article", "card")
  const head = el("header")
  const link = el("a", "name", card.name)
  link.href = recordUrl(card.key)
  link.title = "Открыть запись в галерее: происхождение, генерация, правка"
  head.append(link)
  const own = el("a", "own", "страница →")
  own.href = "/cast/" + encodeURIComponent(card.name)
  own.title = "Страница персонажа: живой просмотр на земле, таблица направлений, файлы"
  head.append(own)
  if (card.title) head.append(el("span", "title", card.title))
  head.append(el("span", "grow"), wordChip(card), el("span", "state s-" + card.state, stateOf(card.state)))
  node.append(head)
  if (card.rows.length === 0 || card.dirs.length === 0) {
    node.append(el("p", "empty", card.reason ?? "ещё не сгенерирован"))
  } else {
    const table = el("table")
    const top = el("tr")
    top.append(el("th"))
    for (const d of card.dirs) top.append(el("th", "", DIR_LABEL[d]))
    table.append(top)
    for (const row of card.rows) {
      const tr = el("tr")
      tr.append(el("th", "row", ROW_TITLE[row.name] ?? row.name))
      for (const d of card.dirs) tr.append(cellNode(row.cells[d], row, d))
      table.append(tr)
    }
    node.append(table)
  }
  const drawn = card.rows.slice(1).reduce((n, r) => n + card.dirs.filter((d) => r.cells[d]?.frames.length).length, 0)
  const wanted = (card.rows.length - 1 + card.lacking.length) * card.dirs.length
  const foot = el("footer")
  foot.append(el("span", "", `${card.width ?? "?"}×${card.height ?? "?"} · ${card.dirs.length || "?"} напр. · анимации ${drawn}/${wanted}`))
  if (card.lacking.length) foot.append(el("span", "lack", "нет: " + card.lacking.join(", ")))
  node.append(foot)
  node.onpointerenter = () => {
    started = performance.now()
    playing = [...node.querySelectorAll<HTMLImageElement>("img[data-frames]")].map((img) => ({
      img, frames: img.dataset.frames!.split(" "), fps: Number(img.dataset.fps) || 8,
    }))
  }
  node.onpointerleave = () => {
    for (const p of playing) p.img.src = p.frames[0]!
    playing = []
  }
  return node
}

function tile(card: CatalogCard): HTMLElement {
  const node = el("a", "tile")
  node.href = recordUrl(card.key)
  const frame = el("div", "pic")
  if (card.image) {
    const img = el("img")
    img.loading = "lazy"
    img.src = card.image
    img.alt = card.name
    frame.append(img)
  } else frame.textContent = "нет рисунка"
  node.append(frame, el("span", "name", card.name), wordChip(card), el("span", "state s-" + card.state, stateOf(card.state)))
  return node
}

const root = document.getElementById("root")!
const search = document.getElementById("q") as HTMLInputElement
const chips = document.getElementById("chips")!
let only: string | null = null

function render(): void {
  const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (c: CatalogCard) => {
    const hay = `${c.name} ${c.title ?? ""} ${c.style} ${c.rows.map((r) => r.name).join(" ")}`.toLowerCase()
    return words.every((w) => hay.includes(w))
  }
  const found = CATALOG.cards.filter(matches)
  const counts = new Map<string, number>()
  for (const c of found) counts.set(c.state, (counts.get(c.state) ?? 0) + 1)
  chips.replaceChildren(...[...counts].map(([state, n]) => {
    const b = el("button", only === state ? "on" : "", `${stateOf(state)} ${n}`)
    b.type = "button"
    b.onclick = () => {
      only = only === state ? null : state
      render()
    }
    return b
  }))
  const shown = found.filter((c) => !only || c.state === only)
  root.replaceChildren()
  for (const group of Object.keys(GROUP_TITLE) as Group[]) {
    const all = CATALOG.cards.filter((c) => c.group === group)
    const cards = shown.filter((c) => c.group === group)
    const section = el("section")
    const head = el("h2", "", GROUP_TITLE[group])
    head.append(el("span", "count", cards.length === all.length ? String(all.length) : `${cards.length} из ${all.length}`))
    const grid = el("div", group === "characters" ? "cards" : "tiles")
    grid.append(...cards.map(group === "characters" ? characterCard : tile))
    if (all.length === 0) grid.append(el("p", "empty", "пока пусто"))
    section.append(head, grid)
    root.append(section)
  }
}

search.oninput = render
render()
requestAnimationFrame(play)
