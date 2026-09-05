import { createModelPicker } from "../modelPicker/ModelPicker.js";
import { createTraitsPicker } from "../modelPicker/TraitsPicker.js";
import { handleWorkflowKey } from "../workflowKeyboard.js";
import type { ModelPickerSelection } from "../modelPicker/modelPickerState.js";
import { loadStudioModelSelection, persistStudioModelSelection } from "./studioModelSelection.js";

export interface StudioContext {
  apiBaseUrl: string;
  projectId: string;
  chapterId: string;
  modelName?: string;
  getSelection: () => ModelPickerSelection;
  bootstrap: StudioBootstrap;
}

export interface StudioBootstrap {
  projects: Array<{ id: string; title: string; slug: string }>;
  project: { id: string; title: string } | null;
  chapters: Array<{ id: string; chapter_number: number; title: string }>;
  canon: Array<{ id: string; name: string }>;
  threads: Array<{ id: string; title: string }>;
  terms: Array<{ id: string; english_translation?: string; concept_id?: string }>;
  chapter?: { id: string };
  dbPath?: string;
}

export interface StudioShellOptions {
  page: "home" | "setup" | "desk" | "review" | "reader" | "playground";
  mount: (main: HTMLElement, ctx: StudioContext) => { destroy?: () => void } | void;
}

const PAGE_HREF: Record<StudioShellOptions["page"], string> = {
  home: "/",
  setup: "/story-setup",
  desk: "/chapter-desk",
  review: "/review-ledger",
  reader: "/reader",
  playground: "/playground",
};

const PAGE_TITLE: Record<StudioShellOptions["page"], string> = {
  home: "Home",
  setup: "Story Setup",
  desk: "Chapter Desk",
  review: "Review Ledger",
  reader: "Reader",
  playground: "Playground",
};

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function queryWith(projectId: string, chapterId?: string): string {
  const params = new URLSearchParams();
  if (projectId) params.set("projectId", projectId);
  if (chapterId) params.set("chapterId", chapterId);
  const text = params.toString();
  return text ? `?${text}` : "";
}

