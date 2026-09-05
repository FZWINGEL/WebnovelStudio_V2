const CJK_LANGUAGE = /^(zh|ja|ko|yue)([-_]|$)/i;

export type LengthUnit = "words" | "graphemes";

export function lengthUnitForLanguage(language: string | null | undefined): LengthUnit {
  const normalized = String(language || "en").trim();
  return CJK_LANGUAGE.test(normalized) ? "graphemes" : "words";
}

export function measureTextLength(text: string, language: string | null | undefined): {
  unit: LengthUnit;
  count: number;
} {
  const unit = lengthUnitForLanguage(language);
  const trimmed = text.trim();
  if (!trimmed) return { unit, count: 0 };
  if (unit === "words") {
    return { unit, count: trimmed.split(/\s+/).filter(Boolean).length };
  }
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const segmenter = new Intl.Segmenter(language || "zh", { granularity: "grapheme" });
    let count = 0;
    for (const _ of segmenter.segment(trimmed)) count += 1;
    return { unit, count };
  }
  return { unit, count: [...trimmed].length };
}

export function lengthNoun(unit: LengthUnit): string {
  return unit === "graphemes" ? "characters" : "words";
}
