import type { Repositories } from "../../db/repositories/index.js";
import type { ModelProvider, ModelMessage, StreamCallbacks } from "../providers/types.js";
import { ContextCompiler, type CompiledContext } from "../context/context.compiler.js";
import type { ChapterDraft } from "../models/index.js";

export interface DraftChapterOptions {
  chapterId: string;
  modelName?: string;
  temperature?: number;
  maxTokens?: number;
  callbacks?: StreamCallbacks;
}

export class ChapterDrafter {
  private compiler: ContextCompiler;

  constructor(
    private repos: Repositories,
    private provider: ModelProvider
  ) {
    this.compiler = new ContextCompiler(repos);
  }

  getCompiledContext(chapterId: string): CompiledContext {
    return this.compiler.compileChapterContext(chapterId);
  }

  async draftChapter(opts: DraftChapterOptions): Promise<ChapterDraft> {
    const chapter = this.repos.chapters.getChapter(opts.chapterId);
    if (!chapter) throw new Error(`Chapter ${opts.chapterId} not found`);

    const compiled = this.compiler.compileChapterContext(opts.chapterId);
    const messages: ModelMessage[] = [
      { role: "system", content: compiled.systemPrompt },
      { role: "user", content: compiled.fullCompiledUserPrompt },
    ];

    const startTime = Date.now();
    let prose = "";

    if (opts.callbacks) {
      prose = await this.provider.streamText(messages, opts.callbacks, {
        model: opts.modelName,
        temperature: opts.temperature ?? 0.7,
        max_tokens: opts.maxTokens ?? 4096,
      });
    } else {
      prose = await this.provider.generateText(messages, {
        model: opts.modelName,
        temperature: opts.temperature ?? 0.7,
        max_tokens: opts.maxTokens ?? 4096,
      });
    }

    const generationTimeMs = Date.now() - startTime;
    const wordCount = this.countWords(prose);

    // Save draft in repository
    const draft = this.repos.chapters.createDraft({
      chapter_id: opts.chapterId,
      prose,
      word_count: wordCount,
      model_name: opts.modelName || this.provider.name,
      temperature: opts.temperature ?? 0.7,
      generation_time_ms: generationTimeMs,
      is_approved: false,
    });

    // Update chapter status
    this.repos.chapters.updateChapter(opts.chapterId, { status: "drafting" });

    return draft;
  }

  async draftBeatByBeat(chapterId: string, opts?: { modelName?: string; temperature?: number }): Promise<ChapterDraft> {
    const chapter = this.repos.chapters.getChapter(chapterId);
    if (!chapter) throw new Error(`Chapter ${chapterId} not found`);
    if (!chapter.beats || chapter.beats.length === 0) {
      throw new Error(`Chapter ${chapterId} has no beats defined for beat-by-beat generation`);
    }

    const compiled = this.compiler.compileChapterContext(chapterId);
    const startTime = Date.now();
    let accumulatedProse = "";

    for (let i = 0; i < chapter.beats.length; i++) {
      const beat = chapter.beats[i]!;
      const beatUserPrompt = [
        accumulatedProse ? `Preceding Prose so far in this chapter:\n${accumulatedProse}\n` : "",
        `Now write Beat ${beat.order} (${beat.target_words} words):`,
        `Instruction: ${beat.instruction}`,
        beat.expected_characters?.length ? `Characters present: ${beat.expected_characters.join(", ")}` : "",
        "Continue the story seamlessly from the preceding text without repeating the previous lines."
      ].filter(Boolean).join("\n");

      const messages: ModelMessage[] = [
        { role: "system", content: compiled.systemPrompt },
        { role: "user", content: beatUserPrompt },
      ];

      const beatProse = await this.provider.generateText(messages, {
        model: opts?.modelName,
        temperature: opts?.temperature ?? 0.7,
      });

      accumulatedProse += (accumulatedProse ? "\n\n" : "") + beatProse.trim();
    }

    const generationTimeMs = Date.now() - startTime;
    const wordCount = this.countWords(accumulatedProse);

    const draft = this.repos.chapters.createDraft({
      chapter_id: chapterId,
      prose: accumulatedProse,
      word_count: wordCount,
      model_name: opts?.modelName || this.provider.name,
      temperature: opts?.temperature ?? 0.7,
      generation_time_ms: generationTimeMs,
      is_approved: false,
    });

    this.repos.chapters.updateChapter(chapterId, { status: "drafting" });
    return draft;
  }

  private countWords(text: string): number {
    return text.trim().split(/\s+/).filter(Boolean).length;
  }
}
