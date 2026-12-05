// A boxer, built from simple shapes and moved by poses: the torso twists and
// leans, the head snaps, and the arms and legs follow their gloves and feet by
// two-bone inverse kinematics. The poses are a handful of numbers, so the
// moves are keyframes which blend smoothly into each other.
//
// Locally, the boxer faces +z, with their left side at +x and y up (meters).

import * as THREE from "three";

export type Vec = [number, number, number];

export interface BoxerPose {
  /** Step forward (+) or back (-), and sideways, in meters. */
  stepZ: number;
  stepX: number;
  /** How far the hips sink. */
  crouch: number;
  /** The torso: twist (+ turns the chest to the boxer's left), lean forward, lean sideways (+ to the right). */
  twist: number;
  lean: number;
  side: number;
  /** The head: turn (+ to the left), nod (+ down), tilt. */
  yaw: number;
  pitch: number;
  roll: number;
  /** The gloves, in the space of the chest, and where the elbows point. */
  gloveL: Vec;
  gloveR: Vec;
  elbowL: Vec;
  elbowR: Vec;
  /** Falling backwards, in radians (0 standing, ~1.5 flat on the canvas). */
  fall: number;
}

export interface Looks {
  name: string;
  skin: number;
  trunks: number;
  trim: number;
  gloves: number;
  boots: number;
  hair: number;
  /** "short", "mohawk", "bald", "topknot", "spiky". */
  hairStyle: string;
  /** A belt / headband color, or null. */
  band: number | null;
  /** Scale of the whole body (1 = 1.8 m). */
  size: number;
  /** How broad the shoulders and the torso are. */
  bulk: number;
}

const SHOULDER_Y = 0.45;
const SHOULDER_X = 0.23;
const UPPER_ARM = 0.3;
const FOREARM = 0.29;
const THIGH = 0.42;
const SHIN = 0.41;
const HIP_HEIGHT = 0.93;

export const GUARD: BoxerPose = {
  stepZ: 0,
  stepX: 0,
  crouch: 0.06,
  twist: 0.12,
  lean: 0.12,
  side: 0,
  yaw: -0.1,
  pitch: 0.12,
  roll: 0,
  gloveL: [0.14, 0.56, 0.3],
  gloveR: [-0.1, 0.52, 0.22],
  elbowL: [0.6, -1, -0.1],
  elbowR: [-0.6, -1, -0.1],
  fall: 0,
};

/** The same pose for the other hand: the hooks and the uppercuts of the right are those of the left, mirrored. */
export function mirror(p: BoxerPose): BoxerPose {
  const m = (v: Vec): Vec => [-v[0], v[1], v[2]];
  return {
    ...p,
    stepX: -p.stepX,
    twist: -p.twist,
    side: -p.side,
    yaw: -p.yaw,
    roll: -p.roll,
    gloveL: m(p.gloveR),
    gloveR: m(p.gloveL),
    elbowL: m(p.elbowR),
    elbowR: m(p.elbowL),
  };
}

export function blend(a: BoxerPose, b: BoxerPose, w: number): BoxerPose {
  const n = (x: number, y: number) => x + (y - x) * w;
  const v = (x: Vec, y: Vec): Vec => [n(x[0], y[0]), n(x[1], y[1]), n(x[2], y[2])];
  return {
    stepZ: n(a.stepZ, b.stepZ),
    stepX: n(a.stepX, b.stepX),
    crouch: n(a.crouch, b.crouch),
    twist: n(a.twist, b.twist),
    lean: n(a.lean, b.lean),
    side: n(a.side, b.side),
    yaw: n(a.yaw, b.yaw),
    pitch: n(a.pitch, b.pitch),
    roll: n(a.roll, b.roll),
    gloveL: v(a.gloveL, b.gloveL),
    gloveR: v(a.gloveR, b.gloveR),
    elbowL: v(a.elbowL, b.elbowL),
    elbowR: v(a.elbowR, b.elbowR),
    fall: n(a.fall, b.fall),
  };
}

const pose = (changes: Partial<BoxerPose>): BoxerPose => ({ ...GUARD, ...changes });

