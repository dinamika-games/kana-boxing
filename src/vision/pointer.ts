// Pointing at the buttons with a hand, from YOLOX alone: the head tells where
// the player is and how large (its height is the unit), and the raised hand
// moves the cursor. The reach of the arm around the head maps onto the whole
// screen, so that the player never has to stretch to the edges of the camera.
// The picture is mirrored, as in a mirror: the hand goes right, the cursor too.

export interface Point {
  /** On the screen, from 0 (left, top) to 1 (right, bottom). */
  x: number;
  y: number;
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  score: number;
}

function boxes(flat: readonly number[]): Box[] {
  const out: Box[] = [];
  for (let i = 0; i + 4 < flat.length; i += 5) {
    out.push({ x0: flat[i], y0: flat[i + 1], x1: flat[i + 2], y1: flat[i + 3], score: flat[i + 4] });
  }
  return out;
}

const cx = (b: Box) => (b.x0 + b.x1) / 2;
const cy = (b: Box) => (b.y0 + b.y1) / 2;

export class HandPointer {
  /** The reach to either side of the head, in heads. */
  reachX = 2.6;
  /** The reach above and below the middle of the reach, in heads. */
  reachY = 1.7;
  /** The middle of the reach, below the middle of the head, in heads. */
  reachBelow = 0.9;
  /** A hand counts as raised above this, below the middle of the head, in heads. */
  raisedBelow = 2.6;
  /** The hand moves at most this far between frames to stay the same, in heads. */
  gate = 1.5;
  /** Keep the head and the hand this long after they were last seen, in seconds. */
  keep = 0.4;
  /** How much of the new position each frame takes (the rest is the old one): steadies the jitter. */
  smoothing = 0.45;

  private head: { box: Box; t: number } | null = null;
  private hand: { x: number; y: number; t: number } | null = null;
  private point: Point | null = null;

  /** Forget the hand (e.g., when the game starts). */
  reset(): void {
    this.head = null;
    this.hand = null;
    this.point = null;
  }

  /** Take the heads and the hands of a frame (flat x0, y0, x1, y1, score); give the point on the screen, or null. */
  update(t: number, heads: readonly number[], hands: readonly number[]): Point | null {
    // NOTE: The player is the largest head: the nearest to the camera.
    const head = boxes(heads).sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0))[0];
    if (head !== undefined) {
      this.head = { box: head, t };
    } else if (this.head !== null && t - this.head.t > this.keep) {
      this.head = null;
    }
    if (this.head === null) {
      this.hand = null;
      this.point = null;
      return null;
    }
    const h = this.head.box;
    const unit = Math.max(1, h.y1 - h.y0);
    const headX = cx(h);
    const headY = cy(h);

    // NOTE: A raised hand, not the face nor a hand which hangs down.
    const candidates = boxes(hands).filter((b) => {
      const x = cx(b);
      const y = cy(b);
      const onFace = x > h.x0 && x < h.x1 && y > h.y0 && y < h.y1;
      return !onFace && y < headY + this.raisedBelow * unit && Math.abs(x - headX) < (this.reachX + 1) * unit;
    });
    let chosen: Box | undefined;
    if (this.hand !== null) {
      const near = candidates
        .map((b) => ({ b, d: Math.hypot(cx(b) - this.hand!.x, cy(b) - this.hand!.y) }))
        .filter((c) => c.d < this.gate * unit)
        .sort((a, b) => a.d - b.d)[0];
      chosen = near?.b;
    }
    // NOTE: A new hand: the highest one.
    chosen ??= [...candidates].sort((a, b) => cy(a) - cy(b))[0];
    if (chosen !== undefined) {
      this.hand = { x: cx(chosen), y: cy(chosen), t };
    } else if (this.hand !== null && t - this.hand.t > this.keep) {
      this.hand = null;
    }
    if (this.hand === null) {
      this.point = null;
      return null;
    }

    const nx = (this.hand.x - (headX - this.reachX * unit)) / (2 * this.reachX * unit);
    const ny = (this.hand.y - (headY + this.reachBelow * unit - this.reachY * unit)) / (2 * this.reachY * unit);
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    // NOTE: Mirrored: the right of the camera picture is the left of the player.
    const target = { x: clamp(1 - nx), y: clamp(ny) };
    this.point =
      this.point === null
        ? target
        : { x: this.point.x + (target.x - this.point.x) * this.smoothing, y: this.point.y + (target.y - this.point.y) * this.smoothing };
    return this.point;
  }
}

/**
 * Sticky buttons: the cursor snaps to the nearest button within reach and
 * stays on it until it clearly leaves; holding still on a button clicks it.
 */
export interface Target {
  /** The rectangle on the screen, in pixels. */
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function distanceTo(target: Target, x: number, y: number): number {
  const dx = Math.max(target.left - x, 0, x - target.right);
  const dy = Math.max(target.top - y, 0, y - target.bottom);
  return Math.hypot(dx, dy);
}

export class StickyTargets<T extends object> {
  /** The cursor snaps to a button this close, in pixels. */
  magnet = 70;
  /** It lets go only this far away (more than the magnet, so that it does not flicker). */
  release = 130;
  /** Holding on a button this long clicks it, in seconds. */
  dwell = 1.1;

  stuck: T | null = null;
  /** From 0 to 1: how far the click is. */
  progress = 0;

  constructor(private readonly rectOf: (target: T) => Target) {}

  /** Follow the cursor (or null: no hand) over the targets; give the target to click now, if any. */
  update(dt: number, x: number | null, y: number | null, targets: readonly T[]): T | null {
    if (x === null || y === null) {
      this.stuck = null;
      this.progress = 0;
      return null;
    }
    const nearest = targets.map((t) => ({ t, d: distanceTo(this.rectOf(t), x, y) })).sort((a, b) => a.d - b.d)[0];
    let next = this.stuck !== null && targets.includes(this.stuck) ? this.stuck : null;
    if (next !== null) {
      const d = distanceTo(this.rectOf(next), x, y);
      // NOTE: Leave for another button only when the cursor is right on it.
      if (d > this.release || (nearest !== undefined && nearest.t !== next && nearest.d === 0 && d > 0)) {
        next = null;
      }
    }
    if (next === null && nearest !== undefined && nearest.d <= this.magnet) {
      next = nearest.t;
    }
    if (next !== this.stuck) {
      this.stuck = next;
      this.progress = 0;
    }
    if (this.stuck === null) {
      return null;
    }
    this.progress = Math.min(1, this.progress + dt / this.dwell);
    if (this.progress >= 1) {
      const clicked = this.stuck;
      this.stuck = null;
      this.progress = 0;
      return clicked;
    }
    return null;
  }
}
