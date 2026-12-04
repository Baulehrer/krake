/**
 * Übernimmt die öffentlichen Daten aus dem KMR-1.5-Cache als Startbestand.
 * Aufruf: bun src/server/v1-import.ts [pfad/zu/radio_cache.sqlite]
 * Ähnlichkeiten und Diskografien werden NICHT als „frisch“ markiert: V1 kannte nur die Top-20-Nachbarn
 * und keine Albumwertungen – KRAKE holt beides bei Bedarf vollständig nach.
 */
import { Database } from "bun:sqlite"
import { db } from "./cache"
import { merkeNamen } from "./quellen/ma"
import { parseYear } from "../shared/normalize"

const pfad = process.argv[2] || `${process.env.HOME}/Projects/apps/radio/radio_cache.sqlite`
const alt = new Database(pfad, { readonly: true })

const namen = alt.query("SELECT ma_id AS maId, name, COALESCE(genre,'') AS genre, COALESCE(country,'') AS country, formed_in AS formedIn FROM ma_artists").all() as any[]
const knoten = alt.query("SELECT ma_id AS maId, name, COALESCE(genre,'') AS genre, COALESCE(country,'') AS country, formed_in AS formedIn FROM graph_nodes").all() as any[]
const aehnlich = alt.query("SELECT similar_ma_id AS maId, similar_name AS name, COALESCE(similar_genre,'') AS genre, COALESCE(similar_country,'') AS country FROM ma_similar").all() as any[]
merkeNamen([...knoten, ...aehnlich, ...namen].filter((b) => b.name))

let n = { kanten: 0, alben: 0, titel: 0, kanaele: 0, videos: 0 }
db.transaction(() => {
  for (const e of alt.query("SELECT ma_id, similar_ma_id, score FROM ma_similar UNION SELECT from_ma_id, to_ma_id, score FROM graph_edges").all() as any[]) {
    db.run("INSERT OR IGNORE INTO ma_similar (ma_id, similar_id, score) VALUES (?, ?, ?)", [e.ma_id, e.similar_ma_id, e.score ?? 0]); n.kanten++
  }
  for (const r of alt.query("SELECT * FROM ma_releases").all() as any[]) {
    db.run(
      `INSERT OR IGNORE INTO ma_release (album_id, ma_id, title, type, year, reviews, rating, cover_url, release_date, label, tracks_fetched_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [r.album_id, r.ma_id, r.title, r.release_type, parseYear(r.release_year), r.review_count ?? 0, r.rating >= 0 && r.review_count > 0 ? r.rating : null,
       r.cover_url || null, r.release_date || null, r.label || null, r.tracks_fetched_at],
    ); n.alben++
  }
  const pos = new Map<number, number>()
  for (const t of alt.query("SELECT * FROM ma_tracks ORDER BY album_id, rowid").all() as any[]) {
    const p = (pos.get(t.album_id) ?? 0) + 1
    pos.set(t.album_id, p)
    db.run("INSERT OR IGNORE INTO ma_track (album_id, pos, title, title_key, duration) VALUES (?, ?, ?, ?, ?)", [t.album_id, p, t.title, t.title_key, t.duration]); n.titel++
  }
  for (const k of alt.query("SELECT * FROM ma_youtube_channels").all() as any[]) {
    db.run("INSERT OR IGNORE INTO yt_channel (ma_id, channel_id, channel_name, evidence, verified_at) VALUES (?, ?, ?, ?, ?)", [k.ma_id, k.channel_id, k.channel_name, k.evidence_count, k.verified_at]); n.kanaele++
  }
  for (const v of alt.query("SELECT * FROM ma_youtube_tracks").all() as any[]) {
    db.run(
      "INSERT OR IGNORE INTO yt_track (ma_id, video_id, album_id, title_key, channel_id, video_title, duration, verified_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [v.ma_id, v.video_id, v.album_id ?? null, v.title_key, v.channel_id, v.video_title, v.duration, v.verified_at],
    ); n.videos++
  }
})()
console.log(`V1-Import: ${namen.length + knoten.length} Bandnamen, ${n.kanten} Ähnlichkeiten, ${n.alben} Releases, ${n.titel} Tracks, ${n.kanaele} Kanäle, ${n.videos} Videos`)
