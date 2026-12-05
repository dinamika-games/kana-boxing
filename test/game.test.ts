import { describe, expect, it } from "vitest";
import { ALL_READINGS, levelsOf, lookalikeReadings, soundalikeReadings, toKatakana } from "../src/kana/data";
import { Quiz, makeQuestion, poolOf, recordAnswer } from "../src/kana/quiz";
import { adaptTiming, initialTiming } from "../src/kana/timing";
import { Sessions, recordWin, type KeyValue } from "../src/storage";

function memory(): KeyValue & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

describe("kana", () => {
  it("shifts hiragana to katakana", () => {
    expect(toKatakana("きゃ")).toBe("キャ");
    expect(toKatakana("ん")).toBe("ン");
  });

  it("has the same levels for both scripts", () => {
    const h = levelsOf("hiragana");
    const k = levelsOf("katakana");
    expect(h.length).toBe(19);
    expect(k.length).toBe(19);
    expect(k[0].kana.map((x) => x.glyph)).toEqual(["ア", "イ", "ウ", "エ", "オ"]);
  });

  it("finds look-alikes", () => {
    expect(lookalikeReadings("シ")).toContain("tsu");
    expect(lookalikeReadings("ね")).toEqual(expect.arrayContaining(["re", "wa"]));
  });

  it("asks only with real readings of kana: the right one, a similar one and two of the level", () => {
    for (const script of ["hiragana", "katakana"] as const) {
      const levels = levelsOf(script);
      levels.forEach((level, i) => {
        if (level.kind === "words") return;
        const others = poolOf(levels, i).map((p) => p.kana.reading);
        for (const kana of level.kana) {
          for (let n = 0; n < 5; n++) {
            const q = makeQuestion(kana, others);
            expect(q.options).toHaveLength(4);
            expect(new Set(q.options).size).toBe(4);
            expect(q.options[q.answer]).toBe(kana.reading);
            expect(q.similar).not.toBe(q.answer);
            for (const option of q.options) {
              expect(ALL_READINGS.has(option), `${option} for ${kana.glyph}`).toBe(true);
            }
          }
        }
      });
    }
  });

  it("never spells in the Kunrei way", () => {
    for (const bad of ["si", "ti", "tu", "hu", "zi", "sya", "tya", "zya", "jya", "dzu", "la", "wu", "yi", "ye"]) {
      expect(ALL_READINGS.has(bad)).toBe(false);
    }
    expect(soundalikeReadings("shi")).toEqual(expect.arrayContaining(["chi", "sha"]));
    expect(soundalikeReadings("shi")).not.toContain("si");
  });

  it("reviews the earlier levels and asks the troublesome kana more often", () => {
    const levels = levelsOf("hiragana");
    const pool = poolOf(levels, 1);
    expect(pool.map((p) => p.kana.glyph)).toContain("あ");
    const stats = {};
    for (let i = 0; i < 3; i++) recordAnswer(stats, "か", false);
    const quiz = new Quiz(pool, stats);
    const counts: Record<string, number> = {};
    for (let i = 0; i < 2000; i++) {
      const g = quiz.next().kana.glyph;
      counts[g] = (counts[g] ?? 0) + 1;
    }
    expect(counts["か"]).toBeGreaterThan(counts["き"]);
    expect(counts["き"]).toBeGreaterThan(counts["あ"]);
  });
});

describe("timing", () => {
  it("shrinks for a quick player and grows on timeouts, within bounds", () => {
    let t = initialTiming("keys");
    for (let i = 0; i < 50; i++) t = adaptTiming(t, "keys", true, 0.8);
    expect(t.limit).toBeLessThan(2.5);
    expect(t.limit).toBeGreaterThanOrEqual(1.2);
    const fast = t.limit;
    t = adaptTiming(t, "keys", false, null);
    expect(t.limit).toBeGreaterThan(fast);
    let c = initialTiming("camera");
    for (let i = 0; i < 50; i++) c = adaptTiming(c, "camera", true, 0.5);
    expect(c.limit).toBeGreaterThanOrEqual(2.2);
  });
});

describe("sessions", () => {
  it("keep the progress and open the levels one by one", () => {
    const backend = memory();
    const sessions = new Sessions(backend);
    const s = sessions.create("Kenji");
    expect(s.tracks.hiragana.opened).toBe(1);
    expect(recordWin(s, "hiragana", 0, "hiragana-a", 2, 16)).toBe(true);
    expect(recordWin(s, "hiragana", 0, "hiragana-a", 1, 16)).toBe(false);
    sessions.touch(s);
    const again = new Sessions(backend).last()!;
    expect(again.name).toBe("Kenji");
    expect(again.tracks.hiragana).toEqual({ opened: 2, stars: { "hiragana-a": 2 } });
    expect(again.tracks.katakana.opened).toBe(1);
  });

  it("survive damaged storage", () => {
    const backend = memory();
    backend.setItem("box-hiragana-katakana", "{not json");
    expect(new Sessions(backend).list()).toEqual([]);
  });
});
