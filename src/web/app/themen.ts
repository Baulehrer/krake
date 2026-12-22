/** Designs und Sprache. */
import type { Sprache } from "../i18n"
import { dj } from "./kern"
import type { App } from "./zustand"

export const THEMES = [
  { id: "huelle", label: "Plattenhülle", hint: ["Hell, für Tageslicht", "Light, for daytime"], farbe: "#f2ede1", swatch: ["#f2ede1", "#2b2620", "#b5302a"] },
  { id: "classic", label: "Classic Metal", hint: ["Schwarz · Signalrot", "Black · signal red"], farbe: "#0b0b0c", swatch: ["#0b0b0c", "#1d1d21", "#d6202f"] },
  { id: "black", label: "Black Metal", hint: ["Corpsepaint", "Corpse paint"], farbe: "#040404", swatch: ["#040404", "#161616", "#e9e3d4"] },
  { id: "frost", label: "Frostbite", hint: ["Eisblau", "Ice blue"], farbe: "#060c15", swatch: ["#060c15", "#122038", "#7cc6ff"] },
  { id: "doom", label: "Doom", hint: ["Violett · Rauch", "Purple · smoke"], farbe: "#0e0a13", swatch: ["#0e0a13", "#21182b", "#a679d8"] },
  { id: "stoner", label: "Stoner Desert", hint: ["Wüstenorange", "Desert orange"], farbe: "#150c06", swatch: ["#150c06", "#2b1a0f", "#f08a24"] },
  { id: "pagan", label: "Pagan Forest", hint: ["Moos · Bronze", "Moss · bronze"], farbe: "#0a100b", swatch: ["#0a100b", "#18241a", "#c79c4b"] },
  { id: "hair", label: "Hair Metal '84", hint: ["Neon-Pink · Cyan", "Neon pink · cyan"], farbe: "#11051d", swatch: ["#11051d", "#ff3ea5", "#2ee6ff"] },
  { id: "gold", label: "Gold Record", hint: ["Schwarz · Gold", "Black · gold"], farbe: "#0b0905", swatch: ["#0b0905", "#1d190f", "#d6b13c"] },
]

export const themen = {
  setzeTheme(this: App, id: string, speichern = true): void {
    this.theme = id
    document.documentElement.dataset.theme = id
    try { localStorage.setItem("krake.theme", id) } catch {}
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEMES.find((x) => x.id === id)?.farbe ?? "#f2ede1")
    if (speichern) this.speichereEinstellungen()
  },
  setzeSprache(this: App, s: Sprache): void {
    this.sprache = s
    dj.sprache = s
    document.documentElement.lang = s
    this.speichereEinstellungen()
  },
}
