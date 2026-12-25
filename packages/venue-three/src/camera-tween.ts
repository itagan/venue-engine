export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Frame-rate independent exponential damping step for a 3D camera position and target.
 * Snaps cleanly to the goal and returns `done: true` once within `epsilon`.
 */
export function stepCameraTween3D(
  pos: Vec3,
  target: Vec3,
  goalPos: Vec3,
  goalTarget: Vec3,
  dtSeconds: number,
  speed = 8.5,
  epsilon = 0.015,
): { pos: Vec3; target: Vec3; done: boolean } {
  const distPos = Math.hypot(
    goalPos.x - pos.x,
    goalPos.y - pos.y,
    goalPos.z - pos.z,
  );
  const distTarget = Math.hypot(
    goalTarget.x - target.x,
    goalTarget.y - target.y,
    goalTarget.z - target.z,
  );
  if (distPos <= epsilon && distTarget <= epsilon) {
    return { pos: { ...goalPos }, target: { ...goalTarget }, done: true };
  }
  const safeDt = Math.max(0, Math.min(0.05, dtSeconds));
  const alpha = 1 - Math.exp(-speed * safeDt);
  return {
    pos: {
      x: pos.x + (goalPos.x - pos.x) * alpha,
      y: pos.y + (goalPos.y - pos.y) * alpha,
      z: pos.z + (goalPos.z - pos.z) * alpha,
    },
    target: {
      x: target.x + (goalTarget.x - target.x) * alpha,
      y: target.y + (goalTarget.y - target.y) * alpha,
      z: target.z + (goalTarget.z - target.z) * alpha,
    },
    done: false,
  };
}
