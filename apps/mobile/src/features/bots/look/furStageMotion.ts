/** How far the bot is turned from facing front, in radians, and how fast it is turning. */
export interface StageSpin {
  readonly yaw: number;
  readonly velocity: number;
}

const TURN = Math.PI * 2;
const STIFFNESS = 90;
const DAMPING = 14;
// A flick carries on for this long before the spring picks which front to settle on.
const FLICK_SECONDS = 0.28;
const MAX_STEP_SECONDS = 1 / 30;

export const FACING_FRONT: StageSpin = { yaw: 0, velocity: 0 };

/** The front a released bot comes to rest on: a hard flick takes it round a full turn or more. */
export function restingYaw(spin: StageSpin): number {
  return Math.round((spin.yaw + spin.velocity * FLICK_SECONDS) / TURN) * TURN;
}

/** One spring step towards `target`; ends exactly facing front, so the frame loop can stop. */
export function settleSpin(spin: StageSpin, target: number, seconds: number): StageSpin {
  let { yaw, velocity } = spin;
  // Small steps keep the spring stable after a dropped frame.
  for (let left = Math.min(seconds, 0.25); left > 0; left -= MAX_STEP_SECONDS) {
    const dt = Math.min(left, MAX_STEP_SECONDS);
    velocity += (STIFFNESS * (target - yaw) - DAMPING * velocity) * dt;
    yaw += velocity * dt;
  }
  return Math.abs(target - yaw) < 0.002 && Math.abs(velocity) < 0.02
    ? FACING_FRONT
    : { yaw, velocity };
}
