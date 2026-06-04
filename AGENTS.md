# AGENTS.md — Constellation Tracer

Guidance for AI agents and developers working in this repo. Captures the intent,
architecture, and the decisions (and their rationale) behind the current code.

## What this app is

A calming, single-purpose React Native app: the user drags a finger from star to
star to trace a constellation, designed as a mindless activity for deep-breathing /
down-regulation. When the last star is connected, the camera zooms out and a
white line-art picture of the traced shape fades in.

It is a faithful re-creation of an existing **Unity** "Constellation" interactive
skill (from the Mightier app). The Unity prefab + scripts are the source of truth
for behavior, geometry, and styling.

### Reference material
- Reference videos: `Constellation_01/02/03_landscape.mp4` (gameplay starts a few
  seconds in, on the blue background — that blue screen is what we recreate).
- Unity source: `C:\dev\MightierApp Analytics\Assets\Hub\InteractiveSkills\Skills\Constellation`
  - Scripts: `ConstellationInteractiveSkill.cs`, `StarController.cs`,
    `ConstellationData.cs`, `ConstellationTutorial.cs` — the behavioral ground truth.
  - `Prefabs/Constellations/*.prefab` — 20 constellations (star positions + indices).
  - `Textures/` — completion artwork + `circle.png`, `Outline_Circle 1.png`, `Glow.png`, etc.

## The mechanic (decoded from the Unity scripts)

- Each constellation is N stars, each with an `index` = the connection order (0..N-1).
- Only **two** stars are active at once: the **anchor** (current, white filled disc)
  and the **target** (next index, magenta pulsing ring `rgb(255,60,216)`, with a soft halo;
  turns white while the finger hovers it).
- Press the anchor, drag to the target. A glowing white line follows the finger.
  Release on the target → it becomes the new anchor, the next index appears as the new
  target, and the **camera pans** to the midpoint of the new active pair (~1.5s).
- Already-connected stars remain as small white discs. Stars beyond the target are hidden
  (progressive reveal — you never see the whole shape until the end).
- Final connection → completion: stars + lines fade, camera zooms out
  (`size 3 → 6`) to the centroid over 2s, then the white line-art completion image
  (10.24×10.24 world units centered at origin) fades to α0.8 over 3s and holds.
- A tutorial hand animates anchor→target on the first segment only.

### Requirement deltas vs Unity
- **No instruction text** — the "Connect stars" caption was dropped to match the
  reference video (the tutorial hand conveys the mechanic instead).
- **Remove "Stay Blue"** (the Unity heart-rate/biofeedback half — not implemented here).
- Add a **debug menu** to launch any of the 20 constellations; removable for shipping.

## Architecture

| File | Role |
|------|------|
| `App.tsx` | Host + debug menu. `DEBUG_MENU` flag. Picks a constellation (or random) and mounts the game. |
| `src/ConstellationGame.tsx` | The whole experience: Skia canvas, virtual camera, state machine, touch, animation. |
| `src/constellations.ts` | Typed loader over the extracted data. |
| `src/data/constellations.json` | Extracted star positions + indices + bbox for all 20. **Generated — do not hand-edit.** |
| `src/assets.ts` | Static `require` maps (Metro needs literal paths) for completion art + hand. |
| `assets/constellations/*.png` | Completion artwork copied from Unity (white line-art). |
| `assets/ui/*` | `hand.png` etc. copied from Unity. |
| `_analysis/` | Scratch: extraction/coords scripts, ANALYSIS.md, recordings. Safe to delete. Not shipped. |

### Coordinate model
- All geometry is authored in **Unity world units** (stars sit within ~±5 units).
- A virtual camera maps world→screen: `screen = center + (world - cam) * scale`,
  `scale = screenHeight / (2 * cameraSize)`, Y flipped. `cameraSize` is 3 while playing,
  6 on completion (mirrors Unity `defaultCameraSize`/`completedCameraSize`).
- The app is **locked to landscape** (`AndroidManifest.xml` `screenOrientation="sensorLandscape"`)
  to match the reference video. Test device is 1024×600 @ mdpi (1dp == 1px).

