# Echo Serpent

A neon snake arcade game in the browser. You are a glowing serpent on a
synthwave grid: eat light, chain combos, close loops around territory, and
survive the ghosts of your own past runs.

**Play: https://n1k1tha-dotcom.github.io/echo_serpent/** — public, HTTPS, built
and deployed from `main` by GitHub Pages.

## Modes

| Mode | Rules |
| --- | --- |
| Endless | Walls wrap; speed climbs with level. |
| Classic | Hard walls, and hazards join the board each level. |
| Maze | Pillar fields from the start. |
| Timed | 60 seconds; each bite buys you more time. |

## Mechanics

- **Ouroboros loops** — sliding into your own tail does not kill you. The loop
  closes and every cell it walls off becomes claimed territory: food inside is
  collected, the claim scores, and the zone is a safe haven from ghosts.
- **Ghost snakes** — each finished run is replayed as a ghost on that mode's
  board (two most recent runs, stored locally). Their bodies are deadly.
- **Length as currency** — spend body segments mid-run: dash forward (3),
  freeze the world for 2 seconds (4), or drop a ghost-cutting wall behind you
  (2). You can never spend below four segments.
- **Rule roulette** — every five foods a random rule takes over: mirrored
  controls, wrapping walls, fleeing food, downward gravity, or the board
  collapsing inward.
- **Power-ups** — surge, slow-mo, shield and double points, plus golden food and
  shrinking poison. Combos pay a bonus; best scores are kept per mode.

## Controls

- Arrows / WASD to steer, `Space` or `P` to pause, `R` to retry on game over.
- `X` dash, `C` freeze time, `V` drop a wall.
- Touch: swipe on the board, or use the on-screen d-pad and ability buttons.

## Run

```sh
bun install --frozen-lockfile
bun run dev
```

Requires Bun 1.3.14 (see `.bun-version`). Vite runs the app at
`http://127.0.0.1:5197`.

## Publish

Pushing to `main` runs `.github/workflows/pages.yml`. It builds the static site
with `bun run build:pages` into `dist/pages` and publishes it to GitHub Pages at
`/echo_serpent/`. `vite.pages.config.ts` sets that base path and leaves out the
Cloudflare Worker plugin, so only the game ships. Run `bun run build:pages`
locally to reproduce the deployed bundle in `dist/pages`.

## Verify

```sh
bun run typecheck
bun test tests/engine.test.ts
bun run build
```

`tests/engine.test.ts` covers the rules engine: growth and scoring, wrapping,
wall/self death, shields, poison, combos, levels, timed mode, loop claiming,
each length ability, ghost collisions, claimed-zone safety and rule mutations.

## Layout

- `index.html`, `src/game/main.ts` — shell, HUD, overlays, input and the loop.
- `src/game/engine.ts` — pure game state: movement, food, powers, rules,
  loops, ghosts and abilities.
- `src/game/renderer.ts` — Canvas 2D neon artwork, territory, ghosts, particles.
- `src/game/audio.ts` — small WebAudio synth for effects and the music loop.
- `src/game/style.css` — the neon theme and responsive layout.

## Legacy

`src/client`, `src/shared`, `src/worker` and `tests/simulation.test.ts` hold an
earlier multiplayer arena prototype that is not part of Echo Serpent. They are
kept only for reference and are still covered by the project typechecks.