// NOTE: The left hook: load on the left, then the torso whips to the right and
// the bent arm, elbow high, swings the glove across at head height.
const HOOK_LOAD = pose({ twist: 0.55, crouch: 0.1, gloveL: [0.34, 0.5, 0.12], elbowL: [1, -0.2, -0.4], lean: 0.15 });
const HOOK_HIT = pose({
  twist: -0.75, stepZ: 0.18, gloveL: [0.02, 0.56, 0.5], elbowL: [1, 0.35, -0.2], gloveR: [-0.12, 0.55, 0.2], yaw: -0.4, lean: 0.2,
});
// NOTE: The left uppercut: dip and load low, then drive up from the legs, the
// glove rising under the chin of the other.
const UPPER_LOAD = pose({ crouch: 0.2, twist: 0.4, side: -0.12, gloveL: [0.2, 0.2, 0.2], elbowL: [0.4, -1, -0.5], lean: 0.25 });
const UPPER_HIT = pose({
  crouch: 0.0, twist: -0.45, stepZ: 0.16, side: 0.1, lean: 0.0, pitch: -0.05, gloveL: [0.04, 0.64, 0.44], elbowL: [0.3, -1, 0.1],
  gloveR: [-0.12, 0.55, 0.2],
});

interface Key {
  at: number;
  pose: BoxerPose;
}

export interface Move {
  keys: Key[];
  /** When the blow lands, in seconds from the start. */
  impact?: number;
  /** Stay in the last pose (the knockout). */
  hold?: boolean;
}

function moveOf(keys: [number, BoxerPose][], impact?: number, hold = false): Move {
  return { keys: keys.map(([at, p]) => ({ at, pose: p })), impact, hold };
}

export const MOVES = {
  hook_left: moveOf([[0, GUARD], [0.14, HOOK_LOAD], [0.25, HOOK_HIT], [0.38, HOOK_HIT], [0.7, GUARD]], 0.25),
  hook_right: moveOf([[0, GUARD], [0.14, mirror(HOOK_LOAD)], [0.25, mirror(HOOK_HIT)], [0.38, mirror(HOOK_HIT)], [0.7, GUARD]], 0.25),
  uppercut_left: moveOf([[0, GUARD], [0.16, UPPER_LOAD], [0.28, UPPER_HIT], [0.42, UPPER_HIT], [0.75, GUARD]], 0.28),
  uppercut_right: moveOf(
    [[0, GUARD], [0.16, mirror(UPPER_LOAD)], [0.28, mirror(UPPER_HIT)], [0.42, mirror(UPPER_HIT)], [0.75, GUARD]],
    0.28,
  ),
  /** Hit on the right side of the face (by a left hook of the other), the head snaps to the left. */
  hit_hook_right: moveOf([
    [0, GUARD],
    [0.06, pose({ yaw: 0.9, roll: -0.35, twist: 0.45, side: -0.2, stepZ: -0.12, gloveL: [0.3, 0.35, 0.2], gloveR: [-0.25, 0.42, 0.15] })],
    [0.3, pose({ yaw: 0.5, roll: -0.2, twist: 0.25, stepZ: -0.2, side: -0.1 })],
    [0.65, GUARD],
  ]),
  hit_hook_left: moveOf([
    [0, GUARD],
    [0.06, mirror(pose({ yaw: 0.9, roll: -0.35, twist: 0.45, side: -0.2, stepZ: -0.12, gloveL: [0.3, 0.35, 0.2], gloveR: [-0.25, 0.42, 0.15] }))],
    [0.3, mirror(pose({ yaw: 0.5, roll: -0.2, twist: 0.25, stepZ: -0.2, side: -0.1 }))],
    [0.65, GUARD],
  ]),
  /** Hit under the chin: the head snaps back and up. */
  hit_uppercut: moveOf([
    [0, GUARD],
    [0.07, pose({ pitch: -0.9, lean: -0.35, stepZ: -0.18, crouch: -0.02, gloveL: [0.32, 0.4, 0.15], gloveR: [-0.32, 0.4, 0.15] })],
    [0.35, pose({ pitch: -0.4, lean: -0.15, stepZ: -0.25 })],
    [0.7, GUARD],
  ]),
  knockout: moveOf(
    [
      [0, GUARD],
      [0.12, pose({ pitch: -0.8, lean: -0.4, stepZ: -0.2, gloveL: [0.45, 0.6, 0.1], gloveR: [-0.45, 0.6, 0.1] })],
      [0.55, pose({ fall: 0.9, pitch: -0.6, lean: -0.3, stepZ: -0.35, gloveL: [0.55, 0.75, -0.1], gloveR: [-0.55, 0.7, -0.1], crouch: 0.15 })],
      [0.8, pose({ fall: 1.52, pitch: -0.2, lean: -0.1, stepZ: -0.45, gloveL: [0.5, 0.55, -0.2], gloveR: [-0.55, 0.65, -0.15], crouch: 0.3 })],
      [0.92, pose({ fall: 1.4, pitch: -0.3, lean: -0.1, stepZ: -0.47, gloveL: [0.55, 0.6, -0.15], gloveR: [-0.55, 0.7, -0.1], crouch: 0.3 })],
      [1.05, pose({ fall: 1.5, pitch: -0.1, lean: -0.1, stepZ: -0.48, gloveL: [0.6, 0.5, -0.2], gloveR: [-0.6, 0.6, -0.15], crouch: 0.3 })],
    ],
    undefined,
    true,
  ),
  victory: moveOf(
    [
      [0, GUARD],
      [0.3, pose({ crouch: 0.0, lean: -0.1, pitch: -0.3, gloveL: [0.32, 1.05, 0.05], gloveR: [-0.32, 1.05, 0.05], elbowL: [1, 0, 0], elbowR: [-1, 0, 0], twist: 0, yaw: 0 })],
      [0.6, pose({ crouch: 0.05, lean: -0.1, pitch: -0.25, gloveL: [0.3, 1.02, 0.1], gloveR: [-0.3, 1.02, 0.1], elbowL: [1, 0, 0], elbowR: [-1, 0, 0], twist: 0, yaw: 0 })],
    ],
    undefined,
    true,
  ),
  /** The miss of a punch: the glove meets the guard of the other. */
  blocked: moveOf([
    [0, GUARD],
    [0.08, pose({ gloveL: [0.08, 0.62, 0.25], gloveR: [-0.08, 0.62, 0.25], pitch: 0.35, stepZ: -0.08, crouch: 0.12 })],
    [0.4, GUARD],
  ]),
} satisfies Record<string, Move>;

