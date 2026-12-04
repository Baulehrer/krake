/** Vergleichsschlüssel für Band- und Titelnamen: ohne Akzente, Satzzeichen, Groß/klein. */
export function nameKey(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ")
}

/** Wie nameKey, aber ohne führendes „the“ (The Rods ≙ Rods). */
export function bandKey(value: string): string {
  return nameKey(value).replace(/^the /, "")
}

/** Titel für den Abgleich MA ↔ YouTube (wie V1 normalizeCatalogTitle). */
export const titleKey = nameKey

export function decodeEntities(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Number.parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#039;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
}

export function stripTags(value: string): string {
  return decodeEntities(value.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim()
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/** Erste vierstellige Jahreszahl (1900–2099) oder null. */
export function parseYear(value: string | null | undefined): number | null {
  const m = value?.match(/\b(19\d{2}|20\d{2})\b/)
  return m ? Number(m[1]) : null
}
