import { describe, expect, it } from "vitest";
import { ALL_READINGS, levelsOf } from "../src/kana/data";
import { makeWordQuestion } from "../src/kana/quiz";
import { WORDS, pickMisreadings, subtleMisreadings, wordReading } from "../src/kana/words";

describe("words", () => {
  it("are read in Hepburn, spelled as the kana are written", () => {
    expect(wordReading("ねこ")).toBe("neko");
    expect(wordReading("がっこう")).toBe("gakkou");
    expect(wordReading("まっちゃ")).toBe("matcha");
    expect(wordReading("しゃしん")).toBe("shashin");
    expect(wordReading("きょう")).toBe("kyou");
    expect(wordReading("コーヒー")).toBe("koohii");
    expect(wordReading("チョコレート")).toBe("chokoreeto");
    expect(wordReading("ショッピング")).toBe("shoppingu");
    expect(wordReading("えんぴつ")).toBe("enpitsu");
    expect(wordReading("ぎゅうにゅう")).toBe("gyuunyuu");
    expect(wordReading("きって")).toBe("kitte");
  });

  it("misread in subtle ways", () => {
    const kyou = subtleMisreadings("きょう").map((m) => m.reading);
    expect(kyou).toEqual(expect.arrayContaining(["kiyou", "kyo"]));
    expect(subtleMisreadings("きって").map((m) => m.reading)).toContain("kite");
    expect(subtleMisreadings("ねこ").map((m) => m.reading)).toContain("reko");
    expect(subtleMisreadings("シャツ").map((m) => m.reading)).toEqual(expect.arrayContaining(["shasu", "chatsu"]));
  });

  it("give every word of every level three different wrong readings, never the right one", () => {
    for (const script of ["hiragana", "katakana"] as const) {
      for (const level of levelsOf(script).filter((l) => l.kind === "words")) {
        expect(level.kana.length).toBeGreaterThanOrEqual(20);
        for (const word of level.kana) {
          for (let n = 0; n < 5; n++) {
            const q = makeWordQuestion(word);
            expect(new Set(q.options).size, word.glyph).toBe(4);
            expect(q.options[q.answer]).toBe(word.reading);
            // NOTE: Subtle: each wrong reading is about as long as the right one.
            for (const option of q.options) {
              expect(Math.abs(option.length - word.reading.length), `${word.glyph}: ${option}`).toBeLessThanOrEqual(3);
            }
          }
        }
      }
    }
  });

  it("use the kana of their script only", () => {
    for (const w of WORDS.hiragana.flat()) expect(w).toMatch(/^[ぁ-ゟ]+$/);
    for (const w of WORDS.katakana.flat()) expect(w).toMatch(/^[ァ-ヿ]+$/);
    expect(ALL_READINGS.has("sha")).toBe(true);
    expect(pickMisreadings("ねこ")).toHaveLength(3);
  });
});
