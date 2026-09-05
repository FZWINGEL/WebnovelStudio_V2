import { describe, it, expect } from "vitest";
import { lengthUnitForLanguage, measureTextLength } from "../../src/core/audit/length.units.js";

describe("length units", () => {
  it("uses words for whitespace-delimited languages", () => {
    expect(lengthUnitForLanguage("en")).toBe("words");
    expect(measureTextLength("one two three", "en").count).toBe(3);
  });

  it("uses graphemes for CJK target_language", () => {
    expect(lengthUnitForLanguage("zh-CN")).toBe("graphemes");
    expect(measureTextLength("测一测", "zh").count).toBe(3);
  });
});
