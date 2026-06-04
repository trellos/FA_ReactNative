import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, PanResponder, LayoutChangeEvent } from 'react-native';
import {
  Canvas,
  Group,
  Rect,
  Circle,
  Path,
  Line,
  Image as SkImage,
  Skia,
  LinearGradient,
  RadialGradient,
  vec,
  useImage,
  RoundedRect,
  type SkPath,
} from '@shopify/react-native-skia';
import {
  useSharedValue,
  useDerivedValue,
  withTiming,
  withRepeat,
  cancelAnimation,
  Easing,
} from 'react-native-reanimated';
import { Constellation } from './constellations';
import { CONSTELLATION_IMAGES, UI_IMAGES } from './assets';

// ---- tuning (world units; mirrors the Unity prefab) ----
const PLAY_SIZE = 3; // Unity defaultCameraSize -> visible height = 6 world units
const DONE_SIZE = 6; // Unity completedCameraSize -> zoom out on completion
const ANCHOR_R = 0.26;
const CONNECTED_R = 0.2;
const RING_MIN_R = 0.3;
const RING_MAX_R = 0.37;
const HALO_R = 0.55;
const HIT_R = 0.7;
const COMPLETE_SPRITE_SIZE = 10.24; // Unity CompleteSprite m_Size, centered at origin
const MAGENTA = 'rgb(255,60,216)';

const CAM_PAN_MS = 1500;
const COMPLETE_PAN_MS = 2000;
const COMPLETE_FADE_MS = 3000;
const EASE = Easing.inOut(Easing.cubic);

// ---- screen-space constants (device pixels, not world units) ----
const PROGRESS_BAR_W_FRAC = 0.42; // of viewport width
const PROGRESS_BAR_H = 12;
const PROGRESS_BAR_BOTTOM_MARGIN = 72; // gap from bottom edge to bar top
const HAND_SIZE = 54; // tutorial hand sprite, square
const HAND_HOTSPOT_X = 6; // finger tip offset within the sprite
const HAND_HOTSPOT_Y = 4;

type Pt = { x: number; y: number };

// Deterministic faint background starfield (decorative, parallax-scrolled).
const DUST = (() => {
  let s = 1337;
  const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  return Array.from({ length: 70 }, () => ({
    x: (rnd() - 0.5) * 26,
    y: (rnd() - 0.5) * 26,
    r: 0.8 + rnd() * 1.8,
    a: 0.12 + rnd() * 0.4,
  }));
})();
const DUST_PARALLAX = 0.4;

