import { describe, it, expect, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { initializeSchema } from "../../src/db/client.js";
import { createRepositories, type Repositories } from "../../src/db/repositories/index.js";
import { MockProvider } from "../../src/core/providers/mock.provider.js";
import { StoryBibleManager } from "../../src/core/story/bible.manager.js";
import { CanonManager } from "../../src/core/canon/canon.manager.js";
import { TermbaseManager } from "../../src/core/terms/termbase.manager.js";
import { ArcPlanner } from "../../src/core/outline/arc.planner.js";
import { BeatGenerator } from "../../src/core/outline/beat.generator.js";
import { ChapterDrafter } from "../../src/core/draft/chapter.drafter.js";
import { ConsistencyAuditor } from "../../src/core/audit/consistency.auditor.js";
import { CanonSyncEngine } from "../../src/core/sync/canon.sync.js";
import { MarkdownExporter } from "../../src/core/export/markdown.exporter.js";
import { TxtExporter } from "../../src/core/export/txt.exporter.js";
import { EpubExporter } from "../../src/core/export/epub.exporter.js";

describe("End-to-End Story Creation Workflow (Integration)", () => {
  let db: DatabaseSync;
  let repos: Repositories;
  let provider: MockProvider;

  beforeEach(() => {
    db = new DatabaseSync(":memory:");
    initializeSchema(db);
    repos = createRepositories(db);
    provider = new MockProvider();
  });

  it("should successfully execute full story creation pipeline from premise to export", async () => {
    // 1. Create Project
    const project = repos.projects.createProject({
      title: "Path of the Azure Cauldron",
      slug: "azure-cauldron",
      genre: "cultivation",
      inspiration_tradition: "translated_cultivation",
    });
    expect(project.id).toBeDefined();

    // 2. Generate Premise Options & Select One
    const bibleManager = new StoryBibleManager(repos, provider);
    const premiseOptions = await bibleManager.generatePremiseOptions(project.id, { count: 2 });
    expect(premiseOptions.length).toBeGreaterThanOrEqual(1);

    const selectedBible = bibleManager.commitPremiseOption(project.id, premiseOptions[0]!.id);
    expect(selectedBible.is_active).toBe(true);
    expect(selectedBible.premise.toLowerCase()).toContain("cauldron");

    // 3. Generate Characters & Select
    const canonManager = new CanonManager(repos, provider);
    const charOptions = await canonManager.generateCharacterOptions(project.id);
    expect(charOptions.length).toBeGreaterThanOrEqual(1);

    const protagonist = canonManager.commitCharacterOption(project.id, charOptions[0]!.id);
    expect(protagonist.category).toBe("character");
    expect(protagonist.name).toBe("Han Chen");

    // 4. Generate World Entities & Select
    const worldOptions = await canonManager.generateWorldOptions(project.id);
    expect(worldOptions.length).toBeGreaterThanOrEqual(1);
    const worldEntity = canonManager.commitWorldOption(project.id, worldOptions[0]!.id);
    expect(worldEntity.id).toBeDefined();

    // 5. Termbase Auto-Extraction
    const termManager = new TermbaseManager(repos, provider);
    const extractedTerms = await termManager.autoExtractTerms(project.id, selectedBible.premise);
    expect(extractedTerms.length).toBeGreaterThanOrEqual(1);
    const dantianTerm = extractedTerms.find((t) => t.concept_id === "dantian");
    expect(dantianTerm?.english_translation).toBe("Dantian");

    // 6. Plan Story Arcs
    const arcPlanner = new ArcPlanner(repos, provider);
    const arcs = await arcPlanner.planArcs(project.id, 2);
    expect(arcs.length).toBeGreaterThanOrEqual(1);

    // 7. Generate Chapter Outlines & Beats
    const beatGenerator = new BeatGenerator(repos, provider);
    const chapters = await beatGenerator.generateChapterOutlines(project.id, {
      startChapter: 1,
      chapterCount: 1,
      arcId: arcs[0]?.id,
    });
    expect(chapters.length).toBe(1);
    expect(chapters[0]!.beats.length).toBeGreaterThanOrEqual(1);

    // 8. Draft Chapter 1
    const drafter = new ChapterDrafter(repos, provider);
    let streamedTokens = 0;
    const draft = await drafter.draftChapter({
      chapterId: chapters[0]!.id,
      callbacks: {
        onToken: () => {
          streamedTokens++;
        },
      },
    });

    expect(draft.id).toBeDefined();
    expect(draft.prose.length).toBeGreaterThan(100);
    expect(draft.word_count).toBeGreaterThan(50);
    expect(streamedTokens).toBeGreaterThan(10);

    // 9. Audit Chapter Draft (L1 + L2)
    const auditor = new ConsistencyAuditor(repos, provider);
    const auditResult = await auditor.auditDraft(chapters[0]!.id, draft.prose);
    expect(auditResult.passed).toBe(true);
    expect(auditResult.l1_score).toBeGreaterThan(80);

    // 10. Approve Draft as Final
    repos.chapters.approveDraft(draft.id);
    const approvedChapter = repos.chapters.getChapter(chapters[0]!.id);
    expect(approvedChapter?.status).toBe("approved");
    expect(approvedChapter?.approved_draft_id).toBe(draft.id);

    // 11. Canon Sync Engine (Extract new entities from approved draft)
    const canonSync = new CanonSyncEngine(repos, provider);
    const proposals = await canonSync.analyzeDraftForCanonUpdates(chapters[0]!.id, draft.prose);
    expect(proposals.length).toBeGreaterThanOrEqual(1);

    // Apply the first proposal
    canonSync.applyProposal(project.id, proposals[0]!);
    const updatedCanon = repos.canon.listEntities(project.id);
    expect(updatedCanon.length).toBeGreaterThan(1);

    // 12. Export Novel
    const mdExporter = new MarkdownExporter(repos);
    const fullMd = mdExporter.exportFullNovelMarkdown(project.id);
    expect(fullMd).toContain("# Path of the Azure Cauldron");
    expect(fullMd).toContain("Chapter 1");

    const txtExporter = new TxtExporter(repos);
    const fullTxt = txtExporter.exportFullNovelTxt(project.id);
    expect(fullTxt).toContain("PATH OF THE AZURE CAULDRON");
    expect(fullTxt).toContain("CHAPTER 1");

    const epubExporter = new EpubExporter(repos);
    const cleanHtml = epubExporter.exportCleanHtml(project.id);
    expect(cleanHtml).toContain("<!DOCTYPE html>");
    expect(cleanHtml).toContain("Path of the Azure Cauldron");
  });
});
