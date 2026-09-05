export interface RegisterStyle {
  name: string;
  tradition: string;
  guidelines: string[];
  namingConventions: string[];
  honorificRules: string[];
  proseRhythm: string[];
}

export const REGISTER_STYLES: Record<string, RegisterStyle> = {
  translated_cultivation: {
    name: "Translated Xianxia / Cultivation",
    tradition: "translated_cultivation",
    guidelines: [
      "Use authentic translated xianxia terminology (Qi, Dantian, Spiritual Roots, Meridians, Heavenly Tribulation).",
      "Retain authentic power scaling names (Qi Condensation, Foundation Establishment, Core Formation, Nascent Soul, Soul Formation).",
      "Pacing should emphasize patient cultivation breakthroughs, spirit stone economies, and sect politics.",
      "Dialogue should respect hierarchical honorifics and face dynamics."
    ],
    namingConventions: [
      "Authentic Chinese pinyin names for characters (e.g. Han Chen, Gu Yan, Lin Feng).",
      "Sects named after nature and spiritual concepts (e.g. Azure Cloud Sect, Mystic Sword Sect).",
      "Techniques named with evocative martial imagery (e.g. Nine Heavens Divine Thunder Blade, Violet Sun Alchemy Scripture)."
    ],
    honorificRules: [
      "Senior Brother / Sister (Shixiong / Shijie)",
      "Elder (Zhanglao)",
      "Sect Master (Zhangmen)",
      "Fellow Daoist (Daoyou)"
    ],
    proseRhythm: [
      "Deliver visceral, tangible cultivation details (circulation of Qi in meridians, the smell of furnace herbs, the cold hum of spiritual treasures).",
      "Write gripping, dynamic combat with distinct momentum and spatial clarity.",
      "Ground character actions in concrete hierarchy and sect politics.",
    ],
  },
  english_original: {
    name: "English Original Progression Fantasy",
    tradition: "english_original",
    guidelines: [
      "Use descriptive, clear English nomenclature for magic/power systems.",
      "Ground worldbuilding in consistent magical physics, mana systems, and tier-based power ranks.",
      "Dialogue uses natural, immersive English fantasy phrasing."
    ],
    namingConventions: [
      "Western fantasy or fantasy-hybrid names.",
      "Institutions named by function or geography (e.g. Luminary Academy, Iron Vanguard)."
    ],
    honorificRules: [
      "Master / Apprentice",
      "Archmage / Lord / Initiate"
    ],
    proseRhythm: [
      "Ground magic in consistent physics and visible cost.",
      "Keep combat spatially clear and character-driven.",
      "Prefer concrete institutions and ranks over unexplained mysticism.",
    ],
  },
  hybrid: {
    name: "Hybrid Cultivation / Progression",
    tradition: "hybrid",
    guidelines: [
      "Blends Eastern cultivation depth (meridians, enlightenment, heavenly laws) with Western-style progression clarity.",
      "Clear, accessible terminology with optional pinyin glosses."
    ],
    namingConventions: [
      "Flexible naming, clear technique classifications."
    ],
    honorificRules: [
      "Senior / Junior",
      "Sect Master / Guild Leader"
    ],
    proseRhythm: [
      "Blend cultivation texture with clear English progression stakes.",
      "Keep ranks, costs, and institutions readable without dumping unexplained jargon.",
    ],
  }
};

export function getRegisterStyle(tradition: string): RegisterStyle {
  return REGISTER_STYLES[tradition] || REGISTER_STYLES["translated_cultivation"]!;
}
