import { beforeAll, describe, expect, test } from "bun:test"
import { db, metaSetzen } from "../src/server/cache"
import { titelFuer } from "../src/server/verifikation"
import { stilProfil } from "../src/shared/stil"

// Band mit acht Studioalben: früh Thrash, Mitte Heavy, spät wieder Thrash. Alles liegt im Cache – kein Netz nötig.
const ID = 880001, JAHRE = [1985, 1986, 1988, 1990, 1994, 1997, 2004, 2010]
const album = (i: number) => ID * 10 + i
const beste = 5 // 1997

beforeAll(() => {
  const jetzt = Date.now()
  db.run("INSERT OR REPLACE INTO ma_name (name_key, ma_id, name, genre, country, seen_at) VALUES ('phasenband', ?, 'Phasenband', 'Thrash Metal (early/later); Heavy Metal (mid)', 'Germany', ?)", [ID, jetzt])
  db.run("INSERT OR REPLACE INTO yt_channel (ma_id, channel_id, channel_name, evidence, verified_at) VALUES (?, 'kanal', 'Phasenband', 4, ?)", [ID, jetzt])
  JAHRE.forEach((jahr, i) => {
    db.run("INSERT OR REPLACE INTO ma_release (album_id, ma_id, title, type, year, reviews, rating, tracks_fetched_at) VALUES (?, ?, ?, 'Full-length', ?, 20, ?, ?)", [album(i), ID, `Album ${jahr}`, jahr, i === beste ? 95 : 80, jetzt])
    for (let t = 1; t <= 4; t++) {
      db.run("INSERT OR REPLACE INTO ma_track (album_id, pos, title, title_key, duration) VALUES (?, ?, ?, ?, 240)", [album(i), t, `Lied ${jahr} Nr ${t}`, `lied ${jahr} nr ${t}`])
      db.run("INSERT OR REPLACE INTO yt_track (ma_id, video_id, album_id, title_key, channel_id, video_title, duration, verified_at) VALUES (?, ?, ?, ?, 'kanal', ?, 240, ?)", [ID, `v${jahr}-${t}`, album(i), `lied ${jahr} nr ${t}`, `Lied ${jahr} Nr ${t}`, jetzt])
    }
  })
  metaSetzen(`ma:disko:${ID}`)
})

const jahre = async (wunsch: Parameters<typeof titelFuer>[1]) => new Set((await titelFuer(ID, { quellen: new Set(["ma"]), anzahl: 8, ...wunsch })).map((t) => t.year!))
const heavy = { profil: stilProfil("Heavy Metal"), treue: "streng" as const }
const thrash = { profil: stilProfil("Thrash Metal"), treue: "streng" as const }

describe("Albumwahl", () => {
  test("Heavy-Sender: nur Alben der Heavy-Phase; Thrash-Sender: nur die Thrash-Alben", async () => {
    for (let i = 0; i < 5; i++) {
      for (const j of await jahre({ tor: heavy })) expect([1990, 1994, 1997]).toContain(j)
      for (const j of await jahre({ tor: thrash })) expect([1985, 1986, 2004, 2010]).toContain(j)
    }
    expect((await jahre({ tor: heavy })).size).toBeGreaterThan(0)
  })
  test("der Titel trägt den Stil seiner Zeit, nicht den der ganzen Band", async () => {
    for (const t of await titelFuer(ID, { tor: thrash, quellen: new Set(["ma"]), anzahl: 8 })) expect(t.stil).toBe("Thrash Metal")
    expect((await titelFuer(ID, { bestesAlbum: true, tor: heavy, quellen: new Set(["ma"]), anzahl: 1 }))[0]!.stil).toContain("Heavy Metal")
  })
  test("Geheimtipp: immer das beste Album zuerst", async () => {
    for (let i = 0; i < 10; i++) {
      const t = await titelFuer(ID, { bestesAlbum: true, quellen: new Set(["ma"]), anzahl: 1 })
      expect(t[0]!.year).toBe(1997)
    }
  })
  test("zuletzt gespielte Alben kommen erst wieder, wenn nichts anderes da ist", async () => {
    const zuletzt = new Set([album(beste), album(0), album(1)])
    for (let i = 0; i < 10; i++) {
      const t = await titelFuer(ID, { zuletzt, quellen: new Set(["ma"]), anzahl: 1 })
      expect(zuletzt.has(t[0]!.albumId!)).toBe(false)
    }
    expect((await titelFuer(ID, { zuletzt: new Set(JAHRE.map((_, i) => album(i))), quellen: new Set(["ma"]), anzahl: 1 })).length).toBe(1)
  })
})
