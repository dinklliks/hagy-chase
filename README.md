# חאגאי: המרדף

A small football chase for the phone, held sideways. You dribble at the goal and score while Hagy, the referee, runs you down: if he touches you, or sees you tackle inside his vision cone (the yellow wedge on the grass), it's a yellow card. Two yellows make a red, and the run is over. The longer you go without a goal, the faster he gets. Fill the "חאגאי" meter (dribbling, near-misses, goals) and press it to freeze him for 3 seconds, at the price of making him a little faster for the rest of the run.

Everything runs in the browser: no server, no account. A static site (Vite and TypeScript, no framework), one canvas for the pitch and plain DOM for the HUD and screens.

## Controls

| | Phone (sideways) | Keyboard |
|---|---|---|
| Run | Thumb anywhere on the left half: a joystick appears under it | WASD or arrows |
| Kick | The kick button: a tap is a short kick, a hold charges a shot | Space (tap or hold) |
| Tackle | Kick without the ball, next to an opponent who has it | Space |
| "חאגאי" | The "חאגאי" button, once it lights up | E |
| Pause | The pause button (or leave the page) | |

Held upright, the game asks you to turn the phone and pauses.

## Develop

Node 24 (the version the deploy uses).

```sh
npm install
npm run dev       # dev server with hot reload
npm test          # Vitest, plain Node (no browser)
npm run build     # tsc (it's also the lint: unused locals and parameters fail it), then vite build into dist/
npm run preview   # serve dist/
```

`BASE_PATH` sets the path the built site is served from (default `/`), e.g. `BASE_PATH=/hagy-chase/ npm run build`.

Where things are:

- `src/game/`: the simulation, pure and seeded (`sim.ts` steps a run in fixed 1/120 s sub-steps). Every number to tune is in `src/game/tuning.ts`.
- `src/render/`: the canvas (`canvas.ts`, the 3/4 camera in `camera.ts`), the bobbleheads and Hagy's face, and the effects: `particles.ts` (goal confetti, card bursts and flash, steam, dust, from a fixed pool) and `quality.ts` (drops the particle level when frames run slow, and calms the effects under the system's reduced-motion setting).
- `src/input/`, `src/ui/`: keyboard, touch controls, HUD and screens. `src/loop.ts` is the frame loop and pause.
- `src/content.ts`: the one file to edit for faces, voices, quotes and characters.
- `tests/`: one test file per module.

## Preview deploy

Every push to `main` runs `.github/workflows/deploy.yml`: `npm ci`, `npm test`, a build with `BASE_PATH: /hagy-chase/`, then `dist/` force-pushed as a single commit to the `gh-pages` branch. The preview is at `https://dinklliks.github.io/hagy-chase/`.

One-time setup on GitHub: create the repo `dinklliks/hagy-chase`, push `main`, wait for the first run of the workflow, then set Settings > Pages > Source to "Deploy from a branch", `gh-pages`, `/ (root)`. When the game moves to its own domain, `BASE_PATH` becomes `/`.

Saved data lives in `localStorage` under keys starting with `chase:` (today only `chase:muted`). The preview shares its origin (`dinklliks.github.io`) with the other games there, which use their own prefixes.

## Faces

`hagyPhoto` and each character's `photo` in `src/content.ts` name a picture in `public/img/`. Without one (as now), the game draws a face for Hagy and a silhouette for everyone else. Like voice clips, a photo of a real person is committed only once that person has agreed: everything in `public/` ships with the site and stays in the repo's history.

## Sounds

Every sound is a named slot (`kick`, `goal`, `whistle`, `red-card`, `caught`, `hagy`, `freeze`, `stall`; see `SLOT_GENERIC` in `src/audio.ts`). A slot plays the group's voice clip from `voices` in `src/content.ts` (files in `public/sounds/voices/`), or a generic sound from `public/sounds/generic/` when it has no clip or the clip won't load or decode. Slots with no generic sound stay silent. Generic sounds and voice clips download on page load, and everything is decoded with Web Audio on the first tap or key. Mute is saved in `localStorage` under `chase:muted`.

Generic sounds (24 kHz mono WAV). The first three are copied from chagai2, which took them from the original game; the rest are synthesized here:

| File | Used for | Source | Author | License |
|---|---|---|---|---|
| `whistle-short.wav` | `whistle` (yellow card) | Cut from [218318 referee whistle blow, gymnasium](https://commons.wikimedia.org/wiki/File:218318_splicesound_referee-whistle-blow-gymnasium.wav) (originally [Freesound #218318](https://freesound.org/people/SpliceSound/sounds/218318/)) | SpliceSound | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `whistle-long.wav` | `red-card` | Same recording, the steady part of the blow stretched to ~1.2 s | SpliceSound | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `crowd-ooh.wav` | `caught` | Synthesized for the original game by its `scripts/make-sounds.mjs` (no CC0 crowd "ooh" recording was found) | the original game | self-generated, no third-party rights |
| `kick.wav` | `kick` | Synthesized by `scripts/make-sounds.mjs`: a falling low thump with a contact click | this game | self-generated, no third-party rights |
| `net.wav` | `goal` | Synthesized by `scripts/make-sounds.mjs`: a soft thud, then swept, fluttering noise for the mesh | this game | self-generated, no third-party rights |
| `cheer.wav` | `freeze` (the crowd reacting to Hagy freezing) | Synthesized by `scripts/make-sounds.mjs`: a few dozen "aah" voices through vowel formants, roar noise and claps | this game | self-generated, no third-party rights |
| `hagy-burst.wav` | `hagy` (the "חאגאי" power) | Synthesized by `scripts/make-sounds.mjs`: a rising whoosh and buzz into a ringing chord | this game | self-generated, no third-party rights |

`stall` has no generic sound; the HUD hint shows it.

To rebuild the synthesized ones, run `node scripts/make-sounds.mjs` (seeded, so it writes the same files every time; it doesn't touch the three copied ones). To rebuild the copied three, use `scripts/make-sounds.mjs` in the original game's repo (`dinklliks/chagai-yellow-card`) with the source WAV from the Commons page above.

Voice clips: none yet. A clip of a real person goes into `public/sounds/voices/` (and so into the public repo and its history) only once that person has agreed; until then the game plays the generic sound, or nothing, for that slot.
