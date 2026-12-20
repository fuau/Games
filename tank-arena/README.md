# Tank Arena — 3D Browser Multiplayer

A 3D multiplayer arcade tank game built with **Three.js** and an **authoritative Node.js + WebSockets server**, designed for instant desktop and mobile browser play.

## Features
- **Public Quick-Play Matchmaking + AI Bot Backfill:** Players automatically match into active rooms (up to 8 humans) with smart line-of-sight AI bots filling empty slots up to 6 tanks.
- **Free-for-All Point Rush (2:30 Matches):** `+1` Coin, `+3` Elimination, and `+2` Kill Bounty Star dropped at elimination sites.
- **Arena Power-Ups:**
  - **Shield (Cyan):** Absorbs 1 full shell hit with an orbiting dome.
  - **Speed Boost (Emerald):** +45% movement speed with speed trails.
  - **Rapid Fire (Orange):** 2x fire rate + faster shells.
- **Tactile Combat & Feedback:** Floating nameplates/HP bars, hit-flash, barrel recoil, particle explosions, procedural Web Audio SFX, kill feed, spawn invulnerability, and anti-wall-clipping shot checks.
- **Cross-Platform Controls:** Desktop (`WASD` / Arrows + exact turret-height Mouse Aim + Left Click / `Space`) and auto-detected Mobile dual virtual sticks + `FIRE` button.

## Quick Start
```bash
npm install
npm run build
npm start
```
Then open **http://localhost:3000** in two or more browser tabs (or from phones on the same Wi-Fi using your computer's local IP).

## Development & Tests
- Run automated gameplay & multiplayer tests: `npm run test:sim`
- Run Vite hot-reload dev server alongside backend: run `npm start` in one terminal and `npm run dev` in another (`http://localhost:5173`).
