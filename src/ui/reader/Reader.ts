export interface ReaderOptions {
  apiBaseUrl?: string;
  projectId?: string;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function createReader(container: HTMLElement, options: ReaderOptions = {}): { destroy: () => void } {
  const root = document.createElement("div");
  root.className = "rd-root";
  container.appendChild(root);
  const projectId = options.projectId || "";
  const api = options.apiBaseUrl || "/api";

  async function load(): Promise<void> {
    if (!projectId) {
      root.innerHTML = "<p class=\"studio-empty\"><strong>No project selected</strong>Pick a project from the rail to open the Reader.</p>";
      return;
    }
    const json = await fetch(`${api}/projects/${projectId}/reader`).then((r) => r.json()) as {
      data: { chapters: Array<{ id: string; chapter_number: number; title: string; prose: string }>; omittedChapterNumbers: number[] };
    };
    const { chapters, omittedChapterNumbers } = json.data;
    const hash = location.hash.replace("#chapter-", "");
    const fromHash = chapters.find((chapter) => String(chapter.chapter_number) === hash);
    root.innerHTML = `
      <header class="rd-toolbar">
        <nav class="rd-nav" aria-label="Approved chapters">
          ${chapters.map((chapter) => `<a href="#chapter-${chapter.chapter_number}">Ch. ${chapter.chapter_number}</a>`).join("") || "<span>No approved chapters</span>"}
        </nav>
        <div class="rd-export">
          <a href="${api}/projects/${encodeURIComponent(projectId)}/export?format=markdown">Export markdown</a>
          <a href="${api}/projects/${encodeURIComponent(projectId)}/export?format=txt">Export txt</a>
          <a href="${api}/projects/${encodeURIComponent(projectId)}/export?format=html">Export html</a>
          <a href="${api}/projects/${encodeURIComponent(projectId)}/export?format=markdown&partial=true">Partial export JSON</a>
        </div>
      </header>
      ${omittedChapterNumbers.length ? `<p class="rd-omitted" role="status" aria-label="Omitted unapproved chapters: ${omittedChapterNumbers.join(", ")}"><span class="studio-pill" data-tone="pending"><span aria-hidden="true">●</span><span>Omitted unapproved chapters: ${omittedChapterNumbers.join(", ")}</span></span></p>` : ""}
      ${chapters.length ? `<div class="rd-continuous">${chapters.map((chapter) => `
        <article class="rd-chapter" id="chapter-${chapter.chapter_number}">
          <h2>${escapeHtml(chapter.title)}</h2>
          <p class="rd-jump"><a href="/chapter-desk?projectId=${encodeURIComponent(projectId)}&chapterId=${chapter.id}">Jump to edit</a></p>
          <p>${escapeHtml(chapter.prose)}</p>
        </article>
      `).join("")}</div>` : `<p class="studio-empty"><strong>Nothing approved yet</strong>Approve a chapter on the Desk, then return here to read committed prose. <a href="/chapter-desk?projectId=${encodeURIComponent(projectId)}">Open Chapter Desk</a></p>`}
    `;
    if (fromHash) {
      root.querySelector(`#chapter-${fromHash.chapter_number}`)?.scrollIntoView();
    }
  }

  void load();
  return { destroy() { root.remove(); } };
}
