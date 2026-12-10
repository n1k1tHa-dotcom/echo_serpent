# Changelog

Notable changes to Echo Serpent. Entries follow
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[semantic versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Pause screen summary of score, length, level and elapsed time.
- Social share metadata and a 1392×752 share card (`public/og.jpg`).
- CI workflow running the typecheck, the rules-engine tests and the build.
- GitHub Pages deployment of the static game at
  https://n1k1tha-dotcom.github.io/echo_serpent/, with a `build:pages` script
  and its own workflow.

## [0.1.0] - 2026-12-07

### Added

- Four modes on a wrapping 24×24 neon grid: Endless, Classic, Maze and Timed.
- Ouroboros loops: closing a loop around your own tail claims every enclosed
  cell as safe territory and scores the area.
- Ghost snakes: the two most recent runs per mode replay as deadly ghosts,
  stored locally, cuttable by dropped walls.
- Length as currency: dash (3 segments), freeze time (4) and drop a wall (2),
  never spending below four segments.
- Rule roulette: mirrored controls, wrapping walls, fleeing food, gravity and an
  inward-collapsing board, roulette every five foods.
- Food types (light, golden, poison), four power-ups (surge, slow, shield,
  double) and a combo multiplier.
- Levels, per-mode best scores, pause and game-over summaries, run statistics.
- Neon Canvas 2D renderer with territory, ghosts, particles, screen shake and a
  shield aura, plus a small WebAudio synth with a music loop and mute toggle.
- Keyboard/WASD, swipe, on-screen d-pad and touch ability controls.
- 23 rules-engine unit tests covering growth, collisions, powers, loops,
  abilities, ghosts and rule mutations.

### Changed

- Renamed the project from LUMEN to Echo Serpent, including the browser title,
  logo, package name and local-storage keys (`echo.*`).
