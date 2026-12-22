/** Was es nur einmal gibt: DJ, Player und das Startsignal. Beide sind absichtlich nicht reaktiv. */
import { DJ } from "../../dj/dj"
import { djApi } from "../api"
import type { Player } from "../player"

export const dj = new DJ(djApi)

/** Der Player entsteht erst in init(), weil er sein Element auf der Seite braucht. */
export const kern = { player: null as Player | null }

/** Erst wenn Einstellungen und DJ-Gedächtnis geladen sind, darf ein Sender starten. */
let fertig: () => void = () => {}
export const bereit = new Promise<void>((r) => { fertig = r })
export const initFertig = (): void => fertig()
