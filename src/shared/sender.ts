/**
 * Genre-Sender: kuratierte Referenzbands je Stil (DJ-Wissen).
 * Die Startbands stehen fest (MA-ID, Genre, Land) – kein Suchen beim Start, nichts kann dabei scheitern.
 * Der Kern legt hart fest, was ins Genre gehört: Iron Maiden ist Heavy Metal, aber kein Epic Doom.
 */
import type { BandRef } from "./types"
import { stilProfil } from "./stil"

/** Eine Regel ist erfüllt, wenn alle Bedingungen (Summe der Stilanteile ≥ min) und ggf. das Land passen. */
export interface KernRegel {
  alle: Array<{ stile: string[]; min: number }>
  laender?: string[]
}

export interface GenreSender {
  id: string
  name: string
  en: string
  genre: string // Stilprofil-Vorgabe (MA-Schreibweise)
  /** mindestens eine Regel muss passen */
  kern: KernRegel[]
  seeds: BandRef[]
}

function r(...teile: Array<[string[], number] | string[]>): KernRegel {
  const regel: KernRegel = { alle: [] }
  for (const t of teile) {
    if (t.length === 2 && Array.isArray(t[0])) regel.alle.push({ stile: t[0] as string[], min: t[1] as number })
    else regel.laender = t as string[]
  }
  return regel
}
const b = (liste: Array<[number, string, string, string]>): BandRef[] => liste.map(([maId, name, genre, country]) => ({ maId, name, genre, country }))

/** Gehört eine Band (MA-Genre + Land) zum Kern dieses Genre-Senders? */
export function passtZumGenre(g: Pick<GenreSender, "kern">, genre: string, country: string): boolean {
  const p = stilProfil(genre)
  return g.kern.some((regel) =>
    (!regel.laender || regel.laender.includes(country))
    && regel.alle.every(({ stile, min }) => stile.reduce((s, st) => s + (p[st] ?? 0), 0) >= min))
}

