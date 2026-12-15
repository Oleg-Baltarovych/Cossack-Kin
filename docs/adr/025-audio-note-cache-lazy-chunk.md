# 025. Audio: Karplus–Strong note cache in JS, live nodes for the rest, one lazy `audio` chunk, read-only inputs

- Status: Accepted (owner, 2026-12-15; plan M7 approved with Q1–Q12 defaults). Refines [005](005-procedural-folk-audio.md) (how instruments are synthesized, render mode) and SPEC §7, §12.4
- Date: 2026-12-15
- Builds on: [001](001-pixi-world-react-dom-ui.md), [002](002-pure-core-analytic-advance.md), [003](003-capacitor-web-first.md), [011](011-continuous-world.md), [016](016-device-preferences-outside-game-state.md), [023](023-save-decode-in-a-boot-chunk.md)

## Context
- ADR 005 says Karplus–Strong "on Web Audio". A feedback loop through `DelayNode` is clamped to at least one render quantum (128 samples; WPT `delay-time-clamping`), so node-graph KS cannot pitch above ≈ 375 Hz at 48 kHz — most of the bandura and tsymbaly range.
- ADR 005 left the render mode (live vs pre-rendered files) to an M7 measurement. A full loop as PCM in memory is 17–35 MB per theme; files mean a codec, +MB of APK and streaming through `<audio>`.
- Prod start is 472 765 B against the fixed 491 000 B ceiling (M7 AC ≤ 487 000); audio must not grow the start. Autoplay policy forbids an `AudioContext` before a gesture.
- Render and audio only react to store events; `src/core` stays pure (ADR 002).

## Decision
- **Note cache:** plucked strings (bandura, kobza, tsymbaly) are Karplus–Strong computed **in JS** into seeded `Float32Array` note buffers (24 kHz, mono, ≤ 1.5 s, one buffer per 3 semitones + `playbackRate`), played by `AudioBufferSourceNode`. Generation runs in slices ≤ 4 ms (idle callback, `setTimeout` fallback); a note whose buffer is not ready is skipped, never awaited. Buffers total ≤ 8 MB.
- **Live nodes** for the rest: sopilka / reed flute — oscillators + LFO vibrato + breath noise; drone, trembita, surma — saw through lowpass; bubon, kettle drums — noise buffers + pitch-dropping sine. Reverb — `ConvolverNode` with an algorithmic IR at quality `med`/`high`, a cheap echo at `low` (follows the render quality tier). No `AudioWorklet` (module path vs strict CSP, bundle cost, no gain).
- **Pre-rendered files only as a fallback** behind gate G1 (M7-05): taken only if measured `renderCapacity` > 15 % (CPU ×4) or the owner rejects the sound; then a separate decision on codec and dependency. Default: no audio files, nothing fetched, CSP unchanged.
- **Chunks:** the start holds only `ui/audioHost.ts` (first `pointerdown`/`keydown` → one `import()` of chunk `audio`, only if a volume > 0). Each land's song is its own lazy chunk. All mix, tempo, ramp, limit and scene numbers live in `src/audio/config.ts` (not `src/content/`: not balance, and the chunk must stay lazy).
- **Buses:** `music` («Музика»), `ambience` + `sfx` («Звуки») → master → `DynamicsCompressor` limiter → output. Slider 0 = bus disconnected and its scheduler idle; both 0 = context `suspended`. Every gain change on a sounding node is a ramp ≥ `MIX.minRampMs`. Pause: ramp master to silence, then `suspend()`; resume at zero master, then ramp up. Background = `visibilitychange`/`pagehide` (no `@capacitor/app` unless the device shows audio playing in the background).
- **Inputs are read-only:** store events via `store.onEvents((events, byPlayer) => …)` (offline/`StateReplaced` batches stay silent); scene via a new getter `WorldApp.soundScene()` → `{ land, camX, viewW, minutes, weather, water }` polled at 4 Hz; scaffold knocks via `WorldApp.onCue(l)`; the rewarded-ad host calls `AudioControl.hush(on)`. Audio never writes the store, never touches `src/core`. Its scheduler is its own 50 ms timer with a 300 ms look-ahead on `ctx.currentTime`; the 10 Hz game loop is untouched. The land view (M5-19) plays the land shown.
- **Budgets (SPEC §12.4):** `renderCapacity` ≤ 15 % at CPU ×4 in the worst scene; main-thread audio ≤ 0.5 ms per scheduler tick; frame fps/CPU with audio within measurement noise; prod start Δ ≤ 400 B for M7; chunk `audio` ≤ `AUDIO_CHUNK_CEILING_BYTES` (measured + 2 KB); `check:dist` fails on `AudioContext` in the start chunk (`audioInStart`); offline render: peak ≤ −1 dBFS, DC ≤ 0.001, click metric ≤ the M7-05 threshold.

## Alternatives considered
- KS on nodes (`DelayNode` feedback) — capped at ≈ 375 Hz by the render-quantum clamp; unusable for the melody range.
- `AudioWorklet` KS — real-time per-sample cost on the audio thread, a separate module file under strict CSP, more bundle; buffers give the same timbre for cached notes.
- Pre-rendered OGG/M4A loops (ADR 005 option) — +5–10 MB APK, a codec or a new dependency, melodies no longer editable as code; kept only as the G1 fallback.
- Audio in the start bundle or created at boot — breaks the start budget and the autoplay policy.

## Consequences
- Positive: full pitch range for plucks at low CPU (buffer playback); 0 MB of assets; melodies edited as data; start grows only by the gesture loader; audio cannot desync or mutate the economy.
- Negative / trade-offs: a short silence for notes whose buffer is still generating on the first seconds; ≤ 8 MB of buffers in memory; tone quality still the main risk (agent cannot listen) — G1 and owner listening gates; a debug-only `OfflineAudioContext` render hook (`__CK_AUDIO__.render`) sits beside the single live `AudioContext` owner.
- Follow-ups: rule `.claude/rules/audio.md` on the debug `OfflineAudioContext` (M7-16); `docs/content-sources.md` rows per melody (M7-06/07); `@capacitor/app` only if M7-11 shows background audio on Android; audio focus and iOS — M9.
