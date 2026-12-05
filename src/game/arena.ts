// The arena: a raised ring with its canvas, posts, turnbuckles and three
// ropes, the lighting truss with the spotlights and their beams, the stands
// full of a cheering crowd with camera flashes, and the broadcast camera which
// follows the fight, shakes on the blows and circles the knockout.

import * as THREE from "three";
import { Boxer, type Looks } from "./boxer";

const RING = 6.2;
const PLATFORM = 0.9;

function canvasTexture(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d")!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

interface Spark {
  points: THREE.Points;
  velocities: Float32Array;
  life: number;
}

interface Ring {
  mesh: THREE.Mesh;
  life: number;
}

export class Arena {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
  player: Boxer;
  opponent: Boxer;

  private crowd!: THREE.InstancedMesh;
  private crowdBase: { x: number; y: number; z: number; phase: number; rot: number }[] = [];
  private flashes!: THREE.Points;
  private sparks: Spark[] = [];
  private rings: Ring[] = [];
  private beams: THREE.Mesh[] = [];
  private shake = 0;
  private time = 0;
  /** How excited the crowd is, 0 to 1; decays. */
  excitement = 0.2;
  /** The camera: "fight" follows the two; "ko" circles the fallen; "intro" sweeps in. */
  cameraMode: "fight" | "ko" | "intro" | "menu" = "menu";
  private cameraTime = 0;
  private focus = new THREE.Vector3(0, PLATFORM + 1.3, 0);
  private zoom = 0;
  private koTarget = new THREE.Vector3();

  constructor(container: HTMLElement, playerLooks: Looks, opponentLooks: Looks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x05060c);
    this.scene.fog = new THREE.FogExp2(0x070812, 0.035);

    this.buildLights();
    this.buildRing();
    this.buildStands();

    this.player = new Boxer(playerLooks);
    this.opponent = new Boxer(opponentLooks);
    this.placeBoxers();

    window.addEventListener("resize", () => this.resize());
    this.resize();
  }

  /** Swap the opponent (a new level). */
  setOpponent(looks: Looks): void {
    this.scene.remove(this.opponent.root);
    this.opponent = new Boxer(looks);
    this.placeBoxers();
  }

  private placeBoxers(): void {
    const p = this.player.root;
    const o = this.opponent.root;
    p.position.set(-0.55, PLATFORM, 0);
    p.rotation.y = Math.PI / 2;
    o.position.set(0.55, PLATFORM, 0);
    o.rotation.y = -Math.PI / 2;
    this.scene.add(p);
    this.scene.add(o);
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // NOTE: On a narrow (portrait) screen, widen the view so that both boxers fit.
    this.camera.fov = w / h < 1 ? 58 : 38;
    this.camera.updateProjectionMatrix();
  }

  private buildLights(): void {
    this.scene.add(new THREE.HemisphereLight(0x8899ff, 0x221111, 0.35));
    const key = new THREE.SpotLight(0xfff2dd, 110, 30, 0.42, 0.45, 1.6);
    key.position.set(0, 11, 2.5);
    key.target.position.set(0, PLATFORM, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0002;
    key.shadow.camera.near = 4;
    key.shadow.camera.far = 20;
    this.scene.add(key, key.target);

    const colors = [0x6fa8ff, 0xff5a7a, 0x6fa8ff, 0xff5a7a];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const spot = new THREE.SpotLight(colors[i], 45, 30, 0.35, 0.6, 1.5);
      spot.position.set(Math.cos(a) * 6, 9, Math.sin(a) * 6);
      spot.target.position.set(0, PLATFORM, 0);
      this.scene.add(spot, spot.target);

      // NOTE: A faint cone of light through the haze, as on fight night.
      const length = spot.position.distanceTo(spot.target.position);
      const beam = new THREE.Mesh(
        new THREE.ConeGeometry(1.9, length, 32, 1, true),
        new THREE.MeshBasicMaterial({
          color: colors[i],
          transparent: true,
          opacity: 0.05,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      beam.geometry.translate(0, -length / 2, 0);
      beam.position.copy(spot.position);
      beam.lookAt(spot.target.position);
      beam.rotateX(-Math.PI / 2);
      this.scene.add(beam);
      this.beams.push(beam);
    }

    // The truss above the ring, with its lamps.
    const truss = new THREE.MeshStandardMaterial({ color: 0x222228, metalness: 0.8, roughness: 0.4 });
    const lamp = new THREE.MeshBasicMaterial({ color: 0xfff6e0 });
    for (const [w, d, x, z] of [
      [8, 0.25, 0, 3.6],
      [8, 0.25, 0, -3.6],
      [0.25, 7.2, 3.9, 0],
      [0.25, 7.2, -3.9, 0],
    ]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(w, 0.25, d), truss);
      beam.position.set(x, 9.4, z);
      this.scene.add(beam);
    }
    for (let i = -3; i <= 3; i++) {
      for (const z of [3.6, -3.6]) {
        const l = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.25, 12), lamp);
        l.position.set(i * 1.1, 9.15, z);
        this.scene.add(l);
      }
    }
  }

  private buildRing(): void {
    // The platform with its skirt.
    const skirt = canvasTexture(2048, 256, (g) => {
      const gradient = g.createLinearGradient(0, 0, 0, 256);
      gradient.addColorStop(0, "#13163a");
      gradient.addColorStop(1, "#05060f");
      g.fillStyle = gradient;
      g.fillRect(0, 0, 2048, 256);
      g.font = "900 120px 'Arial Black', Impact, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = "#ffd23f";
      g.fillText("KANA  BOXING", 700, 132);
      g.font = "bold 150px 'Noto Sans JP', 'Noto Sans CJK JP', 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
      g.fillStyle = "#ff3355";
      g.fillText("かな ・ カナ", 1600, 136);
    });
    const platform = new THREE.Mesh(
      new THREE.BoxGeometry(RING + 0.8, PLATFORM, RING + 0.8),
      new THREE.MeshStandardMaterial({ map: skirt, roughness: 0.7 }),
    );
    platform.position.y = PLATFORM / 2;
    platform.receiveShadow = true;
    this.scene.add(platform);

    const canvas = canvasTexture(1024, 1024, (g) => {
      g.fillStyle = "#2a64c9";
      g.fillRect(0, 0, 1024, 1024);
      // The weave of the canvas.
      g.globalAlpha = 0.06;
      for (let i = 0; i < 1024; i += 4) {
        g.fillStyle = i % 8 === 0 ? "#ffffff" : "#000000";
        g.fillRect(i, 0, 2, 1024);
        g.fillRect(0, i, 1024, 2);
      }
      g.globalAlpha = 1;
      g.strokeStyle = "rgba(255,255,255,0.85)";
      g.lineWidth = 18;
      g.strokeRect(40, 40, 944, 944);
      g.beginPath();
      g.arc(512, 512, 190, 0, Math.PI * 2);
      g.fillStyle = "rgba(255,255,255,0.12)";
      g.fill();
      g.lineWidth = 10;
      g.stroke();
      g.font = "bold 230px 'Noto Sans JP', 'Noto Sans CJK JP', 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = "rgba(255,255,255,0.9)";
      g.fillText("拳", 512, 520);
      g.font = "900 64px 'Arial Black', Impact, sans-serif";
      g.fillStyle = "rgba(255,210,63,0.95)";
      g.fillText("KANA BOXING", 512, 200);
      g.fillText("CHAMPIONSHIP", 512, 840);
      // Blood-red corners for the red boxer, blue for the blue one.
      g.fillStyle = "rgba(220,30,50,0.6)";
      g.beginPath();
      g.moveTo(40, 40);
      g.lineTo(200, 40);
      g.lineTo(40, 200);
      g.fill();
      g.fillStyle = "rgba(40,80,255,0.6)";
      g.beginPath();
      g.moveTo(984, 984);
      g.lineTo(824, 984);
      g.lineTo(984, 824);
      g.fill();
    });
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(RING + 0.8, RING + 0.8),
      new THREE.MeshStandardMaterial({ map: canvas, roughness: 0.85 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = PLATFORM + 0.001;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // The posts, the turnbuckles and the ropes.
    const half = RING / 2;
    const corners: [number, number, number][] = [
      [-half, -half, 0xd81e32],
      [half, -half, 0xf2f2f2],
      [half, half, 0x2850ff],
      [-half, half, 0xf2f2f2],
    ];
    const post = new THREE.MeshStandardMaterial({ color: 0xbfc4cc, metalness: 0.9, roughness: 0.25 });
    for (const [x, z, color] of corners) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.55, 16), post);
      p.position.set(x, PLATFORM + 0.775, z);
      p.castShadow = true;
      this.scene.add(p);
      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 1.2, 0.22),
        new THREE.MeshStandardMaterial({ color, roughness: 0.5 }),
      );
      pad.position.set(x, PLATFORM + 0.8, z);
      pad.rotation.y = Math.PI / 4;
      pad.castShadow = true;
      this.scene.add(pad);
    }
    const ropeColors = [0xd81e32, 0xf4f4f4, 0x2850ff];
    ropeColors.forEach((color, level) => {
      const material = new THREE.MeshStandardMaterial({ color, roughness: 0.35, emissive: color, emissiveIntensity: 0.12 });
      for (let i = 0; i < 4; i++) {
        const [ax, az] = corners[i];
        const [bx, bz] = corners[(i + 1) % 4];
        const from = new THREE.Vector3(ax, PLATFORM + 0.42 + level * 0.36, az);
        const to = new THREE.Vector3(bx, from.y, bz);
        const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, from.distanceTo(to), 10), material);
        rope.position.copy(from).lerp(to, 0.5);
        rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
        rope.castShadow = true;
        this.scene.add(rope);
      }
    });

    // The arena floor.
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x0b0b10, roughness: 0.9 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  private buildStands(): void {
    const tiers = 9;
    const seatMaterial = new THREE.MeshStandardMaterial({ color: 0x15161f, roughness: 0.9 });
    const positions: { x: number; y: number; z: number; rot: number }[] = [];
    for (let side = 0; side < 4; side++) {
      const angle = (side * Math.PI) / 2;
      const ax = Math.cos(angle);
      const az = Math.sin(angle);
      for (let tier = 0; tier < tiers; tier++) {
        const distance = 7 + tier * 0.9;
        const height = tier * 0.55;
        const width = 2 * distance;
        const step = new THREE.Mesh(new THREE.BoxGeometry(width, 0.55, 0.9), seatMaterial);
        step.position.set(ax * distance, height + 0.27, az * distance);
        step.rotation.y = -angle + Math.PI / 2;
        step.receiveShadow = true;
        this.scene.add(step);
        for (let s = -width / 2 + 0.4; s < width / 2 - 0.4; s += 0.55) {
          if (Math.random() < 0.12) {
            continue;
          }
          const tx = -az * s;
          const tz = ax * s;
          positions.push({ x: ax * distance + tx, y: height + 0.55, z: az * distance + tz, rot: angle + Math.PI / 2 });
        }
      }
    }

    // NOTE: Each fan is a torso with a head, one instanced mesh for all of them.
    const fan = new THREE.CapsuleGeometry(0.17, 0.35, 4, 8);
    fan.translate(0, 0.35, 0);
    const head = new THREE.SphereGeometry(0.12, 8, 6);
    head.translate(0, 0.78, 0);
    const merged = mergeGeometries([fan, head]);
    this.crowd = new THREE.InstancedMesh(merged, new THREE.MeshStandardMaterial({ roughness: 0.8 }), positions.length);
    const palette = [0xc0392b, 0x2980b9, 0xf1c40f, 0x27ae60, 0x8e44ad, 0xecf0f1, 0x34495e, 0xe67e22, 0x16a085, 0xd35400];
    const color = new THREE.Color();
    positions.forEach((p, i) => {
      this.crowdBase.push({ ...p, phase: Math.random() * Math.PI * 2 });
      color.setHex(palette[i % palette.length]).multiplyScalar(0.45 + Math.random() * 0.4);
      this.crowd.setColorAt(i, color);
    });
    this.scene.add(this.crowd);

    // The camera flashes in the stands.
    const count = 60;
    const flashGeometry = new THREE.BufferGeometry();
    flashGeometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.flashes = new THREE.Points(
      flashGeometry,
      new THREE.PointsMaterial({
        color: 0xffffff,
        size: 0.35,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        map: glowTexture(),
      }),
    );
    this.scene.add(this.flashes);
  }

  /** Burst sparks (and a shock ring) where a blow lands. */
  impact(at: THREE.Vector3, color = 0xffd23f, strength = 1): void {
    const count = Math.round(40 * strength);
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions.set([at.x, at.y, at.z], i * 3);
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize();
      v.multiplyScalar((2 + Math.random() * 4) * strength);
      velocities.set([v.x, v.y, v.z], i * 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        color,
        size: 0.09,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        map: glowTexture(),
      }),
    );
    this.scene.add(points);
    this.sparks.push({ points, velocities, life: 1 });

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.05, 0.1, 32),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }),
    );
    ring.position.copy(at);
    ring.lookAt(this.camera.position);
    this.scene.add(ring);
    this.rings.push({ mesh: ring, life: 1 });
    this.shake = Math.max(this.shake, 0.6 * strength);
    this.zoom = Math.min(1, this.zoom + 0.5 * strength);
    this.excitement = Math.min(1, this.excitement + 0.35 * strength);
  }

  knockoutCamera(fallen: Boxer): void {
    this.cameraMode = "ko";
    this.cameraTime = 0;
    // NOTE: The fallen boxer lies on their back, behind where they stood: look at their middle.
    this.koTarget.copy(fallen.root.localToWorld(new THREE.Vector3(0, 0.3, -1.1)));
  }

  setCamera(mode: "fight" | "intro" | "menu"): void {
    this.cameraMode = mode;
    this.cameraTime = 0;
  }

  update(dt: number): void {
    this.time += dt;
    this.cameraTime += dt;
    this.player.update(dt);
    this.opponent.update(dt);
    this.excitement = Math.max(0.15, this.excitement - dt * 0.15);

    // The crowd bobs, and jumps when excited.
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3(1, 1, 1);
    const position = new THREE.Vector3();
    this.crowdBase.forEach((b, i) => {
      const jump = Math.max(0, Math.sin(this.time * (5 + (i % 5)) + b.phase)) * 0.22 * this.excitement;
      position.set(b.x, b.y + jump, b.z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -b.rot + Math.sin(this.time + b.phase) * 0.2);
      m.compose(position, q, s);
      this.crowd.setMatrixAt(i, m);
    });
    this.crowd.instanceMatrix.needsUpdate = true;

    // The flashes: a few at a time, more when the crowd is excited.
    const flash = this.flashes.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < flash.count; i++) {
      if (Math.random() < 0.02 + this.excitement * 0.1) {
        const b = this.crowdBase[Math.floor(Math.random() * this.crowdBase.length)];
        flash.setXYZ(i, b.x, b.y + 0.9, b.z);
      } else if (Math.random() < 0.3) {
        flash.setXYZ(i, 0, -50, 0);
      }
    }
    flash.needsUpdate = true;

    this.beams.forEach((beam, i) => {
      (beam.material as THREE.MeshBasicMaterial).opacity = 0.04 + 0.02 * Math.sin(this.time * 0.7 + i) + this.excitement * 0.03;
    });

    for (const spark of [...this.sparks]) {
      spark.life -= dt * 1.6;
      const attribute = spark.points.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < attribute.count; i++) {
        spark.velocities[i * 3 + 1] -= 9 * dt;
        attribute.setXYZ(
          i,
          attribute.getX(i) + spark.velocities[i * 3] * dt,
          attribute.getY(i) + spark.velocities[i * 3 + 1] * dt,
          attribute.getZ(i) + spark.velocities[i * 3 + 2] * dt,
        );
      }
      attribute.needsUpdate = true;
      (spark.points.material as THREE.PointsMaterial).opacity = Math.max(0, spark.life);
      if (spark.life <= 0) {
        this.scene.remove(spark.points);
        spark.points.geometry.dispose();
        this.sparks.splice(this.sparks.indexOf(spark), 1);
      }
    }
    for (const ring of [...this.rings]) {
      ring.life -= dt * 3;
      ring.mesh.scale.setScalar(1 + (1 - ring.life) * 9);
      (ring.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, ring.life);
      if (ring.life <= 0) {
        this.scene.remove(ring.mesh);
        this.rings.splice(this.rings.indexOf(ring), 1);
      }
    }

    this.updateCamera(dt);
    this.renderer.render(this.scene, this.camera);
  }

  private updateCamera(dt: number): void {
    const t = this.cameraTime;
    const eye = new THREE.Vector3();
    const look = new THREE.Vector3();
    const portrait = this.camera.aspect < 1;
    switch (this.cameraMode) {
      case "menu": {
        const a = this.time * 0.08;
        eye.set(Math.sin(a) * 7.5, PLATFORM + 2.6, Math.cos(a) * 7.5);
        look.set(0, PLATFORM + 1.0, 0);
        break;
      }
      case "intro": {
        const k = Math.min(1, t / 2.2);
        const e = 1 - Math.pow(1 - k, 3);
        const a = (1 - e) * 1.6;
        // NOTE: It ends exactly where the fight camera starts.
        const r = 7.5 - (7.5 - (portrait ? 5.6 : 4.6)) * e;
        eye.set(Math.sin(a) * r - 0.7 * e, PLATFORM + 2.4 - 0.7 * e, Math.cos(a) * r);
        look.set(0.05 * e, PLATFORM + 1.25, 0);
        break;
      }
      case "fight": {
        // NOTE: The broadcast angle: from the side, a little in front of the player.
        const breathe = Math.sin(this.time * 0.4) * 0.15;
        const distance = (portrait ? 5.6 : 4.6) - this.zoom * 0.5;
        eye.set(-0.7 + breathe, PLATFORM + 1.7 - this.zoom * 0.1, distance);
        look.set(0.05, PLATFORM + 1.25, 0);
        break;
      }
      case "ko": {
        const a = 0.6 + t * 0.35;
        eye.set(this.koTarget.x + Math.sin(a) * 2.6, PLATFORM + 1.2 + Math.max(0, 1.4 - t * 0.5), this.koTarget.z + Math.cos(a) * 2.6);
        look.copy(this.koTarget);
        break;
      }
    }
    this.zoom = Math.max(0, this.zoom - dt * 1.5);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.5);
      const k = this.shake * this.shake * 0.08;
      eye.add(new THREE.Vector3((Math.random() - 0.5) * k, (Math.random() - 0.5) * k, (Math.random() - 0.5) * k));
    }
    const follow = this.cameraMode === "fight" ? 1 - Math.pow(0.02, dt) : 1 - Math.pow(0.1, dt);
    if (this.camera.position.lengthSq() === 0) {
      this.camera.position.copy(eye);
    }
    this.camera.position.lerp(eye, this.cameraMode === "intro" ? 1 : follow);
    this.focus.lerp(look, this.cameraMode === "intro" ? 1 : follow);
    this.camera.lookAt(this.focus);
  }
}

let glow: THREE.Texture | null = null;

function glowTexture(): THREE.Texture {
  if (glow === null) {
    glow = canvasTexture(64, 64, (g) => {
      const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gradient.addColorStop(0, "rgba(255,255,255,1)");
      gradient.addColorStop(0.3, "rgba(255,255,255,0.6)");
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gradient;
      g.fillRect(0, 0, 64, 64);
    });
  }
  return glow;
}

/** Merge geometries which have the same attributes (position, normal, uv). */
function mergeGeometries(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const parts = geometries.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "uv"]) {
    const arrays = parts.map((g) => g.getAttribute(name).array as Float32Array);
    const total = arrays.reduce((n, a) => n + a.length, 0);
    const out = new Float32Array(total);
    let offset = 0;
    for (const a of arrays) {
      out.set(a, offset);
      offset += a.length;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(out, parts[0].getAttribute(name).itemSize));
  }
  return merged;
}