export const GENRE_SENDER: GenreSender[] = [
  {
    id: "heavy", name: "Heavy Metal", en: "Heavy Metal", genre: "Heavy Metal", kern: [r([["heavy", "nwobhm", "power", "speed", "epic"], 0.5])],
    seeds: b([
    [97, "Judas Priest", "Heavy Metal", "United Kingdom"],
    [25, "Iron Maiden", "Heavy Metal, NWOBHM", "United Kingdom"],
    [163, "Dio", "Heavy Metal", "United States"],
    [626, "Saxon", "NWOBHM, Heavy Metal", "United Kingdom"],
    [198, "Accept", "Heavy Metal", "Germany"],
    [182, "Mercyful Fate", "Heavy Metal", "Denmark"],
    [280, "Armored Saint", "Heavy Metal", "United States"],
    [1191, "Riot V", "Heavy/Power/Speed Metal", "United States"],
    ]),
  },
  {
    id: "nwobhm", name: "NWOBHM", en: "NWOBHM", genre: "NWOBHM, Heavy Metal", kern: [r([["nwobhm"], 0.1]), r([["heavy"], 0.4], ["United Kingdom"])],
    seeds: b([
    [25, "Iron Maiden", "Heavy Metal, NWOBHM", "United Kingdom"],
    [626, "Saxon", "NWOBHM, Heavy Metal", "United Kingdom"],
    [401, "Diamond Head", "NWOBHM, Heavy Metal/Hard Rock", "United Kingdom"],
    [537, "Angel Witch", "NWOBHM, Heavy Metal", "United Kingdom"],
    [801, "Tygers of Pan Tang", "NWOBHM/Heavy Metal (early); Hard Rock/AOR (mid); Heavy Metal (later)", "United Kingdom"],
    [774, "Satan", "NWOBHM, Heavy Metal", "United Kingdom"],
    [1129, "Raven", "NWOBHM/Heavy Metal, Speed Metal", "United Kingdom"],
    [760, "Holocaust", "NWOBHM/Heavy Metal (early); Progressive Metal (later)", "United Kingdom"],
    ]),
  },
  {
    id: "epic", name: "Epic & US Metal", en: "Epic & US Metal", genre: "Epic Heavy Metal", kern: [r([["epic", "mod:epic"], 0.08]), r([["heavy", "power", "nwobhm", "speed"], 0.6], ["United States"])],
    seeds: b([
    [379, "Manilla Road", "Epic Heavy/Power Metal", "United States"],
    [561, "Cirith Ungol", "Epic Heavy/Doom Metal", "United States"],
    [452, "Omen", "Heavy/Power Metal", "United States"],
    [83, "Manowar", "Heavy/Power Metal", "United States"],
    [105, "Virgin Steele", "Heavy Metal/Hard Rock (early); Heavy/Power Metal (later)", "United States"],
    [415, "Brocas Helm", "Epic Heavy Metal", "United States"],
    [3540362562, "Eternal Champion", "Epic Heavy Metal", "United States"],
    [3540494675, "Visigoth", "Heavy Metal", "United States"],
    ]),
  },
  {
    id: "epicdoom", name: "Epic Doom", en: "Epic Doom", genre: "Epic Doom Metal", kern: [r([["doom"], 0.3], [["epic", "mod:epic"], 0.05])],
    seeds: b([
    [34, "Candlemass", "Epic Doom Metal", "Sweden"],
    [256, "Solitude Aeturnus", "Epic Doom Metal", "United States"],
    [75285, "Atlantean Kodex", "Epic Heavy/Doom Metal", "Germany"],
    [734, "Doomsword", "Epic Heavy/Doom Metal", "Italy"],
    [718, "Solstice", "Epic Heavy/Doom Metal", "United Kingdom"],
    [33467, "Isole", "Epic Doom Metal", "Sweden"],
    [2228, "While Heaven Wept", "Epic Progressive/Power/Doom Metal", "United States"],
    [126977, "Procession", "Epic Doom Metal", "Chile"],
    ]),
  },
  {
    id: "power", name: "Power Metal", en: "Power Metal", genre: "Power Metal", kern: [r([["power"], 0.3])],
    seeds: b([
    [159, "Helloween", "Power/Speed Metal", "Germany"],
    [3, "Blind Guardian", "Speed Metal (early); Power Metal (later)", "Germany"],
    [221, "Gamma Ray", "Power/Speed Metal", "Germany"],
    [216, "Stratovarius", "Melodic Power Metal", "Finland"],
    [4, "Iced Earth", "Power/Thrash Metal", "United States"],
    [201, "HammerFall", "Heavy/Power Metal", "Sweden"],
    [306, "Running Wild", "Heavy/Power/Speed Metal", "Germany"],
    [548, "Jag Panzer", "Heavy/Power Metal", "United States"],
    ]),
  },
  {
    id: "speed", name: "Speed Metal", en: "Speed Metal", genre: "Speed Metal", kern: [r([["speed"], 0.25])],
    seeds: b([
    [1103, "Exciter", "Speed Metal", "Canada"],
    [529, "Agent Steel", "Power/Speed/Thrash Metal", "United States"],
    [315, "Razor", "Speed/Thrash Metal", "Canada"],
    [1596, "Living Death", "Thrash/Speed Metal", "Germany"],
    [53941, "Enforcer", "Heavy/Speed Metal", "Sweden"],
    [79718, "Skull Fist", "Heavy/Speed Metal", "Canada"],
    [284, "Liege Lord", "Power/Speed Metal", "United States"],
    [510, "Abattoir", "Power/Speed Metal", "United States"],
    ]),
  },
  {
    id: "hardnheavy", name: "Hard 'n' Heavy", en: "Hard 'n' Heavy", genre: "Heavy Metal/Hard Rock", kern: [r([["hardrock", "glam", "rock"], 0.2])],
    seeds: b([
    [108, "Rainbow", "Hard Rock/Heavy Metal", "United States"],
    [15424, "Scorpions", "Heavy Metal/Hard Rock", "Germany"],
    [16095, "Dokken", "Heavy Metal, Hard Rock", "United States"],
    [544, "W.A.S.P.", "Heavy Metal/Hard Rock", "United States"],
    [4975, "Twisted Sister", "Heavy Metal/Hard Rock", "United States"],
    [1499, "Thin Lizzy", "Hard Rock/Heavy Metal", "Ireland"],
    [195, "Ozzy Osbourne", "Heavy Metal/Hard Rock", "United Kingdom"],
    [93943, "Krokus", "Heavy Metal/Hard Rock", "Switzerland"],
    ]),
  },
  {
    id: "thrash", name: "Thrash Metal", en: "Thrash Metal", genre: "Thrash Metal", kern: [r([["thrash"], 0.35])],
    seeds: b([
    [125, "Metallica", "Thrash Metal (early); Hard Rock (mid); Heavy/Thrash Metal (later)", "United States"],
    [72, "Slayer", "Thrash Metal", "United States"],
    [138, "Megadeth", "Thrash Metal (early/later); Heavy Metal/Rock (mid)", "United States"],
    [70, "Testament", "Thrash Metal", "United States"],
    [173, "Exodus", "Thrash Metal", "United States"],
    [157, "Kreator", "Thrash Metal", "Germany"],
    [419, "Sodom", "Black/Speed Metal (early); Thrash Metal (later)", "Germany"],
    [168, "Overkill", "Thrash Metal, Thrash/Groove Metal", "United States"],
    [155, "Destruction", "Thrash Metal", "Germany"],
    [169, "Anthrax", "Thrash Metal, Groove Metal", "United States"],
    ]),
  },
  {
    id: "doom", name: "Doom Metal", en: "Doom Metal", genre: "Doom Metal", kern: [r([["doom"], 0.4])],
    seeds: b([
    [34, "Candlemass", "Epic Doom Metal", "Sweden"],
    [35, "Saint Vitus", "Doom Metal", "United States"],
    [443, "Pentagram", "Doom Metal", "United States"],
    [256, "Solitude Aeturnus", "Epic Doom Metal", "United States"],
    [99, "Black Sabbath", "Heavy/Doom Metal", "United Kingdom"],
    [1107, "Cathedral", "Doom/Stoner Metal", "United Kingdom"],
    [745, "Reverend Bizarre", "Doom Metal", "Finland"],
    [3540315471, "Pallbearer", "Doom Metal", "United States"],
    ]),
  },
  {
    id: "stoner", name: "Stoner & Sludge", en: "Stoner & Sludge", genre: "Stoner/Sludge Metal", kern: [r([["stoner", "sludge"], 0.3])],
    seeds: b([
    [2891, "Sleep", "Stoner/Doom Metal", "United States"],
    [407, "Electric Wizard", "Doom/Stoner Metal", "United Kingdom"],
    [1703, "Orange Goblin", "Stoner Metal", "United Kingdom"],
    [3540379026, "Monolord", "Stoner/Doom Metal", "Sweden"],
    [14104, "Weedeater", "Doom/Sludge/Stoner Metal", "United States"],
    [519, "Acid King", "Doom/Stoner Metal", "United States"],
    [2931, "High on Fire", "Stoner/Sludge/Doom Metal", "United States"],
    [1624, "Eyehategod", "Sludge/Doom Metal", "United States"],
    ]),
  },
  {
    id: "death", name: "Death Metal", en: "Death Metal", genre: "Death Metal", kern: [r([["death"], 0.4])],
    seeds: b([
    [141, "Death", "Death Metal (early); Progressive Death Metal (later)", "United States"],
    [68, "Morbid Angel", "Death Metal", "United States"],
    [165, "Obituary", "Death Metal", "United States"],
    [7, "Entombed", "Death Metal/Death 'n' Roll", "Sweden"],
    [122, "Dismember", "Death Metal", "Sweden"],
    [234, "Bolt Thrower", "Death Metal", "United Kingdom"],
    [285, "Autopsy", "Death Metal", "United States"],
    [186, "Cannibal Corpse", "Death Metal", "United States"],
    ]),
  },
  {
    id: "melodeath", name: "Melodic Death", en: "Melodic Death", genre: "Melodic Death Metal", kern: [r([["death"], 0.3], [["mod:melodic"], 0.05])],
    seeds: b([
    [43, "At the Gates", "Melodic Death Metal", "Sweden"],
    [8, "Dark Tranquillity", "Melodic Death Metal", "Sweden"],
    [11, "In Flames", "Melodic Death Metal (early); Melodic Groove Metal/Metalcore/Alternative Rock (later)", "Sweden"],
    [150, "Amon Amarth", "Melodic Death Metal", "Sweden"],
    [2332, "Insomnium", "Melodic Death Metal", "Finland"],
    [3306, "Omnium Gatherum", "Melodic Death Metal", "Finland"],
    [106, "Edge of Sanity", "Progressive Death Metal", "Sweden"],
    [183, "Dissection", "Melodic Black Metal, Melodic Death Metal", "Sweden"],
    ]),
  },
  {
    id: "black", name: "Black Metal", en: "Black Metal", genre: "Black Metal", kern: [r([["black"], 0.3])],
    seeds: b([
    [146, "Darkthrone", "Death Metal (early); Black Metal (mid); Black/Doom/Heavy/Speed Metal (later)", "Norway"],
    [67, "Mayhem", "Black Metal", "Norway"],
    [30, "Emperor", "Symphonic Black Metal", "Norway"],
    [75, "Immortal", "Black Metal", "Norway"],
    [184, "Bathory", "Black/Viking Metal, Thrash Metal", "Sweden"],
    [341, "Satyricon", "Black Metal", "Norway"],
    [770, "Gorgoroth", "Black Metal", "Norway"],
    [5173, "Watain", "Black Metal", "Sweden"],
    ]),
  },
  {
    id: "pagan", name: "Folk · Viking · Pagan", en: "Folk · Viking · Pagan", genre: "Folk/Viking Metal", kern: [r([["folk", "viking", "pagan"], 0.3])],
    seeds: b([
    [89, "Moonsorrow", "Black/Folk/Pagan Metal", "Finland"],
    [332, "Ensiferum", "Epic Folk Metal", "Finland"],
    [400, "Primordial", "Celtic Folk/Black Metal", "Ireland"],
    [1071, "Falkenbach", "Black/Folk/Viking Metal", "Germany"],
    [95, "Finntroll", "Blackened Folk Metal", "Finland"],
    [104, "Enslaved", "Progressive Black/Viking Metal", "Norway"],
    [14435, "Týr", "Progressive/Folk Metal", "Denmark"],
    [13991, "Eluveitie", "Folk/Melodic Death Metal/Metalcore, Folk", "Switzerland"],
    ]),
  },
  {
    id: "prog", name: "Progressive Metal", en: "Progressive Metal", genre: "Progressive Metal", kern: [r([["progressive", "mod:progressive"], 0.15])],
    seeds: b([
    [604, "Fates Warning", "Progressive Heavy/Power Metal (early); Progressive Metal (later)", "United States"],
    [340, "Queensrÿche", "Progressive Heavy/Power Metal (early/later); Hard Rock (mid)", "United States"],
    [37, "Dream Theater", "Progressive Metal", "United States"],
    [172, "Symphony X", "Progressive Power Metal", "United States"],
    [694, "Watchtower", "Progressive/Technical Thrash Metal", "United States"],
    [881, "Psychotic Waltz", "Progressive Metal", "United States"],
    [381, "Crimson Glory", "Progressive Heavy/Power Metal", "United States"],
    [38, "Opeth", "Progressive Death Metal, Progressive Rock", "Sweden"],
    ]),
  },
  {
    id: "gothic", name: "Gothic & Symphonic", en: "Gothic & Symphonic", genre: "Gothic/Symphonic Metal", kern: [r([["gothic", "symphonic"], 0.2])],
    seeds: b([
    [191, "Paradise Lost", "Doom/Death Metal, Gothic Metal/Rock", "United Kingdom"],
    [802, "Type O Negative", "Gothic/Doom Metal", "United States"],
    [859, "Tiamat", "Death/Doom Metal (early); Gothic Metal/Rock (later)", "Sweden"],
    [39, "Nightwish", "Symphonic Power Metal (early); Symphonic Metal (later)", "Finland"],
    [1006, "Within Temptation", "Symphonic Metal (early); Symphonic/Alternative Rock (later)", "Netherlands"],
    [164, "Theatre of Tragedy", "Gothic/Doom/Death Metal (early); Industrial/Gothic Metal/Rock (mid); Gothic Metal/Rock (later)", "Norway"],
    [61, "Moonspell", "Gothic Metal", "Portugal"],
    [151, "My Dying Bride", "Doom/Death Metal (early); Gothic/Doom Metal (later)", "United Kingdom"],
    ]),
  },
  {
    id: "groove", name: "Groove Metal", en: "Groove Metal", genre: "Groove Metal", kern: [r([["groove"], 0.15], [["groove", "thrash"], 0.3])],
    seeds: b([
    [77, "Pantera", "Glam/Heavy Metal (early); Groove Metal (later)", "United States"],
    [335, "Machine Head", "Groove/Thrash Metal, Nu-Metal", "United States"],
    [59, "Lamb of God", "Groove Metal/Metalcore", "United States"],
    [334, "Exhorder", "Thrash/Groove Metal", "United States"],
    [154, "Grip Inc.", "Groove Metal", "United States"],
    [18351, "Gojira", "Progressive/Groove/Death Metal", "France"],
    [78, "Sepultura", "Death/Thrash Metal (early); Nu-Metal, Groove/Thrash Metal (later)", "Brazil"],
    [1209, "Prong", "Crossover/Thrash Metal (early/later); Groove/Industrial Metal (mid)", "United States"],
    ]),
  },
]
