import { describe, expect, it } from "vitest";
import { HandPointer, StickyTargets, distanceTo } from "../src/vision/pointer";

const head = [300, 100, 340, 150, 0.9]; // 50 px high, its middle at (320, 125)

describe("hand pointer", () => {
  it("maps the raised hand mirrored onto the screen", () => {
    const p = new HandPointer();
    p.smoothing = 1;
    // NOTE: A hand to the right in the camera (the player's left) is on the left of the screen.
    const right = p.update(0, head, [420, 90, 450, 120, 0.8])!;
    expect(right.x).toBeLessThan(0.3);
    p.reset();
    const left = p.update(0, head, [190, 90, 220, 120, 0.8])!;
    expect(left.x).toBeGreaterThan(0.7);
    expect(left.y).toBeLessThan(0.5);
  });

  it("ignores a hand which hangs down and the face", () => {
    const p = new HandPointer();
    expect(p.update(0, head, [400, 330, 430, 360, 0.8])).toBeNull();
    expect(p.update(0.1, head, [310, 110, 330, 130, 0.8])).toBeNull();
  });

  it("follows the same hand and sees nothing without a head", () => {
    const p = new HandPointer();
    p.smoothing = 1;
    p.update(0, head, [420, 90, 450, 120, 0.8]);
    // NOTE: The other hand is higher, but the first one is still there.
    const a = p.update(0.03, head, [190, 40, 220, 70, 0.8, 425, 95, 455, 125, 0.8])!;
    expect(a.x).toBeLessThan(0.3);
    expect(p.update(1, [], [420, 90, 450, 120, 0.8])).toBeNull();
  });
});

describe("sticky targets", () => {
  const a = { left: 0, top: 0, right: 100, bottom: 50 };
  const b = { left: 200, top: 0, right: 300, bottom: 50 };

  it("measures the distance to a rectangle", () => {
    expect(distanceTo(a, 50, 25)).toBe(0);
    expect(distanceTo(a, 130, 25)).toBe(30);
  });

  it("snaps, sticks, lets go and clicks after the dwell", () => {
    const s = new StickyTargets<typeof a>((t) => t);
    s.dwell = 1;
    expect(s.update(0.1, 150, 25, [a, b])).toBeNull();
    expect(s.stuck).toBe(a); // 50 px away: within the magnet
    expect(s.update(0.1, 160, 25, [a, b])).toBeNull();
    expect(s.stuck).toBe(a); // nearer to b now, but not on it: stays
    s.update(0.1, 250, 25, [a, b]);
    expect(s.stuck).toBe(b); // right on b
    expect(s.progress).toBeCloseTo(0.1);
    let clicked = null;
    for (let i = 0; i < 12 && clicked === null; i++) {
      clicked = s.update(0.1, 250, 25, [a, b]);
    }
    expect(clicked).toBe(b);
    expect(s.update(0.1, null, null, [a, b])).toBeNull();
    expect(s.stuck).toBeNull();
  });
});
