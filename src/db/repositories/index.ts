import { DatabaseSync } from "node:sqlite";
import { ProjectRepository } from "./project.repo.js";
import { CanonRepository } from "./canon.repo.js";
import { TermbaseRepository } from "./termbase.repo.js";
import { PlotRepository } from "./plot.repo.js";
import { ChapterRepository } from "./chapter.repo.js";
import { OptionRepository } from "./option.repo.js";

export * from "./project.repo.js";
export * from "./canon.repo.js";
export * from "./termbase.repo.js";
export * from "./plot.repo.js";
export * from "./chapter.repo.js";
export * from "./option.repo.js";

export interface Repositories {
  projects: ProjectRepository;
  canon: CanonRepository;
  termbase: TermbaseRepository;
  plot: PlotRepository;
  chapters: ChapterRepository;
  options: OptionRepository;
}

export function createRepositories(db: DatabaseSync): Repositories {
  return {
    projects: new ProjectRepository(db),
    canon: new CanonRepository(db),
    termbase: new TermbaseRepository(db),
    plot: new PlotRepository(db),
    chapters: new ChapterRepository(db),
    options: new OptionRepository(db),
  };
}
