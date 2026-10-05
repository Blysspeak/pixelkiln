import { existsSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { bundleGalleryClient } from "../gallery/client-bundle.ts"
import type { Catalog } from "./catalog.ts"
import type { CharacterData } from "./character.ts"
import type { NatureData } from "./nature.ts"
import type { IsoScene } from "./scene.ts"
import type { StandData } from "./stand.ts"

/**
 * The fork's own pages: the catalog and the isometric scene. Like the
 * gallery's, each is one document with its stylesheet and script inlined
 * under a nonce: `dist/` carries the scripts prebuilt in `client/`, a source
 * checkout bundles them on first use. The data is embedded the way the
 * gallery embeds its snapshot.
 */
const CLIENT_DIR = new URL("./client/", import.meta.url)
/** Each page's stylesheet, its prebuilt script in `dist/client/`, and the entry that script is bundled from. */
export const CLIENT_PAGES = {
  iso: { css: "iso.css", js: "iso.js", entry: "main.ts" },
  stand: { css: "iso.css", js: "stand.js", entry: "stand.ts" },
  character: { css: "iso.css", js: "character.js", entry: "character.ts" },
  nature: { css: "iso.css", js: "nature.js", entry: "nature.ts" },
  catalog: { css: "catalog.css", js: "catalog.js", entry: "catalog.ts" },
} as const
const loaded = new Map<string, { css: string; js: string }>()

function clientAssets(page: keyof typeof CLIENT_PAGES): { css: string; js: string } {
  let assets = loaded.get(page)
  if (!assets) {
    const { css, js, entry } = CLIENT_PAGES[page]
    const prebuilt = new URL(js, CLIENT_DIR)
    assets = {
      css: readFileSync(new URL(css, CLIENT_DIR), "utf8"),
      js: existsSync(prebuilt) ? readFileSync(prebuilt, "utf8") : bundleGalleryClient(fileURLToPath(new URL(entry, CLIENT_DIR))),
    }
    loaded.set(page, assets)
  }
  return assets
}

const embed = (value: unknown) => JSON.stringify(value).replace(/<\//g, "<\\/").replace(/<!--/g, "<\\u0021--")

function documentOf(page: keyof typeof CLIENT_PAGES, title: string, nonce: string, body: string, data: string): string {
  const { css, js } = clientAssets(page)
  const n = ` nonce="${escapeHtml(nonce)}"`
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<link rel="icon" href="data:,">
<style${n}>
${css}</style>
</head>
<body>
${body}
<script${n}>
${data}
${js}</script>
</body>
</html>`
}

export function renderIsoPage(scene: IsoScene, project: string, nonce: string): string {
  return documentOf("iso", `${project} | изометрия`, nonce, `<header>
  <a href="/cast">← Каталог</a>
  <a href="/stand">Стенд</a>
  <a href="/">Галерея</a>
  <h1>Изометрия</h1>
  <div class="group"><span>приближение</span><div class="seg" id="zoom"></div></div>
  <div class="group"><span>пиксель фигуры</span><div class="seg" id="size"></div></div>
  <div class="group"><span>цвет игрока</span><div class="seg" id="color"></div></div>
  <div class="group"><span>фигур</span><div class="seg" id="count"></div></div>
  <div class="group"><span>персонажи</span><div class="seg" id="cast"></div></div>
  <div class="hint">Клик — все идут туда. Правая кнопка — тащить землю, колесо — приближение. В ряд стоят новые рисунки; у фигуры без ходьбы подпись говорит об этом.</div>
  <div id="problems" hidden></div>
</header>
<canvas id="scene"></canvas>`, `const SCENE = ${embed(scene)};`)
}

export function renderStandPage(stand: StandData, project: string, nonce: string): string {
  return documentOf("stand", `${project} | стенд`, nonce, `<header>
  <a href="/iso">← Изометрия</a>
  <a href="/cast">Каталог</a>
  <a href="/">Галерея</a>
  <h1>Стенд</h1>
  <div class="group"><span>приближение</span><div class="seg" id="zoom"></div></div>
  <div class="group"><span>пиксель фигуры</span><div class="seg" id="size"></div></div>
  <div class="group"><span>цвет игрока</span><div class="seg" id="color"></div></div>
  <div class="hint">Все здания игры и все персонажи проекта. Персонаж стоит в кольце своих направлений и играет свои циклы; без ходьбы — пишет об этом. Правая кнопка — тащить землю, колесо — приближение.</div>
  <div id="problems" hidden></div>
</header>
<canvas id="scene"></canvas>`, `const STAND = ${embed(stand)};`)
}

export function renderCharacterPage(data: CharacterData, nonce: string): string {
  return documentOf("character", `${data.name} | персонаж`, nonce, `<header>
  <a href="/cast">← Каталог</a>
  <a href="/iso">Изометрия</a>
  <a href="/stand">Стенд</a>
  <a href="/">Галерея</a>
  <h1>${escapeHtml(data.name)}</h1>
  <span id="title"></span>
  <div class="group"><span>приближение</span><div class="seg" id="zoom"></div></div>
  <div class="group"><span>цвет игрока</span><div class="seg" id="color"></div></div>
  <div class="hint">Персонаж поворачивается по своим направлениям и проигрывает каждый цикл; клетка таблицы переводит к тому же месту. Правая кнопка — тащить землю, колесо — приближение.</div>
</header>
<div class="one">
  <canvas id="scene"></canvas>
  <aside>
    <div class="decide">
      <button id="accept" type="button" class="ok">Принять</button>
      <button id="redo" type="button" class="bad">Переделать</button>
      <input id="why" type="text" maxlength="200" placeholder="замечание — что переделать">
      <span id="word"></span>
    </div>
    <p id="note"></p>
    <div id="table"></div>
    <ul id="files"></ul>
  </aside>
</div>`, `const ONE = ${embed(data)};`)
}

export function renderNaturePage(data: NatureData, nonce: string): string {
  return documentOf("nature", `${data.kinds[0]?.name ?? "природа"} | природа`, nonce, `<header>
  <a href="/cast">← Каталог</a>
  <a href="/iso">Изометрия</a>
  <a href="/stand">Стенд</a>
  <a href="/">Галерея</a>
  <h1>Природа</h1>
  <div class="group"><span>вид</span><div class="seg" id="kinds"></div></div>
  <div class="group"><span>предметов</span><input id="count" type="range" min="1" max="120" value="24"><span id="many">24</span></div>
  <label class="check"><input id="mirror" type="checkbox" checked> зеркало</label>
  <div class="group"><span>приближение</span><div class="seg" id="zoom"></div></div>
  <div class="decide">
    <button id="accept" type="button" class="ok">Принять</button>
    <button id="redo" type="button" class="bad">Переделать</button>
    <input id="why" type="text" maxlength="200" placeholder="замечание — что переделать">
    <span id="word"></span>
  </div>
  <div class="hint">Чем засеивается карта: каждый вид одной породы и в одной палитре, разбросан по земле игры; рабочий и копейщик — для масштаба. Правая кнопка — тащить землю, колесо — приближение.</div>
</header>
<canvas id="scene"></canvas>
<div id="strip"></div>`, `const NATURE = ${embed(data)};`)
}

export function renderCatalogPage(catalog: Catalog, nonce: string): string {
  return documentOf("catalog", `${catalog.project} | каталог`, nonce, `<div class="top">
  <h1>Каталог</h1>
  <a href="/iso">Изометрия</a>
  <a href="/">Галерея</a>
  <input id="q" type="search" placeholder="Поиск: имя, анимация, стиль" autocomplete="off">
  <div id="chips"></div>
  <span class="grow"></span>
  <span class="legend">⇋ отражение · штриховка — рисунка нет · анимации играют под указателем</span>
</div>
<main id="root"></main>`, `const CATALOG = ${embed(catalog)};`)
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)
