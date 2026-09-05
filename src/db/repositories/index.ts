import { DatabaseSync } from "node:sqlite";
import { ProjectRepository } from "./project.repo.js";
import { CanonRepository } from "./canon.repo.js";
import { TermbaseRepository } from "./termbase.repo.js";
import { PlotRepository } from "./plot.repo.js";
import { ChapterRepository } from "./chapter.repo.js";
import { OptionRepository } from "./option.repo.js";
import { RevisionRepository } from "./revision.repo.js";
import { DraftRepository, RunRepository } from "./draft.repo.js";
import { AuditRepository } from "./audit.repo.js";
import { SettlementRepository } from "./settlement.repo.js";
import { SegmentRepository } from "./segment.repo.js";

export * from "./project.repo.js";
export * from "./canon.repo.js";
export * from "./termbase.repo.js";
export * from "./plot.repo.js";
export * from "./chapter.repo.js";
export * from "./option.repo.js";
export * from "./revision.repo.js";
export * from "./draft.repo.js";
export * from "./run.repo.js";
export * from "./audit.repo.js";
export * from "./settlement.repo.js";
export * from "./segment.repo.js";

export interface Repositories {
  projects: ProjectRepository;
  canon: CanonRepository;
  termbase: TermbaseRepository;
  plot: PlotRepository;
  chapters: ChapterRepository;
  options: OptionRepository;
  revisions: RevisionRepository;
  drafts: DraftRepository;
  runs: RunRepository;
  audits: AuditRepository;
  settlements: SettlementRepository;
  segments: SegmentRepository;
}

export function createRepositories(db: DatabaseSync): Repositories {
  return {
    projects: new ProjectRepository(db),
    canon: new CanonRepository(db),
    termbase: new TermbaseRepository(db),
    plot: new PlotRepository(db),
    chapters: new ChapterRepository(db),
    options: new OptionRepository(db),
    revisions: new RevisionRepository(db),
    drafts: new DraftRepository(db),
    runs: new RunRepository(db),
    audits: new AuditRepository(db),
    settlements: new SettlementRepository(db),
    segments: new SegmentRepository(db),
  };
}
