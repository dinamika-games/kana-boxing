// Kana Boxing: the screens (the sessions, the levels, the fight and its
// result), the camera panel, and the loop which drives the arena.

import "./style.css";
import { levelsOf, type Level, type Script } from "./kana/data";
import { PUNCH_LABELS, type Punch } from "./kana/quiz";
import { Arena } from "./game/arena";
import { Sound } from "./game/audio";
import { OPPONENTS, PLAYER_LOOKS, opponentOf } from "./game/characters";
import { Fight, escapeHtml, type FightResult } from "./game/fight";
import { Sessions, recordWin, type Session } from "./storage";
import { VisionClient, now, type Move } from "./vision/client";
import { HandPointer, StickyTargets, type Point } from "./vision/pointer";

const sessions = new Sessions();
const sound = new Sound();
const vision = new VisionClient();
const arena = new Arena(document.getElementById("stage")!, PLAYER_LOOKS, OPPONENTS[0].looks);
const screen = document.getElementById("screen")!;
const panel = document.getElementById("camera-panel") as HTMLCanvasElement;

let session: Session | null = null;
let fight: Fight | null = null;
let lastMove: { move: Move; at: number } | null = null;

const levelCache: Record<Script, Level[]> = { hiragana: levelsOf("hiragana"), katakana: levelsOf("katakana") };

vision.onMove = (move) => {
  lastMove = { move, at: now() };
  fight?.move(move);
};
vision.onStatus = () => {
  document.querySelectorAll<HTMLElement>(".vision-status").forEach((el) => (el.textContent = visionText()));
};

function visionText(): string {
  if (vision.state === "running") {
    const on = vision.backend === "webgpu" ? "GPU" : "CPU";
    return vision.seesPlayer ? `Camera: I see you · ${vision.rate.toFixed(0)} poses/s on the ${on}` : "Camera: step in front, the whole body in the picture";
  }
  return vision.status || "Camera off";
}

window.addEventListener("pointerdown", () => sound.unlock());
window.addEventListener("keydown", () => sound.unlock());

/** The countdown to the next level on the result screen, if any. */
let autoNext = 0;
const AUTO_NEXT_SECONDS = 15;

function show(html: string): void {
  clearInterval(autoNext);
  screen.innerHTML = html;
  screen.classList.add("visible");
}

function hide(): void {
  clearInterval(autoNext);
  screen.classList.remove("visible");
  screen.innerHTML = "";
}

function on(selector: string, event: string, handler: (el: HTMLElement, e: Event) => void): void {
  screen.querySelectorAll<HTMLElement>(selector).forEach((el) => el.addEventListener(event, (e) => handler(el, e)));
}

// ---------------------------------------------------------------- the title

function titleScreen(): void {
  arena.setCamera("menu");
  const last = sessions.last();
  show(`
    <div class="title-screen">
      <h1><span class="jp">かな</span> KANA BOXING <span class="jp">カナ</span></h1>
      <p class="tagline">Read the letter. Throw the right punch. Win the fight.</p>
      <div class="menu">
        ${last ? `<button class="primary continue">Continue as ${escapeHtml(last.name)}</button>` : ""}
        <button class="${last ? "" : "primary"} sessions">${last ? "Sessions" : "Start"}</button>
      </div>
      <p class="small">Works offline. The camera picture stays on this computer.</p>
    </div>`);
  on(".continue", "click", () => openSession(last!));
  on(".sessions", "click", () => sessionsScreen());
}

function sessionsScreen(): void {
  const list = sessions.list();
  const rows = list
    .map((s) => {
      const h = s.tracks.hiragana;
      const k = s.tracks.katakana;
      return `
      <div class="session-row" data-id="${s.id}">
        <button class="open">
          <b>${escapeHtml(s.name)}</b>
          <span>Hiragana ${h.opened}/${levelCache.hiragana.length} · Katakana ${k.opened}/${levelCache.katakana.length} · ${s.totals.wins} wins</span>
          <small>${new Date(s.updated).toLocaleString()}</small>
        </button>
        <button class="delete" title="Delete">🗑</button>
      </div>`;
    })
    .join("");
  show(`
    <div class="panel-screen">
      <h2>Sessions</h2>
      <form class="new-session">
        <input name="name" maxlength="24" placeholder="Your boxer name" autocomplete="off" />
        <button class="primary" type="submit">New session</button>
      </form>
      <div class="session-list">${rows || '<p class="small">No sessions yet: name your boxer above.</p>'}</div>
      <button class="back">Back</button>
    </div>`);
  screen.querySelector<HTMLInputElement>("input")!.focus();
  on(".new-session", "submit", (form, e) => {
    e.preventDefault();
    const name = (form.querySelector("input") as HTMLInputElement).value;
    openSession(sessions.create(name || "Boxer"));
  });
  on(".session-row .open", "click", (el) => openSession(sessions.get(el.parentElement!.dataset.id!)!));
  on(".session-row .delete", "click", (el) => {
    const s = sessions.get(el.parentElement!.dataset.id!)!;
    if (confirm(`Delete the session of ${s.name}, with all its progress?`)) {
      sessions.delete(s.id);
      sessionsScreen();
    }
  });
  on(".back", "click", () => titleScreen());
}

