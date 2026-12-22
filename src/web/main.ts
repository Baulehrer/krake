/**
 * KRAKE – Oberfläche (Alpine.js). Hier wird nur zusammengesetzt; die Teile liegen in app/:
 * zustand (Felder) · grund (Start, Helfer) · themen · quellen · suche · sender · wiedergabe · video ·
 * feedback · lyrik · archiv · daten · tasten · tauchgang · album · stationen
 */
import Alpine from "alpinejs"
import "./styles/tokens.css"
import "./styles/themes.css"
import "./styles/base.css"
import "./styles/bausteine.css"
import "./styles/huelle.css"
import "./styles/ansichten.css"
import { album } from "./app/album"
import { archiv } from "./app/archiv"
import { daten } from "./app/daten"
import { feedback } from "./app/feedback"
import { grund } from "./app/grund"
import { lyrik } from "./app/lyrik"
import { quellen } from "./app/quellen"
import { sender } from "./app/sender"
import { stationen } from "./app/stationen"
import { suche } from "./app/suche"
import { tasten } from "./app/tasten"
import { tauchgang } from "./app/tauchgang"
import { themen } from "./app/themen"
import { video } from "./app/video"
import { wiedergabe } from "./app/wiedergabe"
import { zustand, type App } from "./app/zustand"

Alpine.data("krake", (): App => ({
  ...zustand(), ...grund, ...themen, ...quellen, ...suche, ...sender, ...wiedergabe, ...video, ...feedback, ...lyrik, ...archiv, ...daten, ...tasten, ...tauchgang, ...album, ...stationen,
}))
;(window as any).Alpine = Alpine
Alpine.start()

// Service Worker für die installierbare App-Hülle (nur über http/https)
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("/sw.js").catch(() => {})
}
