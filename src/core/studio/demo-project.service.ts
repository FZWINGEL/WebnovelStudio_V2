import type { Repositories } from "../../db/repositories/index.js";
import { MockProvider } from "../providers/mock.provider.js";
import { StoryBibleManager } from "../story/bible.manager.js";
import { CanonManager } from "../canon/canon.manager.js";
import { ArcPlanner } from "../outline/arc.planner.js";
import { TermbaseManager } from "../terms/termbase.manager.js";
import { ThreadGenerator } from "../outline/thread.generator.js";

export const DEMO_SLUG = "demo-azure-cauldron";

export async function ensureDemoProject(repos: Repositories) {
  const existing = repos.projects.getProjectBySlug(DEMO_SLUG);
  if (existing) {
    const chapter = repos.chapters.getChapterByNumber(existing.id, 1)
      ?? repos.chapters.createWorkspace({ project_id: existing.id, chapter_number: 1 });
    ensureDemoSpineThreads(repos, existing.id);
    return {
      project: existing,
      chapter,
      chapters: repos.chapters.listChapters(existing.id),
      created: false,
    };
  }

  const provider = new MockProvider();
  const project = repos.projects.createProject({
    title: "Path of the Azure Cauldron",
    slug: DEMO_SLUG,
    genre: "cultivation",
    inspiration_tradition: "translated_cultivation",
    target_language: "en",
    summary: "Mock-provider demo project for clicking through Setup, Desk, Review, and Reader.",
  });

  const bible = new StoryBibleManager(repos, provider);
  const premises = await bible.generatePremiseOptions(project.id);
  if (premises[0]) bible.commitPremiseOption(project.id, premises[0].id);

  const canon = new CanonManager(repos, provider);
  const characters = await canon.generateCharacterOptions(project.id);
  const protagonist = characters.find((opt) => String(opt.payload.role || "").toLowerCase().includes("protagonist")) || characters[0];
  if (protagonist) canon.commitCharacterOption(project.id, protagonist.id);

  try {
    await canon.generateWorldOptions(project.id);
  } catch {
    // World generation is optional for the click-through fixture.
  }

  try {
    const terms = new TermbaseManager(repos, provider);
    const active = repos.projects.getActiveStoryBible(project.id);
    await terms.generateTermOptions(project.id, active?.premise || "Qi, Dantian, Foundation Establishment");
  } catch {
    // Term candidates are optional for the fixture.
  }

  try {
    const arcs = new ArcPlanner(repos, provider);
    const options = await arcs.generateArcOptions(project.id, 2);
    if (options[0]) arcs.commitArcOption(project.id, options[0].id);
  } catch {
    // Arc candidates are optional for the fixture.
  }

  try {
    const threads = new ThreadGenerator(repos, provider);
    await threads.generateThreadOptions(project.id);
  } catch {
    // Thread candidates are optional for the fixture.
  }

  const chapter = repos.chapters.createWorkspace({ project_id: project.id, chapter_number: 1 });
  ensureDemoSpineThreads(repos, project.id);
  return {
    project: repos.projects.getProject(project.id)!,
    chapter,
    chapters: repos.chapters.listChapters(project.id),
    created: true,
  };
}

function ensureDemoSpineThreads(repos: Repositories, projectId: string): void {
  if (repos.plot.listThreads(projectId).length > 0) return;
  repos.plot.createThread({
    project_id: projectId,
    title: "Who stole the cauldron lid",
    description: "A missing lid threatens the Azure Cauldron's first refinement.",
    category: "mystery",
    status: "open",
    introduced_chapter: 1,
    target_resolution_chapter: 3,
  });
  repos.plot.createThread({
    project_id: projectId,
    title: "Han Chen's first public refinement",
    description: "The protagonist must complete a public alchemy trial this chapter.",
    category: "character_arc",
    status: "progressing",
    introduced_chapter: 1,
  });
  repos.plot.createThread({
    project_id: projectId,
    title: "Market rumor of a fake cauldron",
    description: "A rumor was already put to rest at the outer gate.",
    category: "sub_plot",
    status: "resolved",
    introduced_chapter: 1,
    resolved_in_chapter: 1,
  });
}

export function studioNavPayload(repos: Repositories, projectId?: string) {
  const projects = repos.projects.listProjects();
  const project = (projectId && repos.projects.getProject(projectId)) || projects[0] || null;
  const chapters = project ? repos.chapters.listChapters(project.id) : [];
  const canon = project ? repos.canon.listEntities(project.id) : [];
  const threads = project ? repos.plot.listThreads(project.id) : [];
  const terms = project ? repos.termbase.listTerms(project.id) : [];
  return { projects, project, chapters, canon, threads, terms };
}
