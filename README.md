# 🐙 KRAKE

**Kaufi's Radio for Awesome Kick-ass & Exploration**: an endless rock and metal radio that plays like a DJ who knows the scene.

Type a band (say **Dio**) or a genre, press play, and KRAKE keeps going for hours. It mixes the big names, their deeper relatives and real **hidden gems 💎**. Every track fits the style you started with. A Dio station will never drift into death metal.

![KRAKE playing a Dio station](docs/screenshots/radio.jpg)

## What makes it different

- **Picks by real fan knowledge.** Suggestions come from the "similar artists" votes and album ratings on [Metal Archives](https://www.metal-archives.com), cross-checked with music-map and Deezer.
- **Build your own DJ.** In the settings you switch each source on or off: Metal Archives, ListenBrainz, Last.fm, comparisons in reviews, shared musicians, label mates, music-map, Deezer, YouTube radio. A festival filter plays only bands that were on the bill of *Keep It True* or *Hammer of Doom*.
- **Hidden gems.** KRAKE walks the network of related bands and gives a 💎 to those with a strong album that hardly anyone knows. Like one, and it follows the trail to its neighbours. You choose how adventurous it gets, from *Classics* to *Hidden gems!* Click the kraken and it dives for one right away.
- **Dive.** Press `T` for a set of twelve tracks that starts with the big names and goes deeper with every song, down to bands hardly anyone knows. A depth gauge shows how far down you are.
- **"I know this band."** One click and a band never comes back as a 💎. The more gems you already know, the deeper KRAKE digs.
- **Whole albums.** Play any album from the archive, or the one the current song is from, in its original order. Then the station carries on.
- **Your own stations.** Save a station under your own name and share it with a link. The link holds the station itself, so nothing is stored on the server.
- **Tells you why.** Every track comes with a short explanation, for example *Dio → Black Sabbath → Witchfinder General*.
- **Learns from you.** 👍 saves the song and plays the band more often. 👎 lets you skip the song, play the band less, or never play it again.
- **Strict genre stations.** 17 curated stations, from NWOBHM to Epic Doom. Each one has a hard core rule, so Iron Maiden never shows up on an Epic Doom station. The style is checked per album, so a heavy metal station skips a band's thrash years.
- **Radio, archive, discoveries.** The radio switches between spinning vinyl, video, synced lyrics and the queue. The archive shows discography and members, and follows the band that is playing.
- **Desktop, tablet and phone.** Same controls everywhere: panels slide in from the side on a computer and from the bottom on a phone. Installable as an app (PWA), with 9 metal themes (default: the light "Plattenhülle").
- **Private by design.** Likes and history stay in your browser. The server only caches public music data.

| Queue and history | Band archive |
|---|---|
| ![List view](docs/screenshots/list.jpg) | ![Archive view](docs/screenshots/archive.jpg) |

| Themes (Frostbite, Hair Metal '84, Plattenhülle (light), Gold Record) | On the phone |
|---|---|
| ![Themes](docs/screenshots/themes.jpg) | ![Phone](docs/screenshots/phone.jpg) |

## Run it with Docker

```bash
git clone https://github.com/Baulehrer/krake.git
cd krake
docker compose up -d --build
```

Then open **http://localhost:3000**, search for a band and enjoy.

KRAKE uses open listening data from [ListenBrainz](https://listenbrainz.org) without any key. Optional extras go into a file `.env` next to `docker-compose.yml`:

```bash
# free for non-commercial use, after login at https://listenbrainz.org/settings – adds each band's top songs
KRAKE_LISTENBRAINZ_TOKEN=your-token
# Last.fm now requires a Pro subscription for API keys
KRAKE_LASTFM_KEY=your-key
```

KRAKE reaches Metal Archives through `curl`. If Metal Archives ever starts blocking it, add a small helper that looks like a normal browser. KRAKE then switches to it on its own:

```bash
docker compose --profile scrapling up -d --build
```

Music plays through YouTube's embedded player. The first start of a new band takes a few seconds, because KRAKE fetches politely, with one request every 2 seconds. After that, everything comes from the cache.

## Keyboard

`Space` play/pause · `N` next · `L` like · `D` dislike · `K` I know this band · `T` dive · `S` station · `V` video · `F` fullscreen · `/` search · `1`–`7` views

## More

The technical documentation (in German) is in [docs/TECHNIK.md](docs/TECHNIK.md). It covers architecture, settings, tests and the DJ test bench.

Data sources: Metal Archives · YouTube · music-map.com · Deezer · ListenBrainz/MusicBrainz · Last.fm · LRCLIB (lyrics). KRAKE is a private hobby project and is not affiliated with any of them.

Festival line-ups are taken from the German Wikipedia articles [Keep It True](https://de.wikipedia.org/wiki/Keep_It_True) and [Hammer of Doom](https://de.wikipedia.org/wiki/Hammer_of_Doom), licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). `src/server/daten/festivals.json` is shared under the same license.
