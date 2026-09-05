import type { Repositories } from "../../db/repositories/index.js";

const PROGRESSION_GENRE = /cultivation|xianxia|wuxia|litrpg|progression|xuanhuan|cultivation.?fantasy/i;

export interface SetupChecklistItem {
  id: "bible" | "protagonist" | "progression" | "terminology" | "arc1";
  label: string;
  done: boolean;
  applicable: boolean;
}

export interface SetupChecklist {
  items: SetupChecklistItem[];
  ready: boolean;
  warnings: string[];
}

export function genreNeedsProgressionModel(genre: string | null | undefined, subGenre?: string | null): boolean {
  return PROGRESSION_GENRE.test(`${genre || ""} ${subGenre || ""}`);
}

export function buildSetupChecklist(repos: Repositories, projectId: string): SetupChecklist {
  const project = repos.projects.getProject(projectId);
  const bible = repos.projects.getActiveStoryBible(projectId);
  const entities = repos.canon.listEntities(projectId);
  const terms = repos.termbase.listTerms(projectId);
  const termRuns = repos.options.listAllOptions(projectId, "term");
  const arcs = repos.plot.listArcs(projectId);
  const needsProgression = genreNeedsProgressionModel(project?.genre, project?.sub_genre);
  const hasProtagonist = entities.some((entity) => /protagonist/i.test(entity.role || ""));
  const hasProgression = entities.some((entity) => entity.category === "realm" || entity.category === "rule");
    const terminologyReviewed = Boolean(project?.terminology_reviewed || terms.length > 0 || termRuns.length > 0);
  const hasArc1 = arcs.some((arc) => arc.arc_number === 1);

  const items: SetupChecklistItem[] = [
    { id: "bible", label: "Active bible", done: Boolean(bible), applicable: true },
    { id: "protagonist", label: "At least one protagonist", done: hasProtagonist, applicable: true },
    {
      id: "progression",
      label: "Progression/rules model when the genre uses one",
      done: !needsProgression || hasProgression,
      applicable: needsProgression,
    },
    {
      id: "terminology",
      label: "Reviewed terminology policy (zero locked terms is valid)",
      done: terminologyReviewed,
      applicable: true,
    },
    { id: "arc1", label: "Arc 1", done: hasArc1, applicable: true },
  ];

  const warnings = items
    .filter((item) => item.applicable && !item.done)
    .map((item) => `${item.label} is incomplete`);

  return {
    items,
    ready: warnings.length === 0,
    warnings,
  };
}
