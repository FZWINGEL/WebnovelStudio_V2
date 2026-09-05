import { z } from "zod";
import type { ModelProvider, ModelMessage, CompletionOptions, StreamCallbacks } from "./types.js";
import { ProviderError } from "./types.js";

export class MockProvider implements ModelProvider {
  readonly name = "mock";
  streamDelayMs = 0;
  structuredMode: "ok" | "throw" | "parse_fail" = "ok";

  async generateText(messages: ModelMessage[], options?: CompletionOptions): Promise<string> {
    const fullText = messages.map((m) => m.content).join(" ").toLowerCase();

    if (fullText.includes("draft") || fullText.includes("chapter") || fullText.includes("prose") || fullText.includes("beat")) {
      return this.streamText(messages, {}, options);
    }

    if (fullText.includes("audit")) {
      return JSON.stringify(this.generateMockAudit());
    }

    return "Mock generated response from WebnovelStudio V2 Mock Provider.";
  }

  async generateStructured<T>(messages: ModelMessage[], schema: z.ZodType<T>, options?: CompletionOptions): Promise<T> {
    if (this.structuredMode === "throw") {
      throw new ProviderError({ kind: "network", message: "L2 provider unavailable", retryable: true });
    }
    if (this.structuredMode === "parse_fail") {
      return schema.parse({ garbage: true });
    }
    const fullPrompt = messages.map((m) => m.content).join(" ").toLowerCase();

    if (fullPrompt.includes("continuity settlement analyzer")) {
      const input = JSON.parse(messages.find((message) => message.role === "user")!.content) as { approved_prose: string };
      const prose = input.approved_prose.trim();
      return schema.parse({
        summary: {
          actual_summary: prose.slice(0, 700),
          actual_hook: prose.split(/\n\s*\n/).at(-1) || null,
          quoted_evidence: prose.slice(0, 160),
        },
        proposals: [],
      });
    }

    // 1. Character Generation
    if (fullPrompt.includes("character designer") || fullPrompt.includes("requested roles") || fullPrompt.includes("generate characters")) {
      const mockCharacters = {
        characters: [
          {
            name: "Han Chen",
            aliases: ["Apprentice Han", "Azure Cauldron Master"],
            pinyin: "Hán Chén",
            category: "character",
            role: "Protagonist",
            power_level: "Qi Condensation Layer 4",
            power_rank: 4,
            personality_traits: ["Cautious", "Relentless", "Observant", "Pragmatic"],
            voice_description: "Calm, measured, speaks with formal disciple register.",
            secrets: ["Possesses the Divine Purification Cauldron in his dantian"],
            goals: ["Reach Foundation Establishment", "Unravel his master's betrayal"],
            status: "alive",
            attributes: { spirit_root: "Five Element Pseudo-Root", affinity: "Wood and Fire" },
            introduced_in_chapter: 1
          },
          {
            name: "Elder Gu Yan",
            aliases: ["Medicine Pavillion Elder"],
            pinyin: "Gǔ Yán",
            category: "character",
            role: "Antagonist",
            power_level: "Foundation Establishment Late Stage",
            power_rank: 12,
            personality_traits: ["Arrogant", "Greedy", "Suspicious"],
            voice_description: "Harsh, commanding, laced with casual contempt for outer disciples.",
            secrets: ["Secretly embezzling sect spirit herbs for black market alchemy"],
            goals: ["Obtain a Tier-3 Core Formation Pill"],
            status: "alive",
            attributes: { sect_rank: "Outer Elder" },
            introduced_in_chapter: 1
          }
        ]
      };
      return schema.parse(mockCharacters);
    }

    // 2. World / Entities Generation
    if (fullPrompt.includes("worldbuilding architect") || fullPrompt.includes("world entities")) {
      const mockWorld = {
        entities: [
          {
            name: "Qi Condensation",
            category: "realm",
            power_rank: 1,
            power_level: "Tier 1",
            personality_traits: ["Nine distinct layers of meridian purification"],
            attributes: { description: "The foundation of mortal cultivation." }
          },
          {
            name: "Foundation Establishment",
            category: "realm",
            power_rank: 2,
            power_level: "Tier 2",
            personality_traits: ["Condensing spiritual gas into liquid essence in the Dantian"],
            attributes: { description: "True entry into the immortal path." }
          },
          {
            name: "Azure Cloud Sect",
            category: "faction",
            power_rank: 5,
            power_level: "Rank 3 Sect",
            personality_traits: ["Righteous faction with deep internal corruption"],
            attributes: { specialty: "Pill refining and sword cultivation" }
          },
          {
            name: "Medicine Pavilion",
            category: "location",
            power_rank: 1,
            personality_traits: ["Filled with hundreds of pill-refining furnaces and dross slag pits"],
            attributes: { location_type: "Sect Facility" }
          }
        ]
      };
      return schema.parse(mockWorld);
    }

    // 3. Termbase Generation / Extraction
    if (fullPrompt.includes("localization editor") || fullPrompt.includes("extract key terminology") || fullPrompt.includes("termbase")) {
      const mockTerms = {
        terms: [
          {
            concept_id: "dantian",
            category: "general",
            source_term: "丹田",
            english_translation: "Dantian",
            pinyin: "Dāntián",
            forbidden_substitutions: ["Energy Center", "Belly Chakra"],
            required_context_note: "Keep capitalized as Dantian, referring to the lower elixir field.",
            is_locked: true
          },
          {
            concept_id: "qi-condensation",
            category: "cultivation_realm",
            source_term: "练气",
            english_translation: "Qi Condensation",
            pinyin: "Liànqì",
            forbidden_substitutions: ["Mana Gathering", "Energy Training"],
            required_context_note: "Divided into Layers 1 through 9.",
            is_locked: true
          },
          {
            concept_id: "foundation-establishment",
            category: "cultivation_realm",
            source_term: "筑基",
            english_translation: "Foundation Establishment",
            pinyin: "Zhùjī",
            forbidden_substitutions: ["Base Building", "Core Primer"],
            required_context_note: "Major breakthrough realm requiring a Foundation Pill.",
            is_locked: true
          }
        ]
      };
      return schema.parse(mockTerms);
    }

    // 4. Story Arcs Planning
    if (fullPrompt.includes("chief narrative planner") || fullPrompt.includes("story volumes") || fullPrompt.includes("major story arcs")) {
      const mockArcs = {
        arcs: [
          {
            arc_number: 1,
            title: "Volume 1: Rise in the Slag Trenches",
            summary: "Han Chen uncovers the Azure Cauldron in the medicine slag pits, secretly purifies discarded dross into top-grade essence pills, and exposes the corrupt Steward Zhao during the outer sect assessment.",
            goals: ["Reach Qi Condensation Layer 7", "Purify the first nine cauldron seals", "Enter the Inner Sect"],
            start_chapter: 1,
            end_chapter: 25
          },
          {
            arc_number: 2,
            title: "Volume 2: The Ancient Secret Realm",
            summary: "Competing in the Grand Sect Trial against geniuses of the Mystic Sword Sect while uncovering the ancient ruins where the Azure Cauldron was forged.",
            goals: ["Break through to Foundation Establishment", "Defeat Elder Gu Yan's disciple", "Claim the Heavenly Flame"],
            start_chapter: 26,
            end_chapter: 50
          }
        ]
      };
      return schema.parse(mockArcs);
    }

    // 4b. Plot thread candidates
    if (fullPrompt.includes("plot thread planner") || fullPrompt.includes("plot-thread candidates")) {
      const mockThreads = {
        threads: [
          {
            title: "The mystery of the Azure Cauldron",
            description: "An ancient bronze cauldron fragment bound into Han Chen's dantian, sealed by nine forgotten restrictions.",
            category: "mystery",
            status: "open",
            introduced_chapter: 1,
            target_resolution_chapter: 25,
            notes: "Do not reveal the Grand Alchemist's identity in volume 1.",
          },
          {
            title: "Steward Zhao's quota trap",
            description: "Outer-court charcoal quotas are being inflated to force expulsions before the assessment.",
            category: "sub_plot",
            status: "open",
            introduced_chapter: 1,
            target_resolution_chapter: 8,
            notes: "Continuity-critical once Zhao is confronted.",
          },
        ],
      };
      return schema.parse(mockThreads);
    }

    // 5. Chapter Outline / Beat Generation
    if (fullPrompt.includes("outliner and beat architect") || fullPrompt.includes("structured beat sheets") || fullPrompt.includes("chapter outline")) {
      const mockOutlines = {
        chapters: [
          {
            chapter_number: 1,
            title: "The Broken Cauldron and the Discarded Pill",
            summary: "Outer disciple Han Chen is assigned to sift through discarded slag at the Medicine Pavilion and stumbles upon an ancient bronze shard that reacts to his spiritual sense.",
            pov_character_name: "Han Chen",
            target_word_count: 2200,
            tension_level: 6,
            cliffhanger_hook: "As the blood from his cut finger touches the bronze shard, the rusted artifact dissolves into a stream of golden light and surges directly into his dantian.",
            beats: [
              {
                id: "beat-1-1",
                order: 1,
                instruction: "Establish Han Chen's grueling routine cleaning slag pits under the scorching mountain sun, detailing the hierarchical cruelty of the Azure Cloud Sect.",
                expected_characters: ["Han Chen"],
                target_words: 500
              },
              {
                id: "beat-1-2",
                order: 2,
                instruction: "Elder Gu Yan's enforcer steward arrives to demand the monthly quota of spirit charcoal, threatening expulsion if short.",
                expected_characters: ["Han Chen", "Steward Zhao"],
                target_words: 600
              },
              {
                id: "beat-1-3",
                order: 3,
                instruction: "While sorting the evening furnace dross, Han Chen uncovers a soot-covered cauldron fragment vibrating with faint spiritual fluctuations.",
                expected_characters: ["Han Chen"],
                target_words: 600
              },
              {
                id: "beat-1-4",
                order: 4,
                instruction: "In his secluded wooden hut, Han Chen examines the shard. Accidental blood binding triggers the ancient cauldron's awakening inside his dantian.",
                expected_characters: ["Han Chen"],
                target_words: 500
              }
            ],
            key_events: [
              "Han Chen endures harassment from Steward Zhao over pill quotas.",
              "Discovery of the Azure Cauldron fragment in the dross pit.",
              "Blood-binding of the artifact into the lower dantian."
            ],
            active_canon_names: ["Han Chen", "Elder Gu Yan"],
            active_plot_threads: ["The mystery of the Azure Cauldron"]
          }
        ]
      };
      return schema.parse(mockOutlines);
    }

    // 6. Consistency Auditor (L2)
    if (fullPrompt.includes("continuity editor") || fullPrompt.includes("consistency auditor") || fullPrompt.includes("draft prose to audit")) {
      const mockAudit = {
        passed: true,
        l2_score: 96,
        issues: [],
        summary: "Excellent character voice and adherence to power scaling. No realm contradictions detected."
      };
      return schema.parse(mockAudit);
    }

    // 7. Canon Sync Proposals
    if (fullPrompt.includes("canon synchronizer") || fullPrompt.includes("canon updates") || fullPrompt.includes("continuity archivist")) {
      const mockSync = {
        proposals: [
          {
            category: "item",
            name: "Azure Cauldron Shard",
            action: "create",
            details: "An ancient bronze cauldron fragment bound to Han Chen's dantian, capable of purifying medicinal impurities."
          },
          {
            category: "character",
            name: "Steward Zhao",
            action: "create",
            details: "Outer court manager under Elder Gu Yan, Qi Condensation Layer 6."
          }
        ]
      };
      return schema.parse(mockSync);
    }

    // 8. Premise / Story Bible Generation (Fallback for concept/premise)
    const mockBibleOptions = {
      options: [
        {
          title: "Path of the Azure Cauldron",
          premise: "A disgraced pill-refining apprentice in the Azure Cloud Sect discovers an ancient bronze cauldron that purifies spiritual impurities and extracts ancient memories from failed alchemy remnants.",
          core_conflict: "Struggling against corrupt inner-sect factions while concealing the cauldron's origin from the demonic Blood Nether Sect.",
          themes: ["Perseverance", "Craftsmanship as Dao", "Uncovering Ancient History"],
          tone_guidelines: "Methodical progression, translated xianxia register, deep alchemy mechanics, rising tension.",
          target_audience: "Progression fantasy and translated cultivation readers.",
          serialization_hooks: ["The nine seals on the Azure Cauldron", "The disappearance of the Grand Alchemist 1,000 years ago"],
          forbidden_tropes: ["Sudden instant power-ups without practice", "Modern slang or colloquialisms"],
          selling_points: ["Unique alchemical cultivation system", "Satisfying face-slap payoffs backed by meticulous planning"]
        },
        {
          title: "Records of the Nine Heavens Blade",
          premise: "Born with crippled meridians, an outcast swordsman unearths a dormant sword spirit that turns sword wounds into pure sword qi.",
          core_conflict: "Defending his mortal clan against ruthless immortal cultivators while ascending the Nine Heavens.",
          themes: ["Unyielding Will", "Honor vs Cultivator Hypocrisy", "The Way of the Sword"],
          tone_guidelines: "Fast-paced, action-dense, dramatic sword duels, poetic technique names.",
          target_audience: "Action-oriented xianxia fans.",
          serialization_hooks: ["The identity of the Nine Heavens Sword Immortal", "The coming demonic invasion"],
          forbidden_tropes: ["Harem distractions", "Cowardly protagonist"],
          selling_points: ["Intense martial combat", "Crisp power scaling"]
        }
      ]
    };
    return schema.parse(mockBibleOptions);
  }