export default function ConstellationGame({
  data,
  cKey,
  onExit,
}: {
  data: Constellation;
  cKey: string;
  onExit?: () => void;
}) {
  const stars = data.stars; // sorted by index
  const lastIndex = stars.length - 1;

  const completeImg = useImage(CONSTELLATION_IMAGES[cKey]);
  const handImg = useImage(UI_IMAGES.hand);

  const [size, setSize] = useState({ w: 0, h: 0 });
  const sizeRef = useRef(size);
  sizeRef.current = size;

  // Infrequent state (changes only on a successful connection / completion).
  const [progress, setProgress] = useState(0); // index of current anchor
  const [phase, setPhase] = useState<'playing' | 'completing' | 'done'>(
    'playing',
  );
  const progressRef = useRef(0);
  progressRef.current = progress;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  // Pending "completing -> done" timer; cleared on unmount so it can't
  // fire setState after the game is torn down (e.g. user taps Menu mid-completion).
  const doneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // UI-thread animation drivers (no React re-render).
  // Self-sustaining millisecond clock (value ~= elapsed ms, loops every 10 min).
  const clock = useSharedValue(0);
  useEffect(() => {
    clock.value = withRepeat(
      withTiming(600000, { duration: 600000, easing: Easing.linear }),
      -1,
      false,
    );
    return () => cancelAnimation(clock);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cancel a pending completion timer on unmount (App.tsx remounts on cKey
  // change via `key`, so this also covers switching constellations mid-completion).
  useEffect(() => () => clearTimeout(doneTimer.current ?? undefined), []);
  const camX = useSharedValue(0);
  const camY = useSharedValue(0);
  const camSize = useSharedValue(PLAY_SIZE);
  const fingerX = useSharedValue(0);
  const fingerY = useSharedValue(0);
  const dragging = useSharedValue(false);
  const hover = useSharedValue(false);
  const completeStart = useSharedValue(0);

  const { w, h } = size;
  const ready = w > 0 && h > 0;

  // reset + seat camera whenever the constellation changes
  useEffect(() => {
    setProgress(0);
    setPhase('playing');
    dragging.value = false;
    hover.value = false;
    completeStart.value = 0;
    if (stars.length >= 2) {
      camX.value = (stars[0].x + stars[1].x) / 2;
      camY.value = (stars[0].y + stars[1].y) / 2;
    } else {
      camX.value = stars[0]?.x ?? 0;
      camY.value = stars[0]?.y ?? 0;
    }
    camSize.value = PLAY_SIZE;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cKey]);

  // ---- derived (UI thread) ----
  const worldTransform = useDerivedValue(() => {
    const s = h / (2 * camSize.value);
    return [
      { translateX: w / 2 },
      { translateY: h / 2 },
      { scaleX: s },
      { scaleY: -s },
      { translateX: -camX.value },
      { translateY: -camY.value },
    ];
  }, [w, h]);

  const dustTransform = useDerivedValue(() => {
    const s = h / (2 * camSize.value);
    return [
      { translateX: w / 2 },
      { translateY: h / 2 },
      { scaleX: s },
      { scaleY: -s },
      { translateX: -camX.value * DUST_PARALLAX },
      { translateY: -camY.value * DUST_PARALLAX },
    ];
  }, [w, h]);

  const ringR = useDerivedValue(() => {
    const p = (Math.sin((clock.value / 1000) * Math.PI * 2) + 1) / 2;
    return RING_MIN_R + (RING_MAX_R - RING_MIN_R) * p;
  });
  const ringColor = useDerivedValue(() => (hover.value ? 'white' : MAGENTA));

  const fingerVec = useDerivedValue(() => ({
    x: fingerX.value,
    y: fingerY.value,
  }));

  // tutorial hand: world point lerped along star0->star1, projected to screen
  const handTransform = useDerivedValue(() => {
    const s = h / (2 * camSize.value);
    const t = (clock.value % 1800) / 1800;
    const ax = stars[0]?.x ?? 0;
    const ay = stars[0]?.y ?? 0;
    const bx = stars[1]?.x ?? 0;
    const by = stars[1]?.y ?? 0;
    const wx = ax + (bx - ax) * t;
    const wy = ay + (by - ay) * t;
    const sx = w / 2 + (wx - camX.value) * s;
    const sy = h / 2 - (wy - camY.value) * s;
    return [
      { translateX: sx - HAND_HOTSPOT_X },
      { translateY: sy - HAND_HOTSPOT_Y },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w, h, cKey]);
  const handOpacity = useDerivedValue(() => (dragging.value ? 0 : 1));
  const dragOpacity = useDerivedValue(() => (dragging.value ? 1 : 0));

  // completion artwork: screen-space transform (no Y-flip) + fade
  const imgTransform = useDerivedValue(() => {
    const s = h / (2 * camSize.value);
    return [
      { translateX: w / 2 + (-COMPLETE_SPRITE_SIZE / 2 - camX.value) * s },
      { translateY: h / 2 - (COMPLETE_SPRITE_SIZE / 2 - camY.value) * s },
      { scale: s },
    ];
  }, [w, h]);
  const imgAlpha = useDerivedValue(() => {
    if (completeStart.value === 0) return 0;
    const e =
      (clock.value - (completeStart.value + COMPLETE_PAN_MS)) /
      COMPLETE_FADE_MS;
    return Math.max(0, Math.min(1, e)) * 0.8;
  });

  // ---- touch (JS thread; writes shared values, no per-frame render) ----
  const toWorld = (sx: number, sy: number): Pt => {
    const { w: vw, h: vh } = sizeRef.current;
    const s = vh / (2 * camSize.value);
    return {
      x: camX.value + (sx - vw / 2) / s,
      y: camY.value - (sy - vh / 2) / s,
    };
  };

  const advance = () => {
    const p = progressRef.current;
    const reached = p + 1;
    if (reached >= lastIndex) {
      setProgress(lastIndex);
      setPhase('completing');
      const cx = (data.bbox.minX + data.bbox.maxX) / 2;
      const cy = (data.bbox.minY + data.bbox.maxY) / 2;
      camX.value = withTiming(cx, { duration: COMPLETE_PAN_MS, easing: EASE });
      camY.value = withTiming(cy, { duration: COMPLETE_PAN_MS, easing: EASE });
      camSize.value = withTiming(DONE_SIZE, {
        duration: COMPLETE_PAN_MS,
        easing: EASE,
      });
      completeStart.value = clock.value;
      doneTimer.current = setTimeout(
        () => setPhase('done'),
        COMPLETE_PAN_MS + COMPLETE_FADE_MS,
      );
    } else {
      setProgress(reached);
      const tx = (stars[reached].x + stars[reached + 1].x) / 2;
      const ty = (stars[reached].y + stars[reached + 1].y) / 2;
      camX.value = withTiming(tx, { duration: CAM_PAN_MS, easing: EASE });
      camY.value = withTiming(ty, { duration: CAM_PAN_MS, easing: EASE });
    }
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: e => {
          if (phaseRef.current !== 'playing') {
            if (phaseRef.current === 'done') onExit?.();
            return;
          }
          const { locationX, locationY } = e.nativeEvent;
          const wpt = toWorld(locationX, locationY);
          const anchor = stars[progressRef.current];
          if (Math.hypot(wpt.x - anchor.x, wpt.y - anchor.y) <= HIT_R) {
            dragging.value = true;
            fingerX.value = wpt.x;
            fingerY.value = wpt.y;
          }
        },
        onPanResponderMove: e => {
          if (!dragging.value) return;
          const { locationX, locationY } = e.nativeEvent;
          const wpt = toWorld(locationX, locationY);
          fingerX.value = wpt.x;
          fingerY.value = wpt.y;
          const target = stars[progressRef.current + 1];
          hover.value =
            !!target && Math.hypot(wpt.x - target.x, wpt.y - target.y) <= HIT_R;
        },
        onPanResponderRelease: e => {
          if (!dragging.value) return;
          dragging.value = false;
          hover.value = false;
          const { locationX, locationY } = e.nativeEvent;
          const wpt = toWorld(locationX, locationY);
          const target = stars[progressRef.current + 1];
          if (
            target &&
            Math.hypot(wpt.x - target.x, wpt.y - target.y) <= HIT_R
          ) {
            advance();
          }
        },
        onPanResponderTerminate: () => {
          dragging.value = false;
          hover.value = false;
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cKey],
  );

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize({ w: width, h: height });
  };

  // ---- memoized static geometry (reconciles only on resize / step change) ----
  const gradient = useMemo(
    () => (
      <Rect x={0} y={0} width={w} height={h}>
        <LinearGradient
          start={vec(w / 2, 0)}
          end={vec(w / 2, h)}
          colors={['#4034d4', '#2c2191', '#190f48']}
          positions={[0, 0.55, 1]}
        />
      </Rect>
    ),
    [w, h],
  );

  const dust = useMemo(
    () =>
      DUST.map((d, i) => (
        <Circle
          key={i}
          cx={d.x}
          cy={d.y}
          r={d.r / 100}
          color={`rgba(255,255,255,${d.a})`}
        />
      )),
    [],
  );

  const connectedPath = useMemo(() => {
    if (progress < 1) return null;
    let d = '';
    for (let i = 0; i <= progress; i++)
      d += `${i === 0 ? 'M' : 'L'} ${stars[i].x} ${stars[i].y} `;
    return Skia.Path.MakeFromSVGString(d.trim());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress, cKey]);

  const fading = phase !== 'playing';
  const playScale = ready ? h / (2 * PLAY_SIZE) : 1;
  const wCore = 5 / playScale;
  const wGlowA = 9 / playScale;
  const wGlowB = 15 / playScale;
  const coreColor = fading ? 'rgba(255,255,255,0.3)' : 'white';
  const glowAColor = fading
    ? 'rgba(255,255,255,0.12)'
    : 'rgba(255,255,255,0.22)';
  const glowBColor = fading
    ? 'rgba(255,255,255,0.06)'
    : 'rgba(255,255,255,0.10)';

  const showHand = phase === 'playing' && progress === 0 && ready;
  const showDrag = phase === 'playing' && ready;

  const barW = w * PROGRESS_BAR_W_FRAC;
  const barX = (w - barW) / 2;
  const barY = h - PROGRESS_BAR_BOTTOM_MARGIN;
  const fillFrac = lastIndex > 0 ? progress / lastIndex : 0;

  const halo = (cx: number, cy: number, r: number, rgb: string, a: number) => (
    <Circle cx={cx} cy={cy} r={r}>
      <RadialGradient
        c={vec(cx, cy)}
        r={r}
        colors={[`rgba(${rgb},${a})`, `rgba(${rgb},0)`]}
      />
    </Circle>
  );

  // A glowing line = a wide faint stroke, a medium stroke, and a bright core,
  // layered back-to-front. Cheaper than a blur and color-controllable.
  const glowLayers = [
    { width: wGlowB, color: glowBColor },
    { width: wGlowA, color: glowAColor },
    { width: wCore, color: coreColor },
  ];
  const glowPath = (path: SkPath) => (
    <Group>
      {glowLayers.map((l, i) => (
        <Path
          key={i}
          path={path}
          style="stroke"
          strokeWidth={l.width}
          strokeCap="round"
          strokeJoin="round"
          color={l.color}
        />
      ))}
    </Group>
  );

  return (
    <View style={{ flex: 1 }} onLayout={onLayout} {...panResponder.panHandlers}>
      <Canvas style={{ flex: 1 }}>
        {gradient}

        {ready && (
          <>
            <Group transform={dustTransform}>{dust}</Group>

            <Group transform={worldTransform}>
              {/* connected trace */}
              {connectedPath && glowPath(connectedPath)}

              {/* active drag line (opacity toggled on UI thread) */}
              {showDrag && (
                <Group opacity={dragOpacity}>
                  <Line
                    p1={vec(stars[progress].x, stars[progress].y)}
                    p2={fingerVec}
                    style="stroke"
                    strokeWidth={wGlowA}
                    strokeCap="round"
                    color={glowAColor}
                  />
                  <Line
                    p1={vec(stars[progress].x, stars[progress].y)}
                    p2={fingerVec}
                    style="stroke"
                    strokeWidth={wCore}
                    strokeCap="round"
                    color="white"
                  />
                </Group>
              )}

              {/* stars */}
              {stars.map((s, i) => {
                if (phase === 'playing' && i > progress + 1) return null;
                if (i < progress || (fading && i !== progress + 1)) {
                  return (
                    <Circle
                      key={i}
                      cx={s.x}
                      cy={s.y}
                      r={CONNECTED_R}
                      color={
                        fading
                          ? 'rgba(255,255,255,0.3)'
                          : 'rgba(255,255,255,0.9)'
                      }
                    />
                  );
                }
                if (i === progress) {
                  return (
                    <Group key={i}>
                      {halo(s.x, s.y, HALO_R, '255,255,255', 0.18)}
                      <Circle cx={s.x} cy={s.y} r={ANCHOR_R} color="white" />
                    </Group>
                  );
                }
                return (
                  <Group key={i}>
                    {halo(s.x, s.y, HALO_R, '255,60,216', 0.22)}
                    <Circle
                      cx={s.x}
                      cy={s.y}
                      r={ringR}
                      style="stroke"
                      strokeWidth={wCore}
                      color={ringColor}
                    />
                  </Group>
                );
              })}
            </Group>
          </>
        )}

        {/* tutorial hand (screen space) */}
        {showHand && handImg && (
          <Group transform={handTransform} opacity={handOpacity}>
            <SkImage
              image={handImg}
              x={0}
              y={0}
              width={HAND_SIZE}
              height={HAND_SIZE}
              fit="contain"
            />
          </Group>
        )}

        {/* completion artwork (screen space, no Y-flip) */}
        {fading && completeImg && (
          <Group transform={imgTransform} opacity={imgAlpha}>
            <SkImage
              image={completeImg}
              x={0}
              y={0}
              width={COMPLETE_SPRITE_SIZE}
              height={COMPLETE_SPRITE_SIZE}
              fit="contain"
            />
          </Group>
        )}

        {/* UI overlay */}
        {ready && (
          <Group>
            <RoundedRect
              x={barX}
              y={barY}
              width={barW}
              height={PROGRESS_BAR_H}
              r={PROGRESS_BAR_H / 2}
              color="rgba(255,255,255,0.12)"
            />
            <RoundedRect
              x={barX}
              y={barY}
              width={Math.max(PROGRESS_BAR_H, barW * fillFrac)}
              height={PROGRESS_BAR_H}
              r={PROGRESS_BAR_H / 2}
              color={MAGENTA}
            />
          </Group>
        )}
      </Canvas>
    </View>
  );
}
