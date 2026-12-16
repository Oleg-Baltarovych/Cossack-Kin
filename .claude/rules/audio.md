---
paths:
  - "src/audio/**"
---
# Audio rules — SPEC §7

- `AudioManager` is the only owner of the live `AudioContext` (the debug `OfflineAudioContext` render hook, `__CK_AUDIO__.render`, is the one exception); created after the first user gesture; suspended on `visibilitychange` hidden (fade first; a late background timer → the next call suspends once the fade is over on the audio clock) and at once on `pagehide`/`freeze`, resumed on `pageshow`/visible (resume when `state !== 'running'`: iOS has `interrupted`); touch activation comes on pointerup/touchend/click — wake on those too; both volumes 0 → suspended and the chunk not loaded (`@capacitor/app` only if the device pass needs it — M7 Q8).
- ADR 025: plucked strings (Karplus–Strong) are computed in JS into seeded note buffers (a `DelayNode` in a cycle is clamped to ≥ 128 samples); sopilka, drone, percussion are live nodes. All audio code is the lazy `audio` chunk loaded on the first gesture (+ one song chunk per land) — never import `src/audio/` from start code (`check:dist` `audioInStart`). No `Math.random` — seeded noise.
- Audio reads only: store batches via `onEvents` (no sound from `OfflineApplied`/`StateReplaced` batches), `WorldApp.soundScene()`, `WorldApp.onCue`; it never changes game state. Mix, tempo and ramp numbers live in `src/audio/config.ts`.
- Polyphony limit: max 3 identical SFX at once; SFX names are a typed union matching SPEC §7.3.
- Crossfade 1.5 s for village / day-night / holiday changes. Ambience volume follows what the camera sees.
- Music: public-domain folk melodies or original compositions only — no modern recordings or other people's arrangements. Record sources in `docs/content-sources.md`; sample libraries need a license entry in `docs/art/LICENSES.md`.
- No clicks (gain ramps, never jump gain to 0) and no clipping (master limiter).
- The `audio` chunk's fixed name comes from its entry file `src/audio/audio.ts` — never a vite `codeSplitting` group for it (a group wraps the chunk in the bundler runtime: +~50 B start and a `__vite__mapDeps` entry); `ui/audioHost.ts` is start code under the M7 Δ ≤ 400 B (398 used at M7-03), so its additions need bytes found first.
- Gain changes go through the manager's `glide` (cancel → `setValueAtTime(value now)` → ramp): the value now comes from its own line tracker, never `param.value` (what it reads mid-automation differs between engines). `.value` is written only on a new node before it sounds.
- Voices (`voices.ts`) serve the live scheduler and the offline render alike: change the graph there, never in one path only. A source node's `stop()` works once — a voice that may be extended (the held drone) stops through `after()`, not at note time.
- Fill `AudioBuffer`s with `getChannelData(i).set(pcm)` (`copyToChannel` wants `Float32Array<ArrayBuffer>`: a cast); a `ConvolverNode` IR must be at the context's sample rate.
- `pnpm audio:render` reads `dist-test/`: rebuild (`--build`) after any `src/audio/` change. Its click gate masks `CLICK.onsetMs` after pluck/bubon onsets in the full mix (their noise burst is as steep as a click) and checks a stem of the sustained voices unmasked (a step beside a pluck); a click on either is a bug — a gain step, not a threshold to raise. `--tag <name>` writes a new WAV beside one the owner is listening to. The WAV differs run to run by ±1 LSB on ~0.01 % of samples (Chromium): compare metrics, not hashes.
- Tool/e2e code that waits in the page passes a function, never a string: the build's CSP has no `unsafe-eval`.
- Day/night of the music: tempo and muted parts in the scheduler (`NightVariant`), level and reverb send through `mood.ts` `moodControl` (preset once, then glides) — never set the music input or reverb send directly. A part muted at night is a separate `Part` id (Khortytsia's `fill`); the melody part is never muted (test).
- The song starts once its opening's buffers are made (`NoteCache.ready(song, NOTE_CACHE.openingSec)`); ask readiness only through `ready` — `get` queues a miss at the front (a side effect). The music's mood follows the variant once per scheduler tick (`onTick`), not per note.
