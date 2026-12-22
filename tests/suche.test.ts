import { expect, test } from "bun:test"
import { db } from "../src/server/cache"
import { ordneTreffer } from "../src/server/quellen/ma"

test("Suche: bei Namensvettern steht die bekanntere Band vorn, Teiltreffer bleiben dahinter", () => {
  const stimme = db.query("INSERT OR REPLACE INTO ma_similar (ma_id, similar_id, score) VALUES (?, ?, ?)")
  stimme.run(990001, 990072, 300) // viele nennen die kalifornische Band
  stimme.run(990002, 990072, 200)
  stimme.run(990003, 990015, 4)
  stimme.run(990004, 990099, 9000) // bekannt, heißt aber anders
  const treffer = [
    { maId: 990099, name: "Dragonslayer" },
    { maId: 990015, name: "Slayer" },
    { maId: 990072, name: "Släyer" },
    { maId: 990098, name: "Beerslayer" },
  ]
  expect(ordneTreffer(treffer, "slayer").map((b) => b.maId)).toEqual([990072, 990015, 990099, 990098])
})
