import type { ModelProvider, ModelMessage } from "../providers/types.js";

export type RevisionAction = 
  | "expand_scene" 
  | "tighten_pacing" 
  | "add_sensory_details" 
  | "polish_dialogue" 
  | "elevate_cultivation_tone";

export interface RevisePassageOptions {
  selectedText: string;
  action: RevisionAction;
  customInstruction?: string;
  surroundingContext?: string;
}

export class RevisionEngine {
  constructor(private provider: ModelProvider) {}

  async revisePassage(opts: RevisePassageOptions): Promise<string> {
    const actionPrompts: Record<RevisionAction, string> = {
      expand_scene: "Expand the selected passage with richer physical interaction, internal character thoughts, and detailed martial environment reactions.",
      tighten_pacing: "Tighten the prose, removing redundancies and excess filler while keeping the narrative punchy and fast.",
      add_sensory_details: "Add vivid sensory texture (smells of spiritual herbs, the crackle and heat of Qi, ambient mountain sounds, physical weight of weapons).",
      polish_dialogue: "Elevate the dialogue rhythm, matching hierarchy, sect prestige, and sharp tension between characters.",
      elevate_cultivation_tone: "Enforce authentic translated xianxia register, proper Daoist concepts, and evocative technique descriptions.",
    };

    const instruction = opts.customInstruction || actionPrompts[opts.action];

    const prompt = `You are a line editor for a web novel.
Rewrite the following passage according to the revision goal.

Revision Goal: ${instruction}
${opts.surroundingContext ? `Surrounding Context:\n${opts.surroundingContext}\n` : ""}

Passage to Revise:
"""
${opts.selectedText}
"""

Output ONLY the revised replacement prose without introductory commentary or markdown fences.`;

    const messages: ModelMessage[] = [
      {
        role: "system",
        content: "You are an elite prose polisher and revision assistant. Output only the revised replacement prose.",
      },
      {
        role: "user",
        content: prompt,
      },
    ];

    const result = await this.provider.generateText(messages, {
      temperature: 0.7,
    });

    return result.trim();
  }
}
