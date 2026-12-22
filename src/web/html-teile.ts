/**
 * HTML-Teile für die Oberfläche – wird beim Bauen eingesetzt (vite.config.ts).
 *
 *   <!-- @teil src/web/teile/x.html -->                                einfach einsetzen
 *   <!-- @teil src/web/teile/bausteine/x.html titel="e.titel" -->      {{titel}} im Baustein ersetzen
 *   <!-- @teil src/web/teile/bausteine/x.html titel="e.titel" : -->    … mit Inhalt: ersetzt {{inhalt}}
 *     <button>…</button>
 *   <!-- /@teil -->
 *
 * So gibt es jeden Baustein (Titelzeile, leere Ansicht, Seitenfeld) genau einmal. Fehlende oder
 * überzählige Parameter brechen den Bau ab, damit Tippfehler nicht erst im Browser auffallen.
 */
const PARAMETER = String.raw`((?:\s+[a-z]+="[^"]*")*)`
const MIT_INHALT = new RegExp(String.raw`^([ \t]*)<!-- @teil (\S+)${PARAMETER} : -->[ \t]*\n([\s\S]*?)^\1<!-- /@teil -->[ \t]*$`, "gm")
const EINFACH = new RegExp(String.raw`^([ \t]*)<!-- @teil (\S+)${PARAMETER} -->[ \t]*$`, "gm")

export function setzeTeileEin(html: string, lies: (pfad: string) => string, tiefe = 0): string {
  if (tiefe > 6) throw new Error("@teil: zu tief verschachtelt")
  const einsetzen = (einr: string, pfad: string, roh: string, inhalt: string): string => {
    const werte = new Map([...roh.matchAll(/([a-z]+)="([^"]*)"/g)].map((m) => [m[1]!, m[2]!]))
    const benutzt = new Set<string>()
    const text = lies(pfad).replace(/\{\{([a-z]+)\}\}/g, (_, name: string) => {
      if (name === "inhalt") return inhalt.trim()
      const wert = werte.get(name)
      if (wert === undefined) throw new Error(`@teil ${pfad}: Parameter „${name}“ fehlt`)
      benutzt.add(name)
      return wert
    })
    for (const name of werte.keys()) if (!benutzt.has(name)) throw new Error(`@teil ${pfad}: Parameter „${name}“ gibt es nicht`)
    return setzeTeileEin(text, lies, tiefe + 1).replace(/\n$/, "").split("\n").map((z) => (z ? einr + z : z)).join("\n")
  }
  const out = html
    .replace(MIT_INHALT, (_, einr: string, pfad: string, roh: string, inhalt: string) => einsetzen(einr, pfad, roh, inhalt))
    .replace(EINFACH, (_, einr: string, pfad: string, roh: string) => einsetzen(einr, pfad, roh, ""))
  const rest = out.match(/<!-- \/?@teil[^>]*-->/)
  if (rest) throw new Error(`@teil: nicht verstanden: ${rest[0]}`)
  return out
}