### Rendering
- Skia `<Canvas>`. World content lives inside one `<Group transform={...}>`; the transform
  is a reanimated derived value so only a matrix updates per frame.
- Stars/lines are drawn as Skia primitives (not the near-invisible white PNGs) for color control.
- Glow is done with `RadialGradient` halos + layered translucent strokes — **never `<Blur>`**.
- The completion image and tutorial hand are drawn in screen space (outside the Y-flipped
  world group, so images aren't mirrored).

## Key decisions (and why)

1. **Animate via reanimated on the UI thread — not per-frame `setState`.**
   Skia 2.6.4 removed its own animation values; the original RAF+`setState` loop re-serialized
   the entire scene to native every frame → **~8fps** (measured). Camera/pulse/hand/drag/fade
   are now `useSharedValue`/`useDerivedValue`; React re-renders only on a connection (a few times),
   not per frame → **60fps**. See `memory/skia_60fps_animation.md`.
2. **Self-driven clock.** Skia's `useClock()` did not tick on its own here (animations froze).
   The time source is `clock.value = withRepeat(withTiming(600000,{duration:600000,linear}), -1)`.
3. **No `<Blur>`.** Blur mask filters force an offscreen pass per shape per frame — brutal on the
   low-end MediaTek GPU. RadialGradient halos look as good and are nearly free.
4. **Reuse Unity assets; extract data deterministically.** `_analysis/extract.js` parses the 20
   prefabs (star positions + `index` + bbox) and copies textures. Re-run it if the Unity source
   changes: `node _analysis/extract.js` (from project root). Indices are validated 0..N-1.
5. **Debug menu behind `DEBUG_MENU`.** Flip to `false` in `App.tsx` to ship — it then launches a
   random constellation (matching Unity's `Initialize`).

## Build & run

```powershell
# Dev (Metro):
$env:JAVA_HOME="C:\Program Files\Android\Android Studio\jbr"
# Metro:
npx react-native start
# Build + install debug, then (physical device over USB):
cd android; .\gradlew.bat app:installDebug -PreactNativeDevServerPort=8081
adb reverse tcp:8081 tcp:8081   # REQUIRED after any Metro restart, else white screen / "Unable to load script"

# Release APK (self-contained, JS bundled, no Metro; runs faster than dev):
cd android; .\gradlew.bat assembleRelease
# -> app/build/outputs/apk/release/app-release.apk  (signed with the debug key by default)
```

Notes:
- `npx react-native run-android` failed in this environment (`gradlew.bat not recognized`);
  invoke `gradlew.bat` directly from `android/`.
- Reanimated 4 requires the New Architecture (Fabric) — already enabled. Adding/removing native
  deps (reanimated, worklets, skia) requires a native rebuild, not just Fast Refresh.
- Babel: `react-native-worklets/plugin` must stay **last** in `babel.config.js`. After Babel
  changes, restart Metro with `--reset-cache`.

## Verifying on device (gotchas)

- **`adb screencap` cannot capture the Skia surface** (returns a flat frame). Use
  `adb shell screenrecord ... /sdcard/r.mp4` then `ffmpeg -ss T -i r.mp4 -frames:v 1 out.png`.
  `killall screenrecord` first (a lingering recorder yields a ~3–5 KB empty mp4).
- The **debug menu** is plain RN views, so `screencap`/`uiautomator` see it fine (look for "Random").
- Drag automation: `node _analysis/coords.js <key> <step>` prints the exact
  `adb shell input swipe x1 y1 x2 y2` for that step (camera = midpoint of the active pair).
- Keep the device awake at low battery: `adb shell svc power stayon true` + `input keyevent KEYCODE_WAKEUP`.
- Measuring FPS: temporarily add a `useFrameCallback` that `runOnJS`-logs a frame count per second
  (`[UIFPS]`), read via logcat. Remove it after — it changes hook order and forces a Fast Refresh reload.

## Conventions
- Tuning constants (sizes, colors, durations) live at the top of `ConstellationGame.tsx` and mirror
  the Unity prefab values — change them there, keep them named after their Unity counterparts.
- Don't recreate assets in code if they exist as files in the Unity project — extract and reuse.
- `src/data/constellations.json` is generated; edit the extractor, not the JSON.
