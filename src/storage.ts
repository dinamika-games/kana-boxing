// The sessions of the players, kept in the localStorage of the browser, so
// that they continue where they stopped. A session opens the levels one after
// another: a level opens when the player wins the one before it.

import type { Script } from "./kana/data";
import type { KanaStat } from "./kana/quiz";
import { initialTiming, type InputMode, type Timing, type TimingKey } from "./kana/timing";

export interface TrackProgress {
  /** How many levels are open (at least the first). */
  opened: number;
  /** The best stars (1 to 3) per won level, by level id. */
  stars: Record<string, number>;
}

export interface Session {
  id: string;
  name: string;
  created: number;
  updated: number;
  script: Script;
  input: InputMode;
  tracks: Record<Script, TrackProgress>;
  stats: Record<string, KanaStat>;
  timing: Record<TimingKey, Timing>;
  totals: { fights: number; wins: number; punches: number; hits: number };
}

interface Store {
  version: 1;
  lastId: string | null;
  sessions: Session[];
}

const KEY = "box-hiragana-katakana";

/** The storage, injectable for the tests. */
export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export class Sessions {
  private store: Store;

  constructor(private readonly backend: KeyValue = window.localStorage) {
    this.store = Sessions.load(backend);
  }

  private static load(backend: KeyValue): Store {
    try {
      const text = backend.getItem(KEY);
      if (text !== null) {
        const parsed = JSON.parse(text) as Store;
        if (parsed.version === 1 && Array.isArray(parsed.sessions)) {
          parsed.sessions = parsed.sessions.map(repair);
          return parsed;
        }
      }
    } catch (error) {
      console.warn("Could not read the saved sessions; starting afresh.", error);
    }
    return { version: 1, lastId: null, sessions: [] };
  }

  /** The sessions, the most recently played first. */
  list(): Session[] {
    return [...this.store.sessions].sort((a, b) => b.updated - a.updated);
  }

  last(): Session | null {
    return this.store.sessions.find((s) => s.id === this.store.lastId) ?? this.list()[0] ?? null;
  }

  get(id: string): Session | null {
    return this.store.sessions.find((s) => s.id === id) ?? null;
  }

  create(name: string): Session {
    const now = Date.now();
    const session: Session = repair({
      id: `${now.toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      name: name.trim() || "Boxer",
      created: now,
      updated: now,
    } as Session);
    this.store.sessions.push(session);
    this.store.lastId = session.id;
    this.save();
    return session;
  }

  delete(id: string): void {
    this.store.sessions = this.store.sessions.filter((s) => s.id !== id);
    if (this.store.lastId === id) {
      this.store.lastId = null;
    }
    this.save();
  }

  /** Save the session (after it changed) and remember it as the last one. */
  touch(session: Session): void {
    session.updated = Date.now();
    this.store.lastId = session.id;
    this.save();
  }

  private save(): void {
    try {
      this.backend.setItem(KEY, JSON.stringify(this.store));
    } catch (error) {
      console.warn("Could not save the sessions.", error);
    }
  }
}

/** Fill in what an older or damaged session lacks. */
function repair(session: Session): Session {
  const track = (t: TrackProgress | undefined): TrackProgress => ({
    opened: Math.max(1, t?.opened ?? 1),
    stars: { ...(t?.stars ?? {}) },
  });
  return {
    ...session,
    script: session.script === "katakana" ? "katakana" : "hiragana",
    input: session.input === "keys" ? "keys" : "camera",
    tracks: { hiragana: track(session.tracks?.hiragana), katakana: track(session.tracks?.katakana) },
    stats: session.stats ?? {},
    timing: {
      camera: session.timing?.camera ?? initialTiming("camera"),
      keys: session.timing?.keys ?? initialTiming("keys"),
      "camera-words": session.timing?.["camera-words"] ?? initialTiming("camera-words"),
      "keys-words": session.timing?.["keys-words"] ?? initialTiming("keys-words"),
    },
    totals: session.totals ?? { fights: 0, wins: 0, punches: 0, hits: 0 },
  };
}

/** Record a won level: its stars, and open the next one. */
export function recordWin(session: Session, script: Script, levelIndex: number, levelId: string, stars: number, levelCount: number): boolean {
  const track = session.tracks[script];
  track.stars[levelId] = Math.max(track.stars[levelId] ?? 0, stars);
  const before = track.opened;
  track.opened = Math.min(levelCount, Math.max(track.opened, levelIndex + 2));
  return track.opened > before;
}
