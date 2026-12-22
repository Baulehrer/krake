/** Hält die Oberfläche einheitlich: Bausteine, Texte, Symbole, feste Größen. */
import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { setzeTeileEin } from "../src/web/html-teile"
import { TEXT_SCHLUESSEL, t } from "../src/web/i18n"

const WURZEL = join(import.meta.dir, "..")
const lies = (p: string) => readFileSync(join(WURZEL, p), "utf8")
const dateien = (ordner: string, endung: string): string[] =>
  readdirSync(join(WURZEL, ordner), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(endung)).map((f) => join(ordner, f))

const seite = setzeTeileEin(lies("index.html"), lies)
const ohneKommentare = seite.replace(/<!--[\s\S]*?-->/g, "")
const code = dateien("src/web", ".ts").filter((f) => !f.endsWith("i18n.ts")).map(lies).join("\n")
const styles = dateien("src/web/styles", ".css").map((f) => ({ f, css: lies(f).replace(/\/\*[\s\S]*?\*\//g, "") }))
const allesCss = styles.map((s) => s.css).join("\n")
const einmalig = (x: Iterable<string>) => [...new Set(x)].sort()

describe("Bausteine (@teil)", () => {
  const teile: Record<string, string> = { "a.html": "<b>{{titel}}</b>\n", "b.html": "<i class=\"{{art}}\">\n  {{inhalt}}\n</i>\n", "c.html": "<!-- @teil a.html titel=\"innen\" -->\n" }
  const setze = (html: string) => setzeTeileEin(html, (p) => { if (!(p in teile)) throw new Error(`fehlt: ${p}`); return teile[p]! })
  test("setzt Parameter, Inhalt und verschachtelte Teile ein, Einrückung bleibt", () => {
    expect(setze("  <!-- @teil a.html titel=\"x > 1\" -->")).toBe("  <b>x > 1</b>")
    expect(setze("<!-- @teil b.html art=\"k\" : -->\n<u>1</u>\n<!-- /@teil -->")).toBe("<i class=\"k\">\n  <u>1</u>\n</i>")
    expect(setze("<!-- @teil c.html -->")).toBe("<b>innen</b>")
  })
  test("bricht bei Tippfehlern ab, statt Lücken zu bauen", () => {
    expect(() => setze("<!-- @teil a.html -->")).toThrow("fehlt")
    expect(() => setze("<!-- @teil a.html titel=\"x\" titl=\"y\" -->")).toThrow("gibt es nicht")
    expect(() => setze("<!-- @teil a.html Titel=\"x\" -->")).toThrow("nicht verstanden")
  })
})

describe("Texte", () => {
  test("jeder Text aus den Vorlagen existiert", () => {
    const benutzt = [...ohneKommentare.matchAll(/(?<![\w.$])t\(((?:[^()]|\([^()]*\))*)\)/g)].flatMap((m) => [...m[1]!.replace(/\{.*\}/, "").matchAll(/(?<!=== )'([^']+)'/g)].map((x) => x[1]!))
    expect(benutzt.length).toBeGreaterThan(80)
    expect(einmalig(benutzt).filter((k) => !(TEXT_SCHLUESSEL as string[]).includes(k))).toEqual([])
  })
  test("kein Text liegt ungenutzt herum", () => {
    const alles = ohneKommentare + code
    expect(TEXT_SCHLUESSEL.filter((k) => !new RegExp(`['"]${k}['"]`).test(alles))).toEqual([])
  })
  test("Platzhalter werden ersetzt und stehen in beiden Sprachen", () => {
    expect(t("senderVon", "de", { name: "Dio" })).toBe("Sender: Dio")
    const platzhalter = (k: (typeof TEXT_SCHLUESSEL)[number], s: "de" | "en") => (t(k, s).match(/\{\w+\}/g) ?? []).sort().join()
    expect(TEXT_SCHLUESSEL.filter((k) => platzhalter(k, "de") !== platzhalter(k, "en"))).toEqual([])
  })
  test("Sprachen werden nicht in den Vorlagen unterschieden (nur der Schalter selbst)", () => {
    expect((ohneKommentare.match(/sprache ===/g) ?? []).length).toBe(2)
  })
})

describe("Symbole", () => {
  const vorhanden = einmalig([...seite.matchAll(/<symbol id="(i-[a-z-]+)"/g)].map((m) => m[1]!))
  const benutzt = einmalig([...(ohneKommentare.replace(/<symbol[\s\S]*?<\/symbol>/g, "") + code).matchAll(/["'#](i-[a-z]+(?:-[a-z]+)*)["']/g)].map((m) => m[1]!))
  test("jedes benutzte Symbol gibt es, und jedes vorhandene wird benutzt", () => {
    expect(benutzt.filter((i) => !vorhanden.includes(i))).toEqual([])
    expect(vorhanden.filter((i) => !benutzt.includes(i))).toEqual([])
  })
  test("Emojis: nur 🤘 und 💎", () => {
    const alle = (ohneKommentare + TEXT_SCHLUESSEL.map((k) => t(k, "de") + t(k, "en")).join("") + code.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")).match(/\p{Extended_Pictographic}/gu) ?? []
    expect(einmalig(alle).filter((e) => !["🤘", "💎"].includes(e))).toEqual([])
  })
})

describe("Styles", () => {
  test("Schriftgrößen kommen aus tokens.css", () => {
    const frei = styles.filter((s) => !s.f.endsWith("tokens.css")).flatMap((s) => [...s.css.matchAll(/font-size:\s*([^;}]+)/g)].map((m) => m[1]!.trim()))
    expect(frei.filter((w) => !w.startsWith("var(--fs-"))).toEqual([])
  })
  test("jede benutzte Variable ist definiert, jede definierte wird benutzt", () => {
    const definiert = einmalig([...allesCss.matchAll(/(--[a-z][a-z0-9-]*)\s*:/g)].map((m) => m[1]!))
    const gebraucht = einmalig([...(allesCss + ohneKommentare).matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]!))
    const imMarkup = einmalig([...ohneKommentare.matchAll(/'(--[a-z-]+)'/g)].map((m) => m[1]!))
    expect(gebraucht.filter((v) => !definiert.includes(v) && !imMarkup.includes(v))).toEqual([])
    expect(definiert.filter((v) => !gebraucht.includes(v))).toEqual([])
  })
  test("keine Klasse ohne Verwendung", () => {
    const klassen = einmalig([...allesCss.replace(/url\([^)]*\)/g, "").matchAll(/\.(-?[a-z][\w-]*)(?=[^{}]*\{)/g)].map((m) => m[1]!))
    const woerter = new Set((ohneKommentare + code).match(/[\w-]+/g))
    expect(klassen.filter((k) => !woerter.has(k))).toEqual([])
  })
  test("keine Klasse im Markup ohne Style oder Zweck", () => {
    const imMarkup = einmalig([...ohneKommentare.matchAll(/\sclass="([^"]+)"/g)].flatMap((m) => m[1]!.split(/\s+/)))
    const haken = ["t1", "t3", "t5"] // die anderen Tentakel bewegen sich versetzt
    expect(imMarkup.filter((k) => !allesCss.includes(`.${k}`) && !haken.includes(k))).toEqual([])
  })
})

test("Alpine findet jede Funktion, die eine Vorlage aufruft", async () => {
  Object.assign(globalThis, { __KRAKE_VERSION__: "test", __KRAKE_STAND__: "" })
  const vorher = globalThis.document
  globalThis.document ??= { documentElement: { dataset: {} } } as unknown as Document
  const ordner = ["archiv", "daten", "feedback", "grund", "lyrik", "quellen", "sender", "suche", "tasten", "themen", "video", "wiedergabe", "tauchgang", "album", "stationen"]
  const namen = new Set<string>(Object.keys((await import("../src/web/app/zustand")).zustand()))
  globalThis.document = vorher
  for (const m of ordner) for (const [name, wert] of Object.entries(await import(`../src/web/app/${m}`))) if (name === m) for (const k of Object.keys(wert as object)) {
    expect(namen.has(k) ? `doppelt: ${k} in ${m}` : "").toBe("") // zwei Module dürfen sich nicht überschreiben
    namen.add(k)
  }
  const ausdruecke = [...ohneKommentare.matchAll(/\s(?:x-[\w:.-]+|:[\w-]+|@[\w:.-]+)="([^"]*)"/g)].map((m) => m[1]!.replace(/'[^']*'/g, "''"))
  const rufe = einmalig(ausdruecke.flatMap((a) => [...a.matchAll(/(?<![\w.$])([a-zA-Z_]\w*)\(/g)].map((m) => m[1]!)))
  expect(rufe.length).toBeGreaterThan(50)
  expect(rufe.filter((r) => !namen.has(r) && !["if"].includes(r))).toEqual([])
})

describe("Kontrast", () => {
  const kanal = (c: number) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)
  const hell = (h: string) => { const [r, g, b] = [1, 3, 5].map((i) => kanal(parseInt(h.slice(i, i + 2), 16))) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const kontrast = (a: string, b: string) => { const [x, y] = [hell(a), hell(b)].sort((m, n) => n - m) as [number, number]; return (x + 0.05) / (y + 0.05) }
  const css = lies("src/web/styles/themes.css")
  const farben = (block: string) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1]!, m[2]!]))
  const grund = farben(css.match(/:root \{([\s\S]*?)\n\}/)![1]!)
  const themes = [...css.matchAll(/\[data-theme="(\w+)"\]\s*\{([\s\S]*?)\n\}/g)].map((m) => [m[1]!, { ...grund, ...farben(m[2]!) }] as const)
  test("alle 9 Designs sind da", () => expect(themes.length).toBe(9))
  test.each(themes.map((x) => [...x] as [string, Record<string, string>]))("%s: Schrift erreicht 4,5 : 1", (_, f) => {
    f["color-primary-text"] ??= f["color-primary"]!
    const paare = ["color-bg", "color-surface", "color-surface-alt"].flatMap((bg) => ["color-text", "color-text-muted", "color-primary-text", "color-danger-text"].map((fg) => [fg, bg]))
    paare.push(["gem", "color-bg"], ["gem", "color-surface"], ["color-primary-contrast", "color-primary"], ["color-text-strong", "color-danger-bg"])
    expect(paare.filter(([fg, bg]) => kontrast(f[fg!]!, f[bg!]!) < 4.5).map(([fg, bg]) => `${fg} auf ${bg}: ${kontrast(f[fg!]!, f[bg!]!).toFixed(2)}`)).toEqual([])
  })
})
