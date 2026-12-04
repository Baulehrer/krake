# 🐙 KRAKE

**Kaufi's Radio for Awesome Kick-ass & Exploration**: an endless rock and metal radio that plays like a DJ who knows the scene.

Type a band (say **Dio**) or a genre, press play, and KRAKE keeps going for hours. It mixes the big names, their deeper relatives and real **hidden gems 💎**. Every track fits the style you started with. A Dio station will never drift into death metal.

![KRAKE playing a Dio station](docs/screenshots/radio.jpg)

## What makes it different

- **Picks by real fan knowledge.** Suggestions come from the "similar artists" votes and album ratings on [Metal Archives](https://www.metal-archives.com), cross-checked with music-map and Deezer.
- **Hidden gems.** Highly rated bands that few people know get a 💎. You choose how adventurous it gets, from *Classics* to *Hidden gems!*
- **Tells you why.** Every track comes with a short explanation, for example *Dio → Black Sabbath → Witchfinder General*.
- **Learns from you.** 👍 saves the song and plays the band more often. 👎 lets you skip the song, play the band less, or never play it again.
- **Five views:** spinning vinyl, list, synced lyrics, a band archive with discography and members, and your discoveries. Video is optional.
- **Desktop, tablet and phone.** Installable as an app (PWA), with 9 metal themes.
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

KRAKE reaches Metal Archives through `curl`. If Metal Archives ever starts blocking it, add a small helper that looks like a normal browser. KRAKE then switches to it on its own:

```bash
docker compose --profile scrapling up -d --build
```

Music plays through YouTube's embedded player. The first start of a new band takes a few seconds, because KRAKE fetches politely, with one request every 2 seconds. After that, everything comes from the cache.

## Keyboard

`Space` play/pause · `N` next · `L` like · `D` dislike · `V` video · `/` search · `1`–`5` views

## More

The technical documentation (in German) is in [docs/TECHNIK.md](docs/TECHNIK.md). It covers architecture, settings, tests and the DJ test bench.

Data sources: Metal Archives · YouTube · music-map.com · Deezer · LRCLIB (lyrics). KRAKE is a private hobby project and is not affiliated with any of them.
