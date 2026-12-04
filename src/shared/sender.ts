/**
 * Genre-Sender: kuratierte Referenzbands je Stil (DJ-Wissen).
 * Der Server ordnet die Namen über MA-Suche + Stilprofil eindeutig zu.
 */
export interface GenreSender {
  id: string
  name: string
  en: string
  genre: string // Stilprofil-Vorgabe (MA-Schreibweise)
  bands: string[]
}

export const GENRE_SENDER: GenreSender[] = [
  { id: "heavy", name: "Heavy Metal", en: "Heavy Metal", genre: "Heavy Metal", bands: ["Judas Priest", "Iron Maiden", "Dio", "Saxon", "Accept", "Mercyful Fate", "Armored Saint", "Riot V"] },
  { id: "nwobhm", name: "NWOBHM", en: "NWOBHM", genre: "NWOBHM, Heavy Metal", bands: ["Iron Maiden", "Saxon", "Diamond Head", "Angel Witch", "Tygers of Pan Tang", "Satan", "Raven", "Holocaust"] },
  { id: "epic", name: "Epic & US Metal", en: "Epic & US Metal", genre: "Epic Heavy Metal", bands: ["Manilla Road", "Cirith Ungol", "Omen", "Manowar", "Virgin Steele", "Brocas Helm", "Eternal Champion", "Visigoth"] },
  { id: "power", name: "Power Metal", en: "Power Metal", genre: "Power Metal", bands: ["Helloween", "Blind Guardian", "Gamma Ray", "Stratovarius", "Iced Earth", "HammerFall", "Running Wild", "Jag Panzer"] },
  { id: "speed", name: "Speed Metal", en: "Speed Metal", genre: "Speed Metal", bands: ["Exciter", "Agent Steel", "Razor", "Living Death", "Enforcer", "Skull Fist", "Liege Lord", "Abattoir"] },
  { id: "hardnheavy", name: "Hard 'n' Heavy", en: "Hard 'n' Heavy", genre: "Heavy Metal/Hard Rock", bands: ["Rainbow", "Scorpions", "Dokken", "W.A.S.P.", "Twisted Sister", "Thin Lizzy", "Ozzy Osbourne", "Krokus"] },
  { id: "thrash", name: "Thrash Metal", en: "Thrash Metal", genre: "Thrash Metal", bands: ["Metallica", "Slayer", "Megadeth", "Testament", "Exodus", "Kreator", "Sodom", "Overkill", "Destruction", "Anthrax"] },
  { id: "doom", name: "Doom Metal", en: "Doom Metal", genre: "Doom Metal", bands: ["Candlemass", "Saint Vitus", "Pentagram", "Solitude Aeturnus", "Black Sabbath", "Cathedral", "Reverend Bizarre", "Pallbearer"] },
  { id: "stoner", name: "Stoner & Sludge", en: "Stoner & Sludge", genre: "Stoner/Sludge Metal", bands: ["Sleep", "Electric Wizard", "Orange Goblin", "Monolord", "Weedeater", "Acid King", "High on Fire", "Eyehategod"] },
  { id: "death", name: "Death Metal", en: "Death Metal", genre: "Death Metal", bands: ["Death", "Morbid Angel", "Obituary", "Entombed", "Dismember", "Bolt Thrower", "Autopsy", "Cannibal Corpse"] },
  { id: "melodeath", name: "Melodic Death", en: "Melodic Death", genre: "Melodic Death Metal", bands: ["At the Gates", "Dark Tranquillity", "In Flames", "Amon Amarth", "Insomnium", "Omnium Gatherum", "Edge of Sanity", "Dissection"] },
  { id: "black", name: "Black Metal", en: "Black Metal", genre: "Black Metal", bands: ["Darkthrone", "Mayhem", "Emperor", "Immortal", "Bathory", "Satyricon", "Gorgoroth", "Watain"] },
  { id: "pagan", name: "Folk · Viking · Pagan", en: "Folk · Viking · Pagan", genre: "Folk/Viking Metal", bands: ["Moonsorrow", "Ensiferum", "Primordial", "Falkenbach", "Finntroll", "Enslaved", "Týr", "Eluveitie"] },
  { id: "prog", name: "Progressive Metal", en: "Progressive Metal", genre: "Progressive Metal", bands: ["Fates Warning", "Queensrÿche", "Dream Theater", "Symphony X", "Watchtower", "Psychotic Waltz", "Crimson Glory", "Opeth"] },
  { id: "gothic", name: "Gothic & Symphonic", en: "Gothic & Symphonic", genre: "Gothic/Symphonic Metal", bands: ["Paradise Lost", "Type O Negative", "Tiamat", "Nightwish", "Within Temptation", "Theatre of Tragedy", "Moonspell", "My Dying Bride"] },
  { id: "groove", name: "Groove Metal", en: "Groove Metal", genre: "Groove Metal", bands: ["Pantera", "Machine Head", "Lamb of God", "Exhorder", "Grip Inc.", "Gojira", "Sepultura", "Prong"] },
]