export function createStudioShell(container: HTMLElement, options: StudioShellOptions): { destroy: () => void } {
  const root = document.createElement("div");
  root.className = "studio-shell";
  container.appendChild(root);

  const params = new URLSearchParams(location.search);
  const stored = loadStudioModelSelection(localStorage);
  let projectId = params.get("projectId") || localStorage.getItem("wsv2.projectId") || "";
  let chapterId = params.get("chapterId") || localStorage.getItem("wsv2.chapterId") || "";
  let modelName = stored.model;
  let bootstrap: StudioBootstrap | null = null;
  let paletteOpen = false;
  let mounted: { destroy?: () => void } | void;
  let pickerDestroy: (() => void) | undefined;
  let traitsDestroy: (() => void) | undefined;

  const rail = document.createElement("aside");
  rail.className = "studio-rail";
  rail.setAttribute("aria-label", "Project rail");
  const mainWrap = document.createElement("div");
  mainWrap.className = "studio-main";
  const top = document.createElement("header");
  top.className = "studio-top";
  const page = document.createElement("div");
  page.className = "studio-page";
  page.id = "studio-page";
  mainWrap.append(top, page);
  root.append(rail, mainWrap);

  function hrefFor(pageName: StudioShellOptions["page"]): string {
    if (pageName === "playground") return PAGE_HREF.playground;
    return `${PAGE_HREF[pageName]}${queryWith(projectId, chapterId)}`;
  }

  function renderRail(): void {
    const projects = bootstrap?.projects || [];
    rail.innerHTML = `
      <div class="studio-brand">WebnovelStudio<span>Propose, inspect, commit</span></div>
      <div>
        <label class="studio-rail-label" for="studio-project">Project</label>
        <select id="studio-project" aria-label="Active project">
          ${projects.map((project) => `<option value="${escapeHtml(project.id)}" ${project.id === projectId ? "selected" : ""}>${escapeHtml(project.title)}</option>`).join("")}
        </select>
      </div>
      <nav aria-label="Studio surfaces">
        <a href="${hrefFor("home")}" aria-current="${options.page === "home" ? "page" : "false"}">Home</a>
        <a href="${hrefFor("setup")}" aria-current="${options.page === "setup" ? "page" : "false"}">Story Setup</a>
        <a href="${hrefFor("desk")}" aria-current="${options.page === "desk" ? "page" : "false"}">Chapter Desk</a>
        <a href="${hrefFor("review")}" aria-current="${options.page === "review" ? "page" : "false"}">Review Ledger</a>
        <a href="${hrefFor("reader")}" aria-current="${options.page === "reader" ? "page" : "false"}">Reader</a>
        <a href="${hrefFor("playground")}" aria-current="${options.page === "playground" ? "page" : "false"}">Playground</a>
      </nav>
      <div class="studio-rail-tools">
        <p class="studio-muted">Ctrl/⌘+Shift+P jumps to a chapter, entity, term, or thread. Model picker stays top-right.</p>
        <a class="studio-file-btn" href="/api/studio/backup">Download backup</a>
        <button type="button" class="studio-file-btn" data-restore-trigger>Restore backup</button>
        <input type="file" data-restore-db hidden aria-label="Restore backup file">
        <details>
          <summary>Database path</summary>
          <p class="studio-muted">${escapeHtml(bootstrap?.dbPath || "(unknown)")}</p>
        </details>
      </div>
    `;
    rail.querySelector("#studio-project")?.addEventListener("change", (event) => {
      projectId = (event.target as HTMLSelectElement).value;
      chapterId = "";
      localStorage.setItem("wsv2.projectId", projectId);
      location.href = hrefFor(options.page === "playground" ? "home" : options.page);
    });
    rail.querySelector("[data-restore-trigger]")?.addEventListener("click", () => {
      rail.querySelector<HTMLInputElement>("[data-restore-db]")?.click();
    });
    rail.querySelector<HTMLInputElement>("[data-restore-db]")?.addEventListener("change", (event) => {
      const input = event.target as HTMLInputElement;
      const file = input.files?.[0];
      if (!file) return;
      void file.arrayBuffer().then((buffer) => fetch("/api/studio/restore", {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: buffer,
      })).then(async (res) => {
        const json = await res.json() as { success?: boolean; error?: string; message?: string };
        if (!res.ok || json.success === false) throw new Error(json.error || "Restore failed");
        window.alert(json.message || "Database restored.");
        window.location.reload();
      }).catch((err: Error) => window.alert(err.message));
    });
  }

  function renderPalette(): void {
    const existing = document.querySelector(".studio-overlay");
    existing?.remove();
    if (!paletteOpen || !bootstrap) return;
    const overlay = document.createElement("div");
    overlay.className = "studio-overlay";
    overlay.innerHTML = `
      <div class="studio-command" role="dialog" aria-label="Command palette">
        <p class="studio-muted">Jump to a chapter, entity, term, or thread. Esc closes.</p>
        <input id="studio-cmd" type="search" placeholder="Filter…" aria-label="Filter studio destinations" />
        <div id="studio-cmd-list" role="listbox" aria-label="Matching destinations"></div>
      </div>
    `;
    document.body.appendChild(overlay);
    const items = [
      ...bootstrap.chapters.map((chapter) => ({
        label: `Chapter ${chapter.chapter_number}: ${chapter.title}`,
        href: `/chapter-desk${queryWith(projectId, chapter.id)}`,
      })),
      ...bootstrap.canon.map((entity) => ({
        label: `Canon: ${entity.name}`,
        href: `/story-setup${queryWith(projectId)}`,
      })),
      ...bootstrap.threads.map((thread) => ({
        label: `Thread: ${thread.title}`,
        href: `/review-ledger${queryWith(projectId)}`,
      })),
      ...(bootstrap.terms || []).map((term) => ({
        label: `Term: ${term.english_translation || term.concept_id || term.id}`,
        href: `/story-setup${queryWith(projectId)}`,
      })),
    ];
    const list = overlay.querySelector("#studio-cmd-list")!;
    const input = overlay.querySelector<HTMLInputElement>("#studio-cmd")!;
    const paint = () => {
      const q = input.value.toLowerCase();
      list.innerHTML = items
        .filter((item) => item.label.toLowerCase().includes(q))
        .map((item) => `<button type="button" role="option" data-href="${escapeHtml(item.href)}">${escapeHtml(item.label)}</button>`)
        .join("") || `<p class="studio-empty">No matches. Clear the filter or pick a surface from the rail.</p>`;
    };
    paint();
    input.addEventListener("input", paint);
    overlay.addEventListener("click", (event) => {
      const href = (event.target as HTMLElement).getAttribute("data-href");
      if (href) location.href = href;
      if (event.target === overlay) {
        paletteOpen = false;
        overlay.remove();
      }
    });
    input.focus();
  }

  function renderHome(): void {
    page.innerHTML = `
      <section class="studio-home">
        <h1>${escapeHtml(bootstrap?.project?.title || "WebnovelStudio")}</h1>
        <p>Generate candidates, inspect them, then commit what becomes canon. The rail keeps the project; the top-right picker stays on every surface.</p>
        <div class="studio-home-grid">
          <a class="studio-home-card" href="${hrefFor("setup")}"><strong>Story Setup</strong><span>Premise, characters, world, terms, arcs, and threads as option boards.</span></a>
          <a class="studio-home-card" href="${hrefFor("desk")}"><strong>Chapter Desk</strong><span>Plan beats, write prose, then finalize audit and settlement.</span></a>
          <a class="studio-home-card" href="${hrefFor("review")}"><strong>Review Ledger</strong><span>Deferred proposals, quality debt, L2, and run history.</span></a>
          <a class="studio-home-card" href="${hrefFor("reader")}"><strong>Reader</strong><span>Approved chapters only, with export and jump-to-edit.</span></a>
        </div>
      </section>
    `;
  }

  async function boot(): Promise<void> {
    const res = await fetch(`/api/studio/bootstrap${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""}`);
    const json = await res.json() as { data: StudioBootstrap };
    bootstrap = json.data;
    projectId = bootstrap.project?.id || projectId;
    chapterId = chapterId || bootstrap.chapter?.id || bootstrap.chapters[0]?.id || "";
    if (projectId) localStorage.setItem("wsv2.projectId", projectId);
    if (chapterId) localStorage.setItem("wsv2.chapterId", chapterId);
    renderRail();

    top.innerHTML = `
      <div class="studio-top-title">
        <strong>${escapeHtml(bootstrap.project?.title || "Studio")}</strong>
        <div class="studio-muted">${escapeHtml(PAGE_TITLE[options.page])}</div>
      </div>
      <div class="studio-picker-row">
        <div id="studio-picker"></div>
        <div id="studio-traits"></div>
      </div>
    `;
    const picker = createModelPicker(top.querySelector("#studio-picker") as HTMLElement, {
      initialProvider: stored.provider,
      initialModel: stored.model,
      initialOptions: stored.options,
      onChange: (sel) => {
        modelName = sel.model;
        persistStudioModelSelection(sel, localStorage);
      },
    });
    pickerDestroy = picker.destroy;
    traitsDestroy = createTraitsPicker(top.querySelector("#studio-traits") as HTMLElement, { state: picker.state }).destroy;

    const ctx: StudioContext = {
      apiBaseUrl: "/api",
      projectId,
      chapterId,
      modelName,
      getSelection: () => picker.state.getSelection(),
      bootstrap,
    };
    if (options.page === "home") renderHome();
    else if (options.page === "playground") {
      page.innerHTML = `<section class="studio-home"><h1>Playground</h1><p>The live picker for writing surfaces is the top-right control on every page. This route keeps the isolated picker demo.</p><p><a class="studio-home-card" href="/model-picker"><strong>Open isolated picker</strong><span>Browse models without leaving the studio chrome.</span></a></p></section>`;
    } else {
      mounted = options.mount(page, ctx);
    }
  }

  const onKey = (event: KeyboardEvent) => {
    handleWorkflowKey(event, {
      closeOverlay: () => {
        paletteOpen = false;
        document.querySelector(".studio-overlay")?.remove();
      },
      openCommandPalette: () => {
        paletteOpen = true;
        renderPalette();
      },
    });
  };
  window.addEventListener("keydown", onKey);
  void boot();

  return {
    destroy() {
      window.removeEventListener("keydown", onKey);
      pickerDestroy?.();
      traitsDestroy?.();
      mounted?.destroy?.();
      document.querySelector(".studio-overlay")?.remove();
      root.remove();
    },
  };
}