export type MoveName = keyof typeof MOVES;

const smooth = (x: number) => x * x * (3 - 2 * x);

/** Solve the elbow (or the knee) of a two-bone limb from its root to its end. */
function solveJoint(root: THREE.Vector3, end: THREE.Vector3, a: number, b: number, pole: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const toEnd = new THREE.Vector3().subVectors(end, root);
  let d = toEnd.length();
  d = Math.min(Math.max(d, Math.abs(a - b) + 1e-3), a + b - 1e-3);
  const dir = toEnd.normalize();
  const x = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  const bend = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir)));
  if (bend.lengthSq() < 1e-8) {
    bend.set(0, -1, 0);
  }
  bend.normalize();
  return out.copy(root).addScaledVector(dir, x).addScaledVector(bend, h);
}

const UP = new THREE.Vector3(0, 1, 0);

/** Put a limb mesh (a capsule along y, of unit length) between two points. */
function placeBetween(mesh: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
  const delta = new THREE.Vector3().subVectors(to, from);
  const length = delta.length();
  mesh.position.copy(from).addScaledVector(delta, 0.5);
  mesh.quaternion.setFromUnitVectors(UP, delta.normalize());
  mesh.scale.set(1, length, 1);
}

export class Boxer {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly pelvis = new THREE.Group();
  readonly chest = new THREE.Group();
  readonly head = new THREE.Group();
  readonly gloves: [THREE.Mesh, THREE.Mesh];

  private readonly upperArms: THREE.Mesh[] = [];
  private readonly forearms: THREE.Mesh[] = [];
  private readonly thighs: THREE.Mesh[] = [];
  private readonly shins: THREE.Mesh[] = [];
  private readonly boots: THREE.Mesh[] = [];
  private readonly flashMaterials: THREE.MeshStandardMaterial[] = [];

  private current: BoxerPose = GUARD;
  private move: Move | null = null;
  private moveTime = 0;
  private impactDone = false;
  private onImpact: (() => void) | null = null;
  private onDone: (() => void) | null = null;
  private flash = 0;
  private clock = Math.random() * 10;
  /** Breathing and bouncing on the toes, 0 for none. */
  liveliness = 1;

