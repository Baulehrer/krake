import { defineConfig } from "vite"
import { viteSingleFile } from "vite-plugin-singlefile"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const lies = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8")
const PAKET = JSON.parse(lies("./package.json"))

/** HTML-Teile: <!-- @teil pfad --> wird beim Bauen eingesetzt (wie in KUH). */
function htmlTeile(html: string, tiefe = 0): string {
  if (tiefe > 5) throw new Error("@teil: zu tief verschachtelt")
  return html.replace(/^([ \t]*)<!-- @teil (\S+) -->[ \t]*$/gm, (_, einr: string, pfad: string) =>
    htmlTeile(lies(`./${pfad}`), tiefe + 1).replace(/\n$/, "").split("\n").map((z) => (z ? einr + z : z)).join("\n"))
}

/**
 * Content-Security-Policy: nur der KRAKE-Server, LRCLIB (Lyrics) und der YouTube-Player.
 * connect-src erlaubt https:, damit die HTML auch mit einem anderen KRAKE-Server funktioniert.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.youtube.com https://s.ytimg.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://i.ytimg.com https: http://localhost:*",
  "media-src 'self' blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https: http://localhost:* http://127.0.0.1:*",
  "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
  "manifest-src 'self' data:",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ")

export default defineConfig({
  root: ".",
  publicDir: "src/web/public",
  define: {
    __KRAKE_VERSION__: JSON.stringify(PAKET.version),
    __KRAKE_STAND__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    { name: "krake-teile", transformIndexHtml: { order: "pre", handler: (html) => htmlTeile(html) } },
    { name: "krake-csp", apply: "build", transformIndexHtml: { order: "post", handler: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" }] } },
    viteSingleFile(),
  ],
  server: { proxy: { "/api": "http://localhost:3000" } },
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 4000 },
})
