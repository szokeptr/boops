import {
  createFurRenderer,
  type FurPose,
  type FurRenderer,
  type FurSpec,
} from "@t3tools/shared/furRenderer";

import type { FurStageConfiguration, FurStageMessage, FurStill } from "./furStageDocument";
import { FACING_FRONT, restingYaw, settleSpin, type StageSpin } from "./furStageMotion";

declare global {
  interface Window {
    ReactNativeWebView: { postMessage: (message: string) => void };
  }
}

const MAX_PIXEL_RATIO = 3;
// Stills draw larger than they are shown, then scale down, so single strands do not shimmer.
const STILL_CANVAS = 640;
const RADIANS_PER_PIXEL = 0.014;
const FRONT_YAW = -0.11;
const TAP_SLOP_PX = 8;
const TAP_MS = 350;
const IDLE_GAP_MS = 5_000;
// While the bot moves, a still draws on every fourth frame, so picking stays smooth.
const FRAMES_PER_STILL = 4;

const post = (message: FurStageMessage) =>
  window.ReactNativeWebView.postMessage(JSON.stringify(message));

function rendererFor(canvas: HTMLCanvasElement): FurRenderer {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
  });
  if (!gl) throw new Error("WebGL 2 is unavailable.");
  return createFurRenderer(gl);
}

/** Draws option stills away from the live canvas, one at a time. */
function createStills() {
  const canvas = document.createElement("canvas");
  canvas.width = STILL_CANVAS;
  canvas.height = STILL_CANVAS;
  let renderer: FurRenderer | null = null;
  return (still: FurStill) => {
    renderer ??= rendererFor(canvas);
    renderer.render(still.spec);
    const scaled = document.createElement("canvas");
    scaled.width = still.size;
    scaled.height = still.size;
    const context = scaled.getContext("2d");
    if (!context) return;
    context.imageSmoothingQuality = "high";
    const [x, y, span] = still.closeUp ? [0.22, 0.28, 0.52] : [0, 0, 1];
    context.drawImage(
      canvas,
      x * STILL_CANVAS,
      y * STILL_CANVAS,
      span * STILL_CANVAS,
      span * STILL_CANVAS,
      0,
      0,
      still.size,
      still.size,
    );
    post({ type: "still", key: still.key, uri: scaled.toDataURL("image/png") });
  };
}

function createStage(configuration: FurStageConfiguration) {
  const canvas = document.getElementById("fur") as HTMLCanvasElement;
  const pixels = Math.round(
    canvas.clientHeight * Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO),
  );
  canvas.width = pixels;
  canvas.height = pixels;
  const renderer = rendererFor(canvas);
  const drawStill = createStills();
  const { durations, still } = configuration;

  let spec = configuration.spec;
  let motion: { readonly name: keyof typeof durations; readonly start: number } | null = null;
  let spin: StageSpin = FACING_FRONT;
  let settlingTo = 0;
  let drag: { readonly x: number; readonly at: number; lastX: number; lastAt: number } | null =
    null;
  let stills: FurStill[] = [];
  let drawn = new Set<string>();
  let dirty = true;
  let greeted = false;
  let frame = 0;
  let frames = 0;
  let last = 0;
  let idleTimer = 0;

  const schedule = () => {
    if (frame === 0) frame = requestAnimationFrame(step);
  };
  const play = (name: keyof typeof durations) => {
    if (still) return;
    motion = { name, start: performance.now() };
    schedule();
  };
  const breatheLater = () => {
    window.clearTimeout(idleTimer);
    if (still) return;
    idleTimer = window.setTimeout(() => play("idle"), IDLE_GAP_MS * (0.6 + Math.random()));
  };

  function step(now: number) {
    frame = 0;
    frames++;
    const seconds = last === 0 ? 0 : (now - last) / 1000;
    last = now;
    const turning = drag !== null || spin !== FACING_FRONT;
    if (drag === null && turning) spin = settleSpin(spin, settlingTo, seconds);
    let pose: FurPose = {};
    if (motion !== null) {
      const t = Math.max(0, (now - motion.start) / durations[motion.name]);
      if (t < 1) pose = renderer.pose(motion.name, t, spec);
      else motion = null;
      dirty = true;
    }
    if (dirty || turning) {
      // The coat trails behind the turn.
      const drift = Math.max(-0.4, Math.min(0.4, -spin.velocity * 0.035));
      renderer.render(
        spec,
        { ...pose, wind: (pose.wind ?? 0) + drift },
        {
          yaw: FRONT_YAW + spin.yaw,
          pitch: 0,
        },
      );
      dirty = false;
    }
    const moving = motion !== null || drag !== null || spin !== FACING_FRONT;
    if (stills.length > 0 && (!moving || frames % FRAMES_PER_STILL === 0)) {
      const next = stills.shift()!;
      drawn.add(next.key);
      drawStill(next);
    }
    // The first set of choices lands before the bot takes the frames to say hello.
    if (drawn.size > 0 && stills.length === 0 && !greeted) {
      greeted = true;
      play("hello");
    }
    if (moving || stills.length > 0) schedule();
    else {
      last = 0;
      breatheLater();
    }
  }

  const release = () => {
    if (drag === null) return;
    drag = null;
    if (still) spin = FACING_FRONT;
    settlingTo = restingYaw(spin);
    dirty = true;
    schedule();
  };
  document.body.addEventListener("pointerdown", (event) => {
    window.clearTimeout(idleTimer);
    drag = { x: event.clientX, at: event.timeStamp, lastX: event.clientX, lastAt: event.timeStamp };
    spin = { ...spin, velocity: 0 };
  });
  document.body.addEventListener("pointermove", (event) => {
    if (drag === null) return;
    const turned = (event.clientX - drag.lastX) * RADIANS_PER_PIXEL;
    const seconds = Math.max(0.004, (event.timeStamp - drag.lastAt) / 1000);
    spin = { yaw: spin.yaw + turned, velocity: spin.velocity * 0.4 + (turned / seconds) * 0.6 };
    drag.lastX = event.clientX;
    drag.lastAt = event.timeStamp;
    schedule();
  });
  document.body.addEventListener("pointerup", (event) => {
    if (drag === null) return;
    const poked =
      Math.abs(event.clientX - drag.x) < TAP_SLOP_PX && event.timeStamp - drag.at < TAP_MS;
    // A finger that stopped before lifting leaves no flick behind.
    if (event.timeStamp - drag.lastAt > 80) spin = { ...spin, velocity: 0 };
    release();
    if (!poked) return;
    post({ type: "poked" });
    play("hop");
  });
  document.body.addEventListener("pointercancel", release);

  renderer.render(spec);
  post({ type: "ready" });
  schedule();

  return {
    show(next: FurSpec, hop: boolean) {
      spec = next;
      dirty = true;
      if (hop) play("hop");
      schedule();
    },
    /** Replaces the stills on show; ones carried over from the last set are not drawn again. */
    draw(next: ReadonlyArray<FurStill>) {
      drawn = new Set(next.map((entry) => entry.key).filter((key) => drawn.has(key)));
      stills = next.filter((entry) => !drawn.has(entry.key));
      schedule();
    },
  };
}

let stage: ReturnType<typeof createStage> | null = null;

export function start(configuration: FurStageConfiguration) {
  stage = createStage(configuration);
}

export const show = (spec: FurSpec, hop: boolean) => stage?.show(spec, hop);
export const draw = (stills: ReadonlyArray<FurStill>) => stage?.draw(stills);
