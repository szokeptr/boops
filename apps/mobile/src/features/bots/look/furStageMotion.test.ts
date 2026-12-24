import { describe, expect, it } from "vite-plus/test";

import { FACING_FRONT, restingYaw, settleSpin, type StageSpin } from "./furStageMotion";

const TURN = Math.PI * 2;

function settle(from: StageSpin, seconds: number) {
  const target = restingYaw(from);
  let spin = from;
  let steps = 0;
  while (spin !== FACING_FRONT && steps < 1_000) {
    spin = settleSpin(spin, target, seconds);
    steps++;
  }
  return { spin, target, elapsed: steps * seconds };
}

describe("the stage's spin", () => {
  it("comes back round to the front, so the frame loop can stop", () => {
    // At 120 and 60 frames a second, and through a stall.
    for (const seconds of [1 / 120, 1 / 60, 0.25]) {
      for (const from of [
        { yaw: 1.2, velocity: 0 },
        { yaw: -3, velocity: -4 },
        { yaw: 9, velocity: 30 },
      ]) {
        const { spin, elapsed } = settle(from, seconds);
        expect(spin).toBe(FACING_FRONT);
        expect(elapsed).toBeLessThan(3);
      }
    }
  });

  it("carries a flick on round, and lets a slow release swing back", () => {
    expect(restingYaw({ yaw: 1, velocity: 0 })).toBeCloseTo(0);
    expect(restingYaw({ yaw: 1, velocity: 12 })).toBeCloseTo(TURN);
    expect(restingYaw({ yaw: -1, velocity: -12 })).toBeCloseTo(-TURN);
  });
});