function openSession(s: Session): void {
  session = s;
  sessions.touch(s);
  levelsScreen();
}

// ---------------------------------------------------------------- the levels

function levelsScreen(): void {
  const s = session!;
  arena.setCamera("menu");
  const levels = levelCache[s.script];
  const track = s.tracks[s.script];
  if (s.input === "camera") {
    void vision.start();
  }
  const cards = levels
    .map((level, i) => {
      const open = i < track.opened;
      const stars = track.stars[level.id] ?? 0;
      const next = open && stars === 0;
      const opponent = opponentOf(i);
      const sample = level.kana.slice(0, level.kind === "words" ? 2 : 5).map((k) => k.glyph).join(" ");
      return `
      <button class="level ${open ? "open" : "locked"} ${next ? "next" : ""}" data-index="${i}" ${open ? "" : "disabled"}>
        <span class="number">${i + 1}</span>
        <span class="sample">${open ? sample : "🔒"}</span>
        <span class="title">${escapeHtml(level.title)}</span>
        <span class="vs">vs ${escapeHtml(opponent.looks.name)}</span>
        <span class="stars">${open ? "★".repeat(stars) + "☆".repeat(3 - stars) : "Win level " + i + " to open"}</span>
      </button>`;
    })
    .join("");
  show(`
    <div class="panel-screen wide">
      <div class="levels-head">
        <h2>${escapeHtml(s.name)}</h2>
        <div class="tabs">
          <button class="tab ${s.script === "hiragana" ? "active" : ""}" data-script="hiragana">ひらがな Hiragana</button>
          <button class="tab ${s.script === "katakana" ? "active" : ""}" data-script="katakana">カタカナ Katakana</button>
        </div>
        <div class="tabs input">
          <button class="tab ${s.input === "camera" ? "active" : ""}" data-input="camera">📷 Box with the camera</button>
          <button class="tab ${s.input === "keys" ? "active" : ""}" data-input="keys">⌨ Keys / touch</button>
        </div>
      </div>
      <p class="how">${
        s.input === "camera"
          ? `Stand 2.5–3 m from the camera, whole body in the picture. Throw a <b>hook</b> or an <b>uppercut</b> with your <b>left</b> or <b>right</b> hand: each punch picks one reading. <span class="vision-status">${escapeHtml(visionText())}</span>`
          : "Q = left hook, E = right hook, A = left uppercut, D = right uppercut (or 1–4, or tap the reading)."
      } Time to answer now: <b>${s.timing[s.input].limit.toFixed(1)} s</b> a kana, <b>${s.timing[`${s.input}-words`].limit.toFixed(1)} s</b> a word (it adapts to you).</p>
      <div class="levels">${cards}</div>
      <button class="back">Sessions</button>
    </div>`);
  on(".tab[data-script]", "click", (el) => {
    s.script = el.dataset.script as Script;
    sessions.touch(s);
    levelsScreen();
  });
  on(".tab[data-input]", "click", (el) => {
    s.input = el.dataset.input as Session["input"];
    sessions.touch(s);
    if (s.input === "keys") {
      vision.stop();
    }
    levelsScreen();
  });
  on(".level.open", "click", (el) => startFight(Number(el.dataset.index)));
  on(".back", "click", () => {
    vision.stop();
    sessionsScreen();
  });
}

// ---------------------------------------------------------------- the fight

function startFight(index: number): void {
  const s = session!;
  const levels = levelCache[s.script];
  const opponent = opponentOf(index);
  hide();
  arena.setOpponent(opponent.looks);
  vision.reset();
  fight = new Fight(
    arena,
    sound,
    s,
    s.script,
    levels,
    index,
    opponent,
    () => sessions.touch(s),
    (result) => endFight(index, result),
    () => leaveFight(),
  );
  fight.start();
}

function leaveFight(): void {
  fight?.dispose();
  fight = null;
  arena.player.resetPose();
  arena.opponent.resetPose();
  levelsScreen();
}

