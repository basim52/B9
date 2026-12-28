/**
 * 360° stick shaping: tiny deadzone, rescaled so output starts at 0
 * (no jump), and a gentle sensitivity curve that boosts small tilts
 * for fine control while full tilt still reaches exactly 1.
 */
export const STICK_DEADZONE = 0.06;

export function shapeStickInput(
  x: number,
  z: number,
  deadzone: number = STICK_DEADZONE,
): { x: number; z: number; magnitude: number } {
  const len = Math.hypot(x, z);
  if (len <= deadzone || len === 0) return { x: 0, z: 0, magnitude: 0 };
  const clamped = Math.min(len, 1);
  const rescaled = (clamped - deadzone) / (1 - deadzone);
  const magnitude = Math.pow(rescaled, 0.82);
  const ux = x / len;
  const uz = z / len;
  return { x: ux * magnitude, z: uz * magnitude, magnitude };
}
