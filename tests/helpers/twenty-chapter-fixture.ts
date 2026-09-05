import type { Repositories } from "../../src/db/repositories/index.js";
import { MockProvider } from "../../src/core/providers/mock.provider.js";
import { StoryBibleManager } from "../../src/core/story/bible.manager.js";
import { CanonManager } from "../../src/core/canon/canon.manager.js";
import { TermbaseManager } from "../../src/core/terms/termbase.manager.js";
import { AuthoritativeCommitService } from "../../src/core/commit/authoritative-commit.service.js";
import { ChapterDrafter } from "../../src/core/draft/chapter.drafter.js";
import { DeterministicAuditor } from "../../src/core/audit/deterministic.auditor.js";
import { ApprovalService } from "../../src/core/audit/approval.service.js";
import { SettlementService } from "../../src/core/sync/settlement.service.js";

export async function runTwentyChapterExperiment(repos: Repositories, provider = new MockProvider()) {
  const project = repos.projects.createProject({
    title: "Twenty Chapter Continuity",
    slug: `twenty-chapter-${Date.now()}`,
  });
  const bible = new StoryBibleManager(repos, provider);
  const premises = await bible.generatePremiseOptions(project.id, { count: 2 });
  bible.commitPremiseOption(project.id, premises[0]!.id);
  const leftoverPremiseCount = repos.options.listAllOptions(project.id, "premise").length;

  const canon = new CanonManager(repos, provider);
  const chars = await canon.generateCharacterOptions(project.id);
  const first = canon.commitCharacterOption(project.id, chars[0]!.id);
  const second = canon.commitCharacterOption(project.id, chars[1]!.id);
  const commit = new AuthoritativeCommitService(repos);
  commit.editCanon(first.id, { power_level: "Qi Condensation Layer 5" });

  const terms = new TermbaseManager(repos, provider);
  const termOptions = await terms.generateTermOptions(project.id, "Qi gathers in the Dantian.");
  terms.commitTermOption(project.id, termOptions[0]!.id);

  const thread = repos.plot.createThread({
    project_id: project.id,
    title: "Cauldron mystery",
    description: "Origin of the bronze shard",
  });

  const drafter = new ChapterDrafter(repos, provider);
  const l1 = new DeterministicAuditor(repos);
  const approval = new ApprovalService(repos);
  const settlement = new SettlementService(repos, provider);

  for (let n = 1; n <= 20; n++) {
    const chapter = repos.chapters.createWorkspace({ project_id: project.id, chapter_number: n });
    repos.chapters.saveWorkingPlan(chapter.id, {
      title: `Chapter ${n}: The Slag Path`,
      summary: `Han Chen advances the cauldron mystery in chapter ${n}.`,
      beats: [
        { id: `beat-${n}-1`, order: 1, instruction: "Open on the furnace heat.", expected_characters: ["Han Chen"], target_words: 400 },
        { id: `beat-${n}-2`, order: 2, instruction: "Escalate Steward Zhao's demand.", expected_characters: ["Han Chen"], target_words: 400 },
      ],
      key_events: [`Chapter ${n} event`],
      active_canon_ids: [first.id, second.id],
      active_plot_thread_ids: [thread.id],
      cliffhanger_hook: `Hook ${n}`,
      target_word_count: 2000,
    });
    commit.commitChapterPlan(chapter.id);
    const draft = await drafter.draftChapter({ chapterId: chapter.id });
    l1.persistForDraft(draft.id);
    approval.approveDraft(draft.id);
    settlement.commitManualSummary(chapter.id, {
      actual_summary: `Actual events of chapter ${n}.`,
      actual_hook: `Actual hook ${n}`,
    });
  }

  return {
    project,
    leftoverPremiseCount,
    characters: [first, second],
    thread,
    chapters: repos.chapters.listChapters(project.id),
  };
}
