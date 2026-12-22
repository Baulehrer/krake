# 🐙 KRAKE – Kaufis Radio für Ausgewählten Krach & Entdeckungen

> Technische Doku (Deutsch). Die Übersicht auf Englisch steht in der [README](../README.md).

Ein DJ für Rock und Metal. Du nennst eine Band (z. B. **Dio**) oder ein Genre, und KRAKE spielt endlos **wirklich passende** Musik: bewährte Größen, tiefere Verwandte und echte Geheimtipps 💎. Grundlage sind die Nutzerempfehlungen und Albumwertungen von [Metal Archives](https://www.metal-archives.com). Gespielt werden nur Titel, die KRAKE auf YouTube einer verifizierten MA-Diskografie zuordnen konnte.

Nachfolger von KMR 1.5.0 (archiviert: Tag `v1.5.0-final` im alten Repo).

## Aufbau

```
Browser (eine HTML-Datei, Alpine.js)          Docker-Container „krake“ (Bun)
├─ DJ-Kern: Bewertung, Set-Planer, Lernen  ⇄  ├─ Metal Archives (höfliche Warteschlange, Cache)
├─ Likes, Verlauf, Merkliste: IndexedDB       ├─ YouTube-Suche + YT-Music-Radio (youtubei.js)
├─ YouTube-Player (Video optional)            ├─ music-map · Deezer (Bekanntheit)
└─ Lyrics direkt von LRCLIB                   └─ SQLite-Cache für alle Hörer gemeinsam
```

Der Server kennt **keine Nutzer**. Alles Persönliche bleibt im Browser (Export/Import als JSON in den Einstellungen).

### Schnellstart (seit 2.2.0)

Beim Senderstart holt der DJ **gleichzeitig** die Kandidaten und schon einen Titel einer Startband (Genre-Sender: eine der Genre-Bands). Was zuerst spielbar ist, läuft. Den Rest der Warteschlange plant der DJ, sobald die Kandidaten da sind. Der erste Titel geht als `eilig=1` an `/api/titel`: Er überholt in der MA-Warteschlange alles andere und lädt höchstens eine neue Trackliste. Der Server wärmt außerdem beim Start die Startbands aller Genre-Sender vor. Kalte Bands: vorher 7–23 s bis zum ersten Titel, jetzt etwa 2–3 s. Den Fortschritt zeigt ein Ring um die drehende Platte (Phasen: Bands suchen → Titel prüfen → Platte auflegen). Die Browser-Konsole meldet `[KRAKE] Start in x s`.

### Genre-Sender (seit 2.3.0)

Jeder Genre-Sender in `src/shared/sender.ts` hat **feste Startbands** (MA-ID, Genre, Land): Beim Start wird nichts gesucht, also kann dabei auch nichts scheitern. Dazu kommt ein harter **Kern**: Eine Band gehört nur dazu, wenn ihr MA-Genre die Kernstile in ausreichendem Anteil enthält (z. B. Epic Doom: Doom ≥ 30 % *und* Epic ≥ 5 %; Epic & US Metal: Epic ≥ 8 % *oder* US-Band mit ≥ 60 % Heavy/Power). Der Kern gilt auch für „große Namen“: Iron Maiden läuft bei Heavy Metal und NWOBHM, aber nicht bei Epic oder Doom. Prüfen mit `bun run pruefstand -- --genre epicdoom --titel 30`.

### So findet KRAKE Musik (seit 2.5.0)

1. **Quellen** schlagen verwandte Bands vor (siehe „DJ-Quellen“).
2. **Beziehungsnetz** (`src/server/netz.ts`): Zufallswege ab den Startbands über alle bekannten Verbindungen („Random Walk with Restart“). Das Ergebnis wird durch die allgemeine Vernetzung einer Band geteilt, sonst gewännen immer Iron Maiden und Metallica. So tauchen auch Verwandte auf, die niemand direkt zur Startband empfohlen hat. Ein Durchlauf dauert etwa 20 ms.
3. **Tiefgang** (`src/server/aufwaermen.ts`): Ohne Diskografie kennt KRAKE keine Wertung. Der Server lädt sie für die aussichtsreichsten Bands eines Senders nach, abwechselnd mit deren eigenen Nachbarn. Hörer haben immer Vorrang, der Abstand zwischen MA-Abrufen bleibt gleich. Stand: `/api/status` → `tiefgang`.
4. **Stil-Tor mit Phasen** (`src/shared/stil.ts`): „Thrash Metal (early/later); Heavy Metal/Rock (mid)“ wird in Phasen zerlegt. Eine Band ist dabei, wenn eine Phase passt, gespielt werden dann nur Alben aus dieser Zeit. MA nennt zu den Phasen keine Jahre; KRAKE schätzt sie aus der Reihenfolge der Studioalben. In Übergangszeiten sagt „streng“ nein. Angezeigt und gelernt wird der Stil des Albums, nicht der ganzen Band.
5. **💎-Wert 0–100** (`src/dj/bewertung.ts`): bestes Album (vorsichtig gewertet) × Unbekanntheit (für sich und im Vergleich zur Szene) × Stil × Nähe. Ab 50 ist eine Band ein Geheimtipp, aber nur, solange sie bei dir noch nie lief.
6. **Rollen** (`src/dj/planer.ts`): „Große Namen“ ab Bekanntheit 0,6 · „Tiefer gegraben“ darunter · 💎 nur Geheimtipps. Geheimtipps stellen sich mit ihrem besten Album vor, die Startband wechselt die Alben durch.
7. **Spuren**: Ein 👍 für einen 💎 macht ihn zur Nebenstartband (Gewicht 0,35). Seine Nachbarn rücken sofort nach oben, höchstens drei Spuren zugleich und nur, wenn sie zum Sender passen. Selbst eingereihte Songs bleiben dabei stehen.

Bekanntheit kommt von Last.fm, sonst ListenBrainz, sonst Deezer. Passt die Deezer-Zahl nicht zum Rest (gleichnamige Bands!), vergleicht KRAKE die Albumtitel mit Metal Archives.

### Neu in 3.0

**Kenn ich schon** (`DJ.kenneIch`, Taste `K`): Die Band kommt nie mehr als 💎, sonst ändert sich für sie nichts (kein Like, kein Dislike). War sie dir als 💎 vorgeschlagen worden, lernt der DJ daraus: Die Bekanntheitsgrenze für Geheimtipps (`gemGrenze` in `src/dj/geschmack.ts`) sinkt vom Startwert 0,52 zum mittleren Ruhm der gemeldeten Bands, nach vier Meldungen um die halbe Strecke, nie unter 0,2. Zurücknehmen geht mit demselben Knopf oder unter Entdeckungen → Bewertungen.

**Tauchgang** (`src/dj/tauchgang.ts`, Taste `T`): zwölf Titel, jeder unbekannter als der vorige. Tiefe = 1 − Ruhm, angezeigt als 0–1000 m; Ruhm ist die Bekanntheit, mindestens aber der Ruf in der Szene (viele MA-Reviews). Der Pool wird in zwölf Tiefenfenster geteilt, die sich nicht überlappen. Deshalb geht es auch dann nur abwärts, wenn mehrere Titel gleichzeitig geplant werden. Im unteren Drittel kommen nur 💎, solange es welche gibt. Findet ein Fenster keinen spielbaren Titel, fällt der Schritt weg. Stil-Tor und Quellen gelten wie sonst. Unter 20 Bands oder ohne Gefälle in der Bekanntheit gibt es keinen Tauchgang. Der Tiefenmesser zeigt die Tiefe auch ohne Tauchgang.

**Sender speichern und teilen** (`src/web/app/stationen.ts`, `src/dj/teilen.ts`): Gespeichert wird im Browser (IndexedDB `stationen`, im Export enthalten). Der Link trägt den ganzen Sender hinter dem `#`; diesen Teil schickt der Browser nie an einen Server. Geschmack und Verlauf stehen nicht darin. Beim Öffnen wird jeder Wert geprüft und begrenzt, Regeln von Genre-Sendern kommen immer aus KRAKE, nie aus dem Link.

**Ganzes Album** (`GET /api/album/<Album-ID>?band=…&ab=0&n=3`): liefert ein Album stückweise in Originalreihenfolge, damit der erste Song sofort läuft. Intros gehören hier dazu. Es gelten dieselben geprüften Kanäle wie sonst; was dort fehlt, wird ausgelassen und gemeldet („8 von 9 Titeln gefunden“). Danach macht der Sender weiter. Lief keiner, startet der Sender dieser Band.

**Sperrwörter:** Wörter wie „talk“, „sleep“ oder „cover“ sortieren Interviews und Fan-Cover aus. Bis 2.6 trafen sie auch echte Songs („Don't Talk to Strangers“) und alle Coverversionen, etwa 3 % der Titel im Bestand. Jetzt zählt der Songtitel selbst nicht mehr mit.

### Ansichten und Krake

Die Kopfzeile hat **Radio · Archiv · Entdeckungen**, dazu den Knopf **Sender** und das Zahnrad für die **Einstellungen** (am Handy vier Tabs unten). Im Radio schaltet ein Umschalter oben in der Bühne zwischen **Vinyl · Video · Lyrics · Liste**. Das Video ist eine normale Ansicht: Der YouTube-Player liegt fest positioniert über dem Platzhalter `.video-platz`, denn ein iframe lädt neu, sobald man es im DOM verschiebt. In der Transportleiste steht, welcher Sender läuft (Genre, Band oder „Nur diese Band“). Ein Klick darauf öffnet das Seitenfeld **Sender**. „Warum läuft das?“ und „Als Nächstes“ stehen ab 1200 px in der rechten Spalte, darunter im Seitenfeld **jetzt**. Im Video sitzt rechts unten ein Vollbild-Knopf. Im Vollbild zeigt eine Leiste Titel, Album, ⏮ ⏯ ⏭ und die Zeit; sie blendet sich nach 2,5 s ohne Mausbewegung aus. Wo der Browser kein Element-Vollbild kann (iPhone), füllt ein Kinomodus per CSS den Bildschirm. Das YouTube-iframe bekommt `pointer-events: none`, damit Klicks bei KRAKE ankommen. Ein einfacher Klick wartet 230 ms, damit ein Doppelklick die Musik nicht kurz anhält. Automatische YouTube-Untertitel werden abgeschaltet. Ein Klick auf die **Krake** lässt sie abtauchen (`DJ.geheimtippJetzt()`): Der nächste Titel ist ein 💎 Geheimtipp.

Das **Archiv folgt dem Radio**: Läuft eine neue Band, zeigt das offene Archiv sie automatisch. Wer selbst eine andere Band öffnet (Suche, ähnliche Band), löst es vom Radio. „Läuft gerade: …“ holt es zurück.

### Aufbau der Oberfläche (seit 2.6.0)

Jeder Baustein steht genau einmal im Code. `src/web/html-teile.ts` setzt die Vorlagen beim Bauen zusammen: `<!-- @teil pfad name="wert" -->` ersetzt `{{name}}`, die Form mit ` : -->` und `<!-- /@teil -->` füllt zusätzlich `{{inhalt}}`. Fehlende oder unbekannte Parameter brechen den Bau ab.

| Ort | Inhalt |
|---|---|
| `src/web/main.ts` | setzt nur zusammen: Felder und Module → Alpine-Komponente `krake` |
| `src/web/app/zustand.ts` | alle reaktiven Felder und der Typ `App` (jede Modulfunktion hat `this: App`) |
| `src/web/app/*.ts` | `grund` (Start, Helfer) · `themen` · `quellen` · `suche` · `sender` · `wiedergabe` · `video` · `feedback` · `lyrik` · `archiv` · `daten` · `tasten` · `tauchgang` · `album` · `stationen` |
| `src/web/teile/*.html` | eine Datei je Ansicht, dazu Kopfzeile, Transport, Tab-Leiste, Seitenfelder (`blaetter.html`) |
| `src/web/teile/bausteine/` | `titelzeile` · `leer` (leere Ansicht) · `blatt` (Seitenfeld) · `jetzt` · `warum` · `tiefe` · `naechste` |
| `src/web/styles/` | `tokens` (feste Größen) → `themes` (Farben) → `base` → `bausteine` → `huelle` (Rahmen) → `ansichten` |

Seitenfelder sind echte `<dialog>`-Elemente: am Rechner rechts, am Handy von unten. Den Fokus und Esc übernimmt der Browser. Schließen geht auch mit Klick daneben und am Handy durch Wischen nach unten.

`tests/oberflaeche.test.ts` hält das so: Schriftgrößen nur aus `tokens.css`, keine ungenutzten Klassen, Texte, Symbole oder Variablen, als Emoji nur 🤘 und 💎, jede in einer Vorlage aufgerufene Funktion existiert, und in allen 9 Designs erreicht die Schrift einen Kontrast von 4,5 : 1.

## Starten

```bash
bun install
bun run build          # dist/index.html (eine Datei, ~290 kB)
bun run start          # http://localhost:3000
```

Docker:

```bash
docker compose up -d --build                               # lokal, Port 3000
docker compose -f docker-compose.proxy.yml up -d --build   # hinter Caddy im Netz „webproxy“
```

Die gebaute `dist/index.html` funktioniert auch direkt geöffnet. Unter Einstellungen → Server-Adresse trägst du dann den KRAKE-Server ein.

### Caddy (Vorschlag für später, nicht aktiv)

```
krake.baulehrer.de {
    encode zstd gzip
    reverse_proxy krake:3000
}
```

## Umgebungsvariablen

| Variable | Vorgabe | Bedeutung |
|---|---|---|
| `KRAKE_PORT` | `3000` | Port |
| `KRAKE_DB_PATH` | `./data/krake-cache.sqlite` | gemeinsamer Cache |
| `KRAKE_MA_ABSTAND_MS` | `2000` | Mindestabstand zwischen MA-Abrufen |
| `KRAKE_AUFWAERMEN` | `1` | Aufwärm-Crawler in Leerlaufzeiten (`0` = aus) |
| `KRAKE_TIEFGANG_PRO_TAG` | `4000` | so viele Abrufe darf der Tiefgang höchstens am Tag machen |
| `KRAKE_MA_TRANSPORT` | `auto` | Abrufweg zu MA: `auto`, `curl`, `scrapling` oder `fetch` |
| `KRAKE_MA_RESERVE_MIN` | `30` | so lange bleibt `auto` nach einer curl-Sperre bei Scrapling |
| `KRAKE_SCRAPLING_URL` | `http://localhost:3100` | Adresse des Scrapling-Dienstes |
| `KRAKE_USER_AGENT` | Chrome-UA | User-Agent für MA |
| `KRAKE_LASTFM_KEY` | – | Last.fm-API-Schlüssel; **Last.fm verlangt dafür inzwischen ein Pro-Abo**. Ohne Schlüssel ist die Quelle „Last.fm“ aus. In `.env` eintragen, nie committen. |
| `KRAKE_LISTENBRAINZ` | `1` | `0` schaltet ListenBrainz/MusicBrainz ab |
| `KRAKE_LISTENBRAINZ_TOKEN` | – | optional: ListenBrainz-Token (für nicht-kommerzielle Nutzung kostenlos, nach Login unter listenbrainz.org/settings). Nur für die Top-Songs nötig; ähnliche Bands und Hörerzahlen gehen ohne. In `.env`, nie committen. |
| `KRAKE_KONTAKT` | – | optional: Kontaktadresse im User-Agent für MusicBrainz/ListenBrainz (beide bitten darum) |

### Zugang zu Metal Archives

MA sitzt hinter Cloudflare, und Cloudflare unterscheidet Clients am TLS-/HTTP2-Fingerabdruck. Bun-fetch wird abgewiesen (403-Challenge). KRAKE nutzt deshalb das System-`curl` (im Image enthalten). Für den Fall, dass MA auch curl sperrt, gibt es einen optionalen Dienst mit Chrome-Fingerabdruck (Scrapling/curl_cffi, ~700 MB).

Im Standardmodus `auto` schaltet KRAKE bei einer curl-Sperre selbst auf Scrapling um, bleibt dort `KRAKE_MA_RESERVE_MIN` Minuten und probiert dann wieder curl. Läuft der Dienst nicht, bleibt alles wie bei reinem curl. Welcher Weg gerade aktiv ist, zeigt `/api/status`.

```bash
docker compose --profile scrapling up -d --build   # curl + automatische Reserve
```

Getestet am 04.12.2026: curl und Chrome-Fingerabdruck erreichen MA vom Rechner und von der Server-IP (HTTP 200).

## Entwickeln & prüfen

```bash
bun run test        # Parser, Stil-Tore, YouTube-Bewertung, DJ-Regeln, Oberfläche
bun run typecheck
bun run pruefstand -- --start "Dio" --titel 50 --server http://localhost:3000
bun run pruefstand -- --genre doom --titel 40 --entdecker 0.7 --md
bun run v1-import   # öffentliche Daten aus dem KMR-1-Cache übernehmen
```

Der **DJ-Prüfstand** spielt den echten DJ ohne Oberfläche durch und gibt die Titelfolge mit Kennzahlen aus: Stil-Fit, verschiedene Bands, Geheimtipp-Quote, Startband-Anteil und Länder.

`bun scripts/dj-vergleich.ts --server …` misst die Bandauswahl auf 8 festen Sendern in wenigen Sekunden (ohne YouTube, ohne neue MA-Abrufe). Mit `--mass-schreiben`/`--mass` lassen sich zwei Versionen mit denselben Bekanntheitszahlen vergleichen, mit `--antworten datei` wird die Serverantwort gespeichert und später ohne Server wiederverwendet. `dj-pruefstand.ts` spielt echte Folgen und meldet Stars in „Tiefer gegraben“, Songs aus stilfremden Phasen und die Albumwechsel der Startband.

## Bedienung

| Taste | Wirkung |
|---|---|
| Leertaste | Play/Pause |
| `N` / → | nächster Titel |
| `L` | Like (Song merken, Band öfter) |
| `D` | Dislike-Menü (Song · Band seltener · Band nie) |
| `K` | „Kenn ich schon“ für die laufende Band an/aus |
| `T` | Tauchgang starten / auftauchen |
| `V` | Vinyl ⇄ Video |
| `F` / Doppelklick ins Video | Video-Vollbild an/aus (Klick ins Video = Play/Pause) |
| `/` | Suche |
| `1`–`4` | Radio-Ansicht: Vinyl · Video · Lyrics · Liste |
| `5` / `6` / `7` | Archiv · Entdeckungen · Einstellungen |
| `S` | Seitenfeld „Sender“ (Esc schließt) |
| ← / → auf dem Fortschrittsbalken | 5 s zurück / vor |
| Wischen auf der Platte (Handy) | links = weiter, rechts = zurück |
| Klick auf die Krake | Krake taucht ab: nächster Titel ist ein 💎 Geheimtipp aus dem Pool |

## DJ-Quellen (Einstellungen → „DJ-Quellen“)

Jede Quelle schlägt verwandte Bands vor und lässt sich einzeln an- und ausschalten („nur diese“ schaltet alle anderen aus).
Die Sicherheitstore bleiben immer an: Jede Band wird einer MA-ID zugeordnet, muss zum Stil passen und wird nur von YouTube-Kanälen
gespielt, die ihre MA-Diskografie tragen.

| Id | Quelle | Woher | Was sie beiträgt |
|---|---|---|---|
| `ma` | Metal Archives | MA „Similar artists“, 2 Sprünge | Hauptquelle, von Fans abgestimmt |
| `bz` | ListenBrainz | MusicBrainz-ID über die MA-Adresse, dann `similar-artists`, `popularity` | offene Hörer-Verwandtschaft · Hörerzahlen (Bekanntheit, Kult-Faktor) · Top-Songs (mit Token); ohne Schlüssel, 1 Abruf/s |
| `lf` | Last.fm | `artist.getsimilar`, `getinfo`, `gettoptracks` | Hörer-Verwandtschaft · Bekanntheit (Hörer) · Kult-Faktor (Abspielungen je Hörer, bis +20 %) · Top-Songs werden bevorzugt |
| `rz` | Rezensenten | MA-Reviews der 3 meistbesprochenen Alben | in Reviews genannte Vergleichsbands · von Rezensenten hervorgehobene Songs werden bevorzugt |
| `mu` | Musiker-Netz | MA-Bandseite „See also“ | Bands mit gemeinsamen Musikern (aktuell > früher > nur live) |
| `lb` | Labelkollegen | MA-Labelkatalog (nur Labels ≤ 400 Releases) | gleiches kleines Label, ±3 Jahre um das Album |
| `mm` | music-map | gnod-Daten | breiter Kontext |
| `dz` | Deezer | „related artists“, Fans | Kontext + Bekanntheit |
| `yt` | YouTube-Radio | YouTube-Music-Radio aus deinen Likes | Klangnähe |
| `fe` | Festival-Filter | Line-ups Keep It True / Hammer of Doom | **Filter:** nur Bands, die dort gespielt haben; mit der Startband auf einem Plakat = verwandt |

Beispiele: nur `lf` = reine Last.fm-Verwandtschaft · nur `fe` (Keep It True) = Festival-Sender · `ma` + `fe` = Dio-Verwandte, die auf dem KIT standen.
Langsame Quellen (Musiker, Labels, Reviews) liefern beim ersten Mal wenig und laden im Hintergrund nach. Ab dem nächsten Abruf (alle ~8 Titel) sind sie voll da.

API: `/api/kandidaten?seeds=…&quellen=ma,lf,fe&fest=kit,hod` · `/api/quellen` (verfügbare Quellen + Festivals) ·
Prüfstand: `bun scripts/dj-pruefstand.ts --start "Dio" --quellen ma,fe --fest kit`.

Festival-Daten neu erzeugen: `bun scripts/festivals-holen.ts` (holt die Line-ups aus der deutschen Wikipedia und ordnet die Bands
MA-IDs zu; mehrdeutige Namen über gegenseitige MA-Empfehlungen der Festival-Bands, dann Stil, dann kleinste MA-ID).

## Datenquellen

Metal Archives (Bands, Empfehlungen, Diskografien, Wertungen, Reviews, Labels) · YouTube · music-map.com · Deezer API · Last.fm API · ListenBrainz/MusicBrainz (MetaBrainz Foundation) · LRCLIB (Songtexte).

Festival-Line-ups in `src/server/daten/festivals.json` stammen aus den Wikipedia-Artikeln
[Keep It True](https://de.wikipedia.org/wiki/Keep_It_True) und [Hammer of Doom](https://de.wikipedia.org/wiki/Hammer_of_Doom)
(Autoren siehe Versionsgeschichte), Lizenz [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); die Datei steht unter derselben Lizenz.
