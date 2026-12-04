import { Database } from "bun:sqlite"
import { mkdirSync } from "node:fs"
import { dirname } from "node:path"

/** EINE Datenbank für alle öffentlichen Daten (keine Nutzerdaten – die liegen im Browser). */
const pfad = process.env.KRAKE_DB_PATH || "./data/krake-cache.sqlite"
if (pfad !== ":memory:") mkdirSync(dirname(pfad), { recursive: true })

export const db = new Database(pfad, { create: true })
db.run("PRAGMA journal_mode = WAL")
db.run("PRAGMA synchronous = NORMAL")
db.run("PRAGMA busy_timeout = 5000")

db.run(`CREATE TABLE IF NOT EXISTS ma_name (
  name_key TEXT NOT NULL, ma_id INTEGER NOT NULL, name TEXT NOT NULL,
  genre TEXT NOT NULL DEFAULT '', country TEXT NOT NULL DEFAULT '', formed_in TEXT,
  seen_at INTEGER NOT NULL, PRIMARY KEY (name_key, ma_id))`)
db.run("CREATE INDEX IF NOT EXISTS idx_ma_name_id ON ma_name(ma_id)")

db.run(`CREATE TABLE IF NOT EXISTS ma_band (
  ma_id INTEGER PRIMARY KEY, name TEXT NOT NULL, genre TEXT, country TEXT, location TEXT,
  formed_in TEXT, status TEXT, years_active TEXT, themes TEXT, label TEXT,
  logo_url TEXT, photo_url TEXT, members_json TEXT, fetched_at INTEGER NOT NULL)`)

db.run(`CREATE TABLE IF NOT EXISTS ma_similar (
  ma_id INTEGER NOT NULL, similar_id INTEGER NOT NULL, score INTEGER NOT NULL,
  PRIMARY KEY (ma_id, similar_id))`)
db.run("CREATE INDEX IF NOT EXISTS idx_ma_similar_to ON ma_similar(similar_id)")

db.run(`CREATE TABLE IF NOT EXISTS ma_release (
  album_id INTEGER PRIMARY KEY, ma_id INTEGER NOT NULL, title TEXT NOT NULL, type TEXT NOT NULL,
  year INTEGER, reviews INTEGER NOT NULL DEFAULT 0, rating INTEGER,
  cover_url TEXT, release_date TEXT, label TEXT, tracks_fetched_at INTEGER)`)
db.run("CREATE INDEX IF NOT EXISTS idx_ma_release_band ON ma_release(ma_id)")

db.run(`CREATE TABLE IF NOT EXISTS ma_track (
  album_id INTEGER NOT NULL, pos INTEGER NOT NULL, title TEXT NOT NULL, title_key TEXT NOT NULL,
  duration INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (album_id, pos))`)

db.run(`CREATE TABLE IF NOT EXISTS yt_channel (
  ma_id INTEGER NOT NULL, channel_id TEXT NOT NULL, channel_name TEXT NOT NULL,
  evidence INTEGER NOT NULL, verified_at INTEGER NOT NULL, PRIMARY KEY (ma_id, channel_id))`)

db.run(`CREATE TABLE IF NOT EXISTS yt_track (
  ma_id INTEGER NOT NULL, video_id TEXT NOT NULL, album_id INTEGER, title_key TEXT NOT NULL,
  channel_id TEXT NOT NULL, video_title TEXT NOT NULL, duration INTEGER NOT NULL,
  verified_at INTEGER NOT NULL, PRIMARY KEY (ma_id, video_id))`)

db.run(`CREATE TABLE IF NOT EXISTS mm_similar (
  from_key TEXT NOT NULL, to_name TEXT NOT NULL, to_key TEXT NOT NULL, weight REAL NOT NULL, rank INTEGER NOT NULL,
  PRIMARY KEY (from_key, to_key))`)

db.run(`CREATE TABLE IF NOT EXISTS dz_artist (
  name_key TEXT PRIMARY KEY, dz_id INTEGER, name TEXT, fans INTEGER, fetched_at INTEGER NOT NULL)`)
db.run(`CREATE TABLE IF NOT EXISTS dz_related (
  dz_id INTEGER NOT NULL, to_name TEXT NOT NULL, to_key TEXT NOT NULL, fans INTEGER NOT NULL, rank INTEGER NOT NULL,
  PRIMARY KEY (dz_id, to_key))`)

/** Zeitstempel für „schon geholt“ / „fehlgeschlagen“ – Schlüssel z. B. „ma:disco:163“. */
db.run("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, at INTEGER NOT NULL, ok INTEGER NOT NULL DEFAULT 1)")

db.run("CREATE TABLE IF NOT EXISTS such_cache (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
db.run("CREATE TABLE IF NOT EXISTS art (url TEXT PRIMARY KEY, content_type TEXT NOT NULL, body BLOB NOT NULL, fetched_at INTEGER NOT NULL)")

/** Nachfrage – steuert den Aufwärm-Crawler. */
db.run("CREATE TABLE IF NOT EXISTS nachfrage (ma_id INTEGER PRIMARY KEY, hits INTEGER NOT NULL, last_at INTEGER NOT NULL)")

export const TAG = 24 * 60 * 60 * 1000

export function metaFrisch(key: string, ttl: number, nurErfolg = false): boolean {
  const row = db.query("SELECT at, ok FROM meta WHERE key = ?").get(key) as { at: number; ok: number } | null
  if (!row) return false
  if (nurErfolg && !row.ok) return false
  return Date.now() - row.at < ttl
}

export function metaFehler(key: string, ttl: number): boolean {
  const row = db.query("SELECT at, ok FROM meta WHERE key = ?").get(key) as { at: number; ok: number } | null
  return !!row && !row.ok && Date.now() - row.at < ttl
}

export function metaSetzen(key: string, ok = true): void {
  db.run("INSERT OR REPLACE INTO meta (key, at, ok) VALUES (?, ?, ?)", [key, Date.now(), ok ? 1 : 0])
}

export function nachfrage(maId: number): void {
  db.run(
    "INSERT INTO nachfrage (ma_id, hits, last_at) VALUES (?, 1, ?) ON CONFLICT(ma_id) DO UPDATE SET hits = hits + 1, last_at = excluded.last_at",
    [maId, Date.now()],
  )
}