function endFight(index: number, result: FightResult): void {
  const s = session!;
  const levels = levelCache[s.script];
  fight?.dispose();
  fight = null;
  s.totals.fights++;
  let opened = false;
  if (result.won) {
    s.totals.wins++;
    opened = recordWin(s, s.script, index, levels[index].id, result.stars, levels.length);
  }
  sessions.touch(s);
  const hasNext = result.won && index + 1 < levels.length;
  show(`
    <div class="panel-screen result ${result.won ? "won" : "lost"}">
      <h2>${result.won ? "YOU WIN!" : "YOU LOSE"}</h2>
      ${result.won ? `<div class="big-stars">${"★".repeat(result.stars)}${"☆".repeat(3 - result.stars)}</div>` : ""}
      <p>${result.hits} hits · ${result.misses} misses · best combo ${result.bestCombo}</p>
      ${opened ? `<p class="unlocked">Level ${index + 2} is open: ${escapeHtml(levels[index + 1].title)}</p>` : ""}
      ${!result.won ? "<p>The kana you missed come back more often. Get up and go again!</p>" : ""}
      <div class="menu">
        ${hasNext ? `<button class="primary next">Next level <span class="countdown">(${AUTO_NEXT_SECONDS})</span></button>` : ""}
        <button class="${hasNext ? "" : "primary"} again">${result.won ? "Fight again" : "Rematch"}</button>
        <button class="levels-button">Levels</button>
      </div>
    </div>`);
  on(".next", "click", () => startFight(index + 1));
  on(".again", "click", () => startFight(index));
  if (hasNext) {
    // NOTE: On to the next level by itself, so that the player can keep their fists up.
    let left = AUTO_NEXT_SECONDS;
    autoNext = window.setInterval(() => {
      left--;
      const countdown = screen.querySelector(".countdown");
      if (countdown !== null) {
        countdown.textContent = `(${left})`;
      }
      if (left <= 0) {
        startFight(index + 1);
      }
    }, 1000);
  }
  on(".levels-button", "click", () => {
    arena.player.resetPose();
    arena.opponent.resetPose();
    levelsScreen();
  });
}

// ---------------------------------------------------------------- the camera panel

const BONES = [
  [5, 7], [7, 9], [6, 8], [8, 10], [5, 6], [5, 11], [6, 12], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [0, 5], [0, 6],
];

function drawPanel(): void {
  const active = vision.state !== "off";
  panel.classList.toggle("visible", active && (fight !== null || screen.classList.contains("visible")));
  panel.classList.toggle("menu", fight === null);
  if (!active) {
    return;
  }
  const g = panel.getContext("2d")!;
  const w = panel.width;
  const h = panel.height;
  g.save();
  g.clearRect(0, 0, w, h);
  // NOTE: Mirrored, so that the player sees themselves as in a mirror.
  g.translate(w, 0);
  g.scale(-1, 1);
  if (vision.video.readyState >= 2) {
    g.globalAlpha = 0.75;
    g.drawImage(vision.video, 0, 0, w, h);
    g.globalAlpha = 1;
  }
  const pose = vision.latest;
  if (pose?.keypoints && now() - pose.timestamp < 0.5) {
    const sx = w / pose.width;
    const sy = h / pose.height;
    const k = pose.keypoints;
    g.lineWidth = 3;
    g.strokeStyle = "#7df9ff";
    g.shadowColor = "#00e5ff";
    g.shadowBlur = 8;
    for (const [a, b] of BONES) {
      if (k[a * 3 + 2] < 0.3 || k[b * 3 + 2] < 0.3) continue;
      g.beginPath();
      g.moveTo(k[a * 3] * sx, k[a * 3 + 1] * sy);
      g.lineTo(k[b * 3] * sx, k[b * 3 + 1] * sy);
      g.stroke();
    }
    for (const [i, color] of [
      [9, "#ff3355"],
      [10, "#ff3355"],
    ] as const) {
      if (k[i * 3 + 2] < 0.3) continue;
      g.fillStyle = color;
      g.beginPath();
      g.arc(k[i * 3] * sx, k[i * 3 + 1] * sy, 9, 0, Math.PI * 2);
      g.fill();
    }
  }
  if (pose?.heads && pose.hands && now() - pose.timestamp < 0.5) {
    // NOTE: While pointing: the head and the hands which YOLOX sees.
    const sx = w / pose.width;
    const sy = h / pose.height;
    const draw = (flat: number[], color: string) => {
      g.strokeStyle = color;
      g.lineWidth = 3;
      for (let i = 0; i + 4 < flat.length; i += 5) {
        g.strokeRect(flat[i] * sx, flat[i + 1] * sy, (flat[i + 2] - flat[i]) * sx, (flat[i + 3] - flat[i + 1]) * sy);
      }
    };
    draw(pose.heads, "#7df9ff");
    draw(pose.hands, "#ffd23f");
  }
  g.restore();

  let label = vision.pointing ? (point !== null ? "POINTING" : "RAISE A HAND") : "READY";
  let color = "#ffffff";
  if (vision.state !== "running") {
    label = vision.state === "failed" ? "NO CAMERA" : "LOADING…";
    color = "#ffb74d";
  } else if (!vision.seesPlayer) {
    label = "STEP IN FRONT";
    color = "#ffb74d";
  } else if (lastMove && now() - lastMove.at < 0.9) {
    label = PUNCH_LABELS[lastMove.move.name as Punch] ?? lastMove.move.name.replace("_", " ").toUpperCase();
    color = "#ffd23f";
  }
  g.font = "900 28px 'Arial Black', Impact, sans-serif";
  g.textAlign = "center";
  g.lineWidth = 6;
  g.strokeStyle = "rgba(0,0,0,0.8)";
  g.strokeText(label, w / 2, h - 16);
  g.fillStyle = color;
  g.fillText(label, w / 2, h - 16);
}