  constructor(readonly looks: Looks) {
    const material = (color: number, roughness = 0.6, metalness = 0) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
      this.flashMaterials.push(m);
      return m;
    };
    const skin = material(looks.skin, 0.55);
    const trunks = material(looks.trunks, 0.35, 0.1);
    const trim = material(looks.trim, 0.3, 0.2);
    const gloves = material(looks.gloves, 0.25, 0.05);
    const boots = material(looks.boots, 0.45);
    const hair = material(looks.hair, 0.8);
    const dark = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.3 });
    const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });

    const shadowed = <T extends THREE.Mesh>(m: T): T => {
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    };

    this.root.add(this.body);
    this.body.add(this.pelvis);
    this.pelvis.add(this.chest);

    // The trunks and the belt.
    const shorts = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.19 * looks.bulk, 0.22 * looks.bulk, 0.34, 20), trunks));
    shorts.scale.z = 0.75;
    shorts.position.y = -0.08;
    this.pelvis.add(shorts);
    const belt = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.195 * looks.bulk, 0.195 * looks.bulk, 0.08, 20), trim));
    belt.scale.z = 0.76;
    belt.position.y = 0.1;
    this.pelvis.add(belt);
    const stripe = (sideX: number) => {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.3, 0.06), trim);
      s.position.set(sideX * 0.205 * looks.bulk, -0.08, 0);
      this.pelvis.add(s);
    };
    stripe(1);
    stripe(-1);

    // The torso.
    this.chest.position.y = 0.12;
    const torso = shadowed(new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.26, 8, 20), skin));
    torso.scale.set(1.32 * looks.bulk, 1, 0.78 * looks.bulk);
    torso.position.y = 0.25;
    this.chest.add(torso);
    const pecs = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), skin));
    pecs.scale.set(2.1 * looks.bulk, 0.9, 0.9 * looks.bulk);
    pecs.position.set(0, 0.36, 0.08 * looks.bulk);
    this.chest.add(pecs);
    for (const sx of [1, -1]) {
      const shoulder = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.085 * looks.bulk, 16, 12), skin));
      shoulder.position.set(sx * SHOULDER_X * looks.bulk, SHOULDER_Y, 0);
      this.chest.add(shoulder);
    }
    const neck = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.12, 12), skin));
    neck.position.y = 0.56;
    this.chest.add(neck);

    // The head.
    this.head.position.y = 0.66;
    this.chest.add(this.head);
    const skull = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.115, 24, 18), skin));
    skull.scale.set(0.92, 1.08, 1);
    this.head.add(skull);
    const jaw = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), skin));
    jaw.scale.set(1, 0.8, 1);
    jaw.position.set(0, -0.06, 0.03);
    this.head.add(jaw);
    for (const sx of [1, -1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), white);
      eye.position.set(sx * 0.04, 0.015, 0.1);
      this.head.add(eye);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.01, 8, 6), dark);
      pupil.position.set(sx * 0.04, 0.015, 0.115);
      this.head.add(pupil);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.012, 0.015), hair);
      brow.position.set(sx * 0.042, 0.045, 0.108);
      brow.rotation.z = sx * -0.25;
      this.head.add(brow);
      const ear = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), skin));
      ear.scale.set(0.5, 1, 0.8);
      ear.position.set(sx * 0.108, 0, 0);
      this.head.add(ear);
    }
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.04, 8), skin);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, -0.01, 0.12);
    this.head.add(nose);
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.008, 0.01), dark);
    mouth.position.set(0, -0.055, 0.105);
    this.head.add(mouth);
    this.addHair(looks, hair);
    if (looks.band !== null) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.108, 0.014, 8, 24), material(looks.band, 0.4));
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.05;
      band.scale.set(0.95, 1.05, 1);
      this.head.add(band);
    }

    // The limbs: capsules of unit length, stretched between the joints every frame.
    const limb = (radius: number, mat: THREE.Material) => {
      const geometry = new THREE.CapsuleGeometry(radius, 1, 6, 12);
      geometry.scale(1, 1 / (1 + 2 * radius), 1);
      const mesh = shadowed(new THREE.Mesh(geometry, mat));
      this.body.add(mesh);
      return mesh;
    };
    for (let i = 0; i < 2; i++) {
      this.upperArms.push(limb(0.055 * looks.bulk, skin));
      this.forearms.push(limb(0.048 * looks.bulk, skin));
      this.thighs.push(limb(0.075, skin));
      this.shins.push(limb(0.058, skin));
      const boot = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.16, 0.24), boots));
      boot.geometry.translate(0, 0.08, 0.04);
      this.body.add(boot);
      this.boots.push(boot);
      const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.05, 12), white);
      sock.position.y = 0.18;
      boot.add(sock);
    }
    const glove = () => {
      const g = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 16), gloves));
      g.scale.set(1.05, 1.0, 1.25);
      const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), gloves);
      thumb.position.set(0, 0.045, 0.03);
      g.add(thumb);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.07, 14), white);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.z = -0.085;
      g.add(cuff);
      this.body.add(g);
      return g;
    };
    this.gloves = [glove(), glove()];

    this.root.scale.setScalar(looks.size);
    this.apply(GUARD);
  }

  private addHair(looks: Looks, hair: THREE.Material): void {
    const cap = (scale: Vec, y: number) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), hair);
      m.scale.set(...scale);
      m.position.y = y;
      m.rotation.x = -0.25;
      this.head.add(m);
      return m;
    };
    switch (looks.hairStyle) {
      case "short":
        cap([0.98, 1.0, 1.05], 0.012);
        break;
      case "mohawk": {
        for (let i = 0; i < 6; i++) {
          const spike = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.1, 6), hair);
          const a = -0.9 + i * 0.4;
          spike.position.set(0, 0.11 * Math.cos(a) + 0.02, -0.11 * Math.sin(a));
          spike.rotation.x = -a;
          this.head.add(spike);
        }
        break;
      }
      case "topknot": {
        cap([0.98, 0.95, 1.05], 0.012);
        const knot = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 10), hair);
        knot.position.set(0, 0.14, -0.04);
        this.head.add(knot);
        break;
      }
      case "spiky": {
        cap([1.0, 1.0, 1.05], 0.012);
        for (let i = 0; i < 9; i++) {
          const spike = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.09, 6), hair);
          const a = (i / 9) * Math.PI * 2;
          spike.position.set(Math.cos(a) * 0.07, 0.11, Math.sin(a) * 0.06 - 0.02);
          spike.rotation.set(Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6);
          this.head.add(spike);
        }
        break;
      }
      default:
        break;
    }
  }

  /** Start a move; `onImpact` runs when the blow lands, `onDone` when it ends. */
  play(name: MoveName, onImpact?: () => void, onDone?: () => void): void {
    const move = MOVES[name];
    this.move = { keys: [{ at: 0, pose: this.current }, ...move.keys.slice(1)], impact: move.impact, hold: move.hold };
    this.moveTime = 0;
    this.impactDone = false;
    this.onImpact = onImpact ?? null;
    this.onDone = onDone ?? null;
  }

  /** Back to the guard, at once (e.g., a new fight). */
  resetPose(): void {
    this.move = null;
    this.current = GUARD;
    this.apply(GUARD);
  }

  get busy(): boolean {
    return this.move !== null && !this.move.hold;
  }

  /** Glow white for a moment (hit). */
  hitFlash(): void {
    this.flash = 1;
  }

  update(dt: number): void {
    this.clock += dt;
    let target = GUARD;
    if (this.move !== null) {
      this.moveTime += dt;
      const keys = this.move.keys;
      const end = keys[keys.length - 1].at;
      if (this.move.impact !== undefined && !this.impactDone && this.moveTime >= this.move.impact) {
        this.impactDone = true;
        this.onImpact?.();
      }
      if (this.moveTime >= end) {
        target = keys[keys.length - 1].pose;
        if (!this.move.hold) {
          const done = this.onDone;
          this.move = null;
          done?.();
        }
      } else {
        let i = 0;
        while (i < keys.length - 2 && keys[i + 1].at <= this.moveTime) {
          i++;
        }
        const a = keys[i];
        const b = keys[i + 1];
        target = blend(a.pose, b.pose, smooth((this.moveTime - a.at) / Math.max(1e-6, b.at - a.at)));
      }
      this.current = target;
    } else {
      this.current = GUARD;
    }

    // NOTE: Alive: bounce on the toes, breathe, and keep the hands moving a little.
    const live = this.move?.hold ? 0 : this.liveliness;
    const t = this.clock;
    const bounce = Math.abs(Math.sin(t * 4.2)) * 0.03 * live;
    const sway = Math.sin(t * 2.1) * 0.025 * live;
    const p: BoxerPose = {
      ...this.current,
      crouch: this.current.crouch + bounce,
      stepX: this.current.stepX + sway,
      twist: this.current.twist + Math.sin(t * 1.7) * 0.05 * live,
      gloveL: [this.current.gloveL[0], this.current.gloveL[1] + Math.sin(t * 4.2 + 1) * 0.015 * live, this.current.gloveL[2]],
      gloveR: [this.current.gloveR[0], this.current.gloveR[1] + Math.sin(t * 4.2 + 2.3) * 0.015 * live, this.current.gloveR[2]],
    };
    this.apply(p);

    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 5);
      for (const m of this.flashMaterials) {
        m.emissive.setRGB(this.flash, this.flash * 0.8, this.flash * 0.6);
      }
    }
  }

  private apply(p: BoxerPose): void {
    const bulk = this.looks.bulk;
    // NOTE: Falling backwards turns the whole body about the heels.
    this.body.rotation.x = -p.fall;
    this.body.position.set(p.stepX, 0, p.stepZ);
    this.pelvis.position.set(0, HIP_HEIGHT - p.crouch, 0);
    this.pelvis.rotation.set(0, p.twist * 0.35, 0);
    this.chest.rotation.set(p.lean, p.twist * 0.65, -p.side, "YXZ");
    this.head.rotation.set(p.pitch, p.yaw, p.roll, "YXZ");
    this.body.updateMatrixWorld(true);

    const toBody = new THREE.Matrix4().copy(this.body.matrixWorld).invert();
    const inBody = (object: THREE.Object3D, local: THREE.Vector3) => local.applyMatrix4(object.matrixWorld).applyMatrix4(toBody);
    const chestDirection = (v: Vec) =>
      new THREE.Vector3(...v).applyQuaternion(this.chest.getWorldQuaternion(new THREE.Quaternion())).applyQuaternion(
        this.body.getWorldQuaternion(new THREE.Quaternion()).invert(),
      );

    // The arms.
    const sides: [Vec, Vec, number][] = [
      [p.gloveL, p.elbowL, 1],
      [p.gloveR, p.elbowR, -1],
    ];
    sides.forEach(([gloveAt, elbowPole, sx], i) => {
      const shoulder = inBody(this.chest, new THREE.Vector3(sx * SHOULDER_X * bulk, SHOULDER_Y, 0));
      const wristTarget = inBody(this.chest, new THREE.Vector3(...gloveAt));
      const elbow = solveJoint(shoulder, wristTarget, UPPER_ARM * bulk, FOREARM * bulk, chestDirection(elbowPole), new THREE.Vector3());
      // NOTE: The glove sits on the end of the forearm, even if the target is out of reach.
      const wrist = elbow.clone().add(wristTarget.clone().sub(elbow).normalize().multiplyScalar(FOREARM * bulk));
      placeBetween(this.upperArms[i], shoulder, elbow);
      placeBetween(this.forearms[i], elbow, wrist);
      const glove = this.gloves[i];
      const along = wrist.clone().sub(elbow).normalize();
      glove.position.copy(wrist).addScaledVector(along, 0.05);
      glove.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), along);
    });

    // The legs: the feet stay planted, the knees bend forward and a little out.
    const feet: Vec[] = [
      [0.17, 0, 0.14],
      [-0.17, 0, -0.14],
    ];
    feet.forEach((foot, i) => {
      const sx = i === 0 ? 1 : -1;
      const hip = inBody(this.pelvis, new THREE.Vector3(sx * 0.1, -0.06, 0));
      const ankle = new THREE.Vector3(foot[0] - p.stepX * 0.3, 0.09, foot[2] - p.stepZ * 0.4);
      const knee = solveJoint(hip, ankle, THIGH, SHIN, new THREE.Vector3(sx * 0.3, 0, 1), new THREE.Vector3());
      placeBetween(this.thighs[i], hip, knee);
      placeBetween(this.shins[i], knee, ankle);
      this.boots[i].position.set(ankle.x, 0, ankle.z - 0.02);
      this.boots[i].rotation.y = sx * 0.25;
    });
  }

  /** Where the head is, in the world (for the sparks). */
  headWorld(): THREE.Vector3 {
    return this.head.getWorldPosition(new THREE.Vector3());
  }
}
