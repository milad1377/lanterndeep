# 🏮 Lanterndeep — The Cartographer's Maze

[![make.fun bounty](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/milad1377/lanterndeep/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/milad1377/lanterndeep/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)

An original maze game built for the make.fun bounty
[Make the best maze game](https://make.fun/bounty/best-maze-game-20261212-1200).

You are a mapmaker with a lantern, charting a maze no one has drawn. Your map
**fills in as you explore**. Find the 🗝 brass key, then reach the glowing
**EXIT** door — while racing the 👻 **ghost cartographer**, a rival who already
knows the shortest route and walks it at a steady, beatable pace. Every wrong
turn is ground the ghost gains on you.

## How to play

- **Move:** Arrow keys / WASD, click (or tap) a passage to walk there, or swipe.
- **Goal:** grab the brass key (level 2+), then reach the EXIT before the ghost.
- **Timed and counted:** the HUD shows ⏱ time, 👣 moves and ◎ par (the shortest
  possible route). Finish, stay near par, and beat the ghost for ★★★.
- **🪔 Lantern oil** brightens your light for 14 seconds, pushing back the fog.
- **🗺 Map fragments** chart a chunk of the dark; collect all 3 to reveal the
  whole map.
- **✦ Hint (H)** traces the route for 4 seconds — but costs +5s, and the ghost
  does not wait. **P** pauses, **R** restarts, **M** mutes.
- **Levels** grow from 15×11 to 31×19 and beyond: more loops and route choices,
  a faster ghost, thinner light. Three difficulties: Apprentice, Cartographer,
  Master. Mazes are seeded and guaranteed solvable — replay any of them with
  `?seed=your-seed&level=3`.

## Run it

Static files, no build step, no network requests, all sound synthesised with
WebAudio in code:

```sh
node serve.ts        # then open http://localhost:8080
```

Hand-in (copies `game/` + `screenshots/` to `/output` and writes
`dossier.json`):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `game/index.html` + `game/style.css` — page shell
- `game/src/maze-generator.js` — seeded maze generation, loops, pickup placement
- `game/src/ghost-racer.js` — shortest paths, par, the ghost cartographer
- `game/src/cartographer-game.js` — game loop, fog of war, minimap, HUD, screens
- `game/src/lantern-audio.js` — synthesised WebAudio sound
- `main.ts` — hand-in program; `vendor/makefun-game.ts` — kit library, unchanged

MIT licensed — see [LICENSE](LICENSE).