// ---------------------------------------------------------------- pointing with a hand

// NOTE: In the dialogues the player points with a raised hand (YOLOX finds the
// hands); in the fight they box (the pose). The cursor sticks to the nearest
// button, and holding it there clicks.
const pointer = new HandPointer();
const sticky = new StickyTargets<HTMLElement>((el) => el.getBoundingClientRect());
const cursor = document.createElement("div");
cursor.className = "hand-cursor";
document.body.appendChild(cursor);
let pointedMessage: unknown = null;
let point: Point | null = null;
let hovered: HTMLElement | null = null;

function clickTargets(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("#screen.visible button:not(:disabled), #hud .pause.visible button")].filter(
    (el) => el.offsetWidth > 0 && el.offsetHeight > 0,
  );
}

function updatePointing(dt: number): void {
  const dialog = fight === null ? screen.classList.contains("visible") : fight.paused;
  vision.setPointing(vision.state !== "off" && dialog);
  const message = vision.latest;
  if (!vision.pointing) {
    point = null;
    pointer.reset();
  } else if (message !== null && message !== pointedMessage && message.heads !== null && message.hands !== null) {
    pointedMessage = message;
    point = pointer.update(message.timestamp, message.heads, message.hands);
  } else if (message === null || now() - message.timestamp > 0.5) {
    point = null;
  }
  const x = point === null ? null : point.x * window.innerWidth;
  const y = point === null ? null : point.y * window.innerHeight;
  const clicked = sticky.update(dt, x, y, clickTargets());
  const stuck = sticky.stuck;
  if (hovered !== stuck) {
    hovered?.classList.remove("hand-hover");
    stuck?.classList.add("hand-hover");
    // NOTE: A long list scrolls the button under the hand into view.
    stuck?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    hovered = stuck;
  }
  stuck?.style.setProperty("--dwell", String(sticky.progress));
  cursor.classList.toggle("visible", x !== null);
  cursor.classList.toggle("stuck", stuck !== null);
  if (x !== null && y !== null) {
    // NOTE: Stuck, the cursor sits on the button: it is clear what holding still will click.
    const r = stuck?.getBoundingClientRect();
    const at = r === undefined ? { x, y } : { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
    cursor.style.transform = `translate(${at.x}px, ${at.y}px)`;
    cursor.style.setProperty("--dwell", String(sticky.progress));
  }
  if (clicked !== null) {
    clicked.classList.remove("hand-hover");
    hovered = null;
    sound.unlock();
    clicked.click();
  }
}

// ---------------------------------------------------------------- the loop

let previous = performance.now();
let statusTimer = 0;
function frame(time: number): void {
  const dt = Math.min(0.05, (time - previous) / 1000);
  previous = time;
  if (!(window as any).freeze) {
    fight?.update();
    arena.update(dt);
  }
  updatePointing(dt);
  drawPanel();
  statusTimer += dt;
  if (statusTimer > 0.5) {
    statusTimer = 0;
    vision.onStatus(vision.state, vision.status);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.addEventListener("keydown", (e) => {
  if (e.code === "Escape" && fight === null && screen.classList.contains("visible")) {
    if (screen.querySelector(".levels")) {
      vision.stop();
      sessionsScreen();
    } else if (screen.querySelector(".session-list")) {
      titleScreen();
    }
  }
});

if (import.meta.env.DEV) {
  (window as any).vision = vision;
}

// NOTE: For the screenshots of the development: ?demo=fight starts a fight at once.
const demo = new URLSearchParams(location.search).get("demo");
if (demo === "pose") {
  // NOTE: Step the boxers by hand from the console: kb.arena.player.play("hook_left"); kb.step(0.05).
  arena.setCamera("fight");
  (window as any).kb = { arena, step: (dt: number) => arena.update(dt) };
} else if (demo === "fight") {
  (window as any).kb = { arena, get fight() { return fight; } };
  const s = sessions.last() ?? sessions.create("Demo");
  s.input = "keys";
  session = s;
  startFight(Number(new URLSearchParams(location.search).get("level") ?? 0));
} else {
  titleScreen();
}