  async streamText(messages: ModelMessage[], callbacks: StreamCallbacks, options?: CompletionOptions): Promise<string> {
    if (options?.signal?.aborted) {
      const err = new ProviderError({ kind: "aborted", message: "Generation aborted", retryable: true });
      callbacks.onError?.(err);
      throw err;
    }

    const fullText = this.generateMockChapterProse();
    const chunks = fullText.split(" ");
    let accumulated = "";

    for (let i = 0; i < chunks.length; i++) {
      if (options?.signal?.aborted) {
        const err = new ProviderError({
          kind: "aborted",
          message: "Generation aborted",
          retryable: true,
          stdout: accumulated,
        });
        callbacks.onError?.(err);
        throw err;
      }
      const word = chunks[i] + (i < chunks.length - 1 ? " " : "");
      accumulated += word;
      if (this.streamDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.streamDelayMs));
      }
      callbacks.onToken?.(word);
    }

    if (options?.signal?.aborted) {
      const err = new ProviderError({ kind: "aborted", message: "Generation aborted", retryable: true, stdout: accumulated });
      callbacks.onError?.(err);
      throw err;
    }

    callbacks.onComplete?.(fullText);
    return fullText;
  }

  private generateMockChapterProse(): string {
    return `The sun hung like an iron brand above the jagged peaks of the Azure Cloud Sect.

Down in the slag trenches of the Medicine Pavilion, heat radiated from the blackened basalt walls in suffocating waves. Han Chen wiped the stinging sweat from his brow with a frayed sleeve, his breath coming in shallow, disciplined rhythms as he guided his meager strands of spiritual energy through his meridians.

At Qi Condensation Layer 4, the circulating Qi within his Dantian was scarcely thicker than silk thread. Yet for four grueling years, he had survived in the outer sect on nothing more than stubborn tenacity and discarded medicinal dross.

"Disicple Han!" A grating voice echoed over the clatter of iron shovels.

Steward Zhao stood atop the stone ridge, his silk robe billowing despite the sweltering furnace wind. His thumbs were hooked into a jade-inlaid belt, his eyes narrowing as he scanned the soot-stained workers.

"Elder Gu Yan's furnace requires another sixty baskets of purified spirit charcoal before midnight," Zhao barked, his voice dripping with condescension. "Fail to meet the quota, and your spirit stone allowance for the month is forfeited. The sect has no room for idle rice-buckets."

Han Chen lowered his gaze, bowing with the punctilious deference expected of an outer apprentice. "This disciple understands. The quota will be delivered."

Only when the steward turned away with a sneer did Han Chen exhale slowly, suppressing the cold sharpness in his eyes. In the cultivation world, indignation without strength was merely a faster path to the grave.

Returning to the smoking dross pit, his iron spade struck something unyielding. A dull, metallic chime rang out beneath the ash.

Han Chen frowned. Normal slag crumbled into brittle gray powder. Digging his fingers through the cooling soot, his hand closed around a palm-sized triangle of oxidized bronze. It was cold—unnaturally so—defying the furnace heat surrounding it. Intricate, weathered talismans were carved into the alloy, depicting nine coiled dragons encircling an ancient cauldron.

A sharp edge of the bronze sliced through his calloused thumb.

Before Han Chen could withdraw his hand, a drop of crimson blood seeped into the engraved dragon's eye. The rusted shard hummed, blazing with an intense azure brilliance.

In the next breath, the metal dissolved into a streak of liquid emerald light, shooting up his arm and plunging directly into his lower Dantian!

Han Chen gasped, collapsing against the basalt wall as a wave of pristine warmth engulfed his meridians. Inside his spiritual sea, the ancient bronze cauldron floated serenely, beginning its first slow, primordial rotation.`;
  }

  private generateMockAudit() {
    return {
      passed: true,
      l1_score: 98,
      l2_score: 95,
      issues: [],
      word_count: 395,
      target_word_count: 400,
      summary: "High adherence to terminology, zero forbidden clichés detected, excellent pacing and chapter hook."
    };
  }

  async listModels(): Promise<import("./types.js").DiscoveredModel[]> {
    return [
      {
        id: "mock-gpt4",
        name: "Mock GPT-4 Model",
        provider: "mock",
        contextWindow: 128000,
        supportsThinking: false,
        isReasoningModel: false,
        recommendedFor: ["planning", "drafting", "audit", "fast"],
      },
    ];
  }
}
