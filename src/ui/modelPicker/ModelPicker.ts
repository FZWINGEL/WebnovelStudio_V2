import { getProviderMeta } from "./modelPickerMeta.js";
import { ModelPickerState, type ModelPickerStateOptions } from "./modelPickerState.js";
import { bringPickerSurfaceToFront } from "./popoverStack.js";
import { providerIconSvg, shortModelName } from "./providerIcons.js";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function providerGlyph(providerId: string, sizeClass: "mp-icon-sm" | "mp-icon-md" | "mp-icon-lg"): string {
  return `<span class="mp-brand-wrap ${sizeClass}">${providerIconSvg(providerId)}</span>`;
}

const STAR_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.2 18.18 21.02 12 17.77 5.82 21.02 7 14.2 2 9.27 8.91 8.26 12 2"></polygon></svg>`;
const STAR_ICON_FILLED = `<svg class="mp-rail-star" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.2 18.18 21.02 12 17.77 5.82 21.02 7 14.2 2 9.27 8.91 8.26 12 2"></polygon></svg>`;
const SEARCH_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>`;
const CHEVRON_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>`;

export function createModelPicker(
  container: HTMLElement,
  options: ModelPickerStateOptions = {},
): {
  state: ModelPickerState;
  destroy: () => void;
} {
  const state = new ModelPickerState(options);
  const wrapper = document.createElement("div");
  wrapper.className = "mp-wrapper";
  wrapper.dataset.modelPicker = "true";
  wrapper.addEventListener("pointerdown", () => bringPickerSurfaceToFront(wrapper));

  const isMac =
    typeof navigator !== "undefined" && /mac/i.test(navigator.platform || navigator.userAgent);
  let lastIndicatorTop: number | null = null;
  let menuWasOpen = false;

  function positionSidebarIndicator(animate: boolean): void {
    const indicator = wrapper.querySelector("#mp-sidebar-indicator") as HTMLElement | null;
    const selectedRail = wrapper.querySelector<HTMLElement>(
      `[data-model-picker-provider="${CSS.escape(String(state.getBrowsedSection()))}"]`,
    );
    if (!indicator || !selectedRail) return;
    const nextTop = selectedRail.offsetTop + selectedRail.offsetHeight / 2 - 10;
    if (!animate || lastIndicatorTop === null) {
      indicator.style.transition = "none";
      indicator.style.top = `${nextTop}px`;
      indicator.style.opacity = "1";
      lastIndicatorTop = nextTop;
      return;
    }
    indicator.style.transition = "none";
    indicator.style.top = `${lastIndicatorTop}px`;
    indicator.style.opacity = "1";
    void indicator.getBoundingClientRect();
    indicator.style.transition = "top 0.2s ease-out";
    indicator.style.top = `${nextTop}px`;
    lastIndicatorTop = nextTop;
  }

  function render(): void {
    const existingSearch = wrapper.querySelector("#mp-search-box") as HTMLInputElement | null;
    const savedCaret = existingSearch?.selectionStart ?? state.getSearchQuery().length;
    const selectedProvider = state.getSelectedProvider();
    const isOpen = state.isMenuOpen();
    const providers = state.getProviders();
    const filtered = state.getFilteredModels();
    const browsed = state.getBrowsedSection();
    const highlighted = state.getHighlightedIndex();
    const showSidebar = state.showSidebar();
    const triggerLabel = state.getTriggerLabel();

    wrapper.innerHTML = `
      <button type="button" class="mp-trigger" id="mp-trigger-btn" aria-expanded="${isOpen}" aria-haspopup="dialog" data-chat-provider-model-picker="true">
        <span class="mp-trigger-body">
          ${providerGlyph(selectedProvider, "mp-icon-md")}
          <span class="mp-trigger-label" title="${escapeHtml(triggerLabel)}">${escapeHtml(triggerLabel)}</span>
        </span>
        <span class="mp-trigger-chevron" aria-hidden="true">${CHEVRON_ICON}</span>
      </button>

      ${
        isOpen
          ? `
        <div class="mp-popover" id="mp-popover-box" role="dialog" data-model-picker-content="true">
          ${
            showSidebar
              ? `
            <div class="mp-sidebar" data-model-picker-sidebar="true">
              <div class="mp-sidebar-rail">
                <div class="mp-sidebar-indicator" id="mp-sidebar-indicator" data-model-picker-selected-indicator="true"></div>
                <div class="mp-rail-item" data-model-picker-provider="favorites">
                  <button type="button" class="mp-rail-btn ${browsed === "favorites" ? "active" : ""}" data-section="favorites" aria-label="Favorites" title="Favorites">
                    ${STAR_ICON_FILLED}
                  </button>
                </div>
                <div class="mp-rail-divider" aria-hidden="true"></div>
                ${providers
                  .map((p) => {
                    const info = getProviderMeta(p);
                    return `
                      <div class="mp-rail-item" data-model-picker-provider="${escapeHtml(p)}">
                        <button
                          type="button"
                          class="mp-rail-btn ${p === browsed ? "active" : ""}"
                          data-section="${escapeHtml(p)}"
                          aria-label="${escapeHtml(info.name)}"
                          title="${escapeHtml(info.name)}"
                        >
                          ${providerGlyph(p, "mp-icon-lg")}
                        </button>
                      </div>
                    `;
                  })
                  .join("")}
              </div>
            </div>
          `
              : ""
          }

          <div class="mp-main">
            <div class="mp-popover-header">
              <div class="mp-search-shell">
                ${SEARCH_ICON}
                <input
                  type="text"
                  class="mp-search-input"
                  id="mp-search-box"
                  placeholder="Search models..."
                  value="${escapeHtml(state.getSearchQuery())}"
                  autocomplete="off"
                  spellcheck="false"
                />
              </div>
            </div>

            <div class="mp-model-list-pane" id="mp-model-list">
              ${
                filtered.length === 0
                  ? `<div class="mp-empty">${state.getBrowsedSection() === "favorites" && !state.isSearching() ? "No favorite models yet. Star a model to pin it here." : "No models found"}</div>`
                  : filtered
                      .map((item, index) => {
                        const info = getProviderMeta(item.provider);
                        const selected =
                          item.provider === selectedProvider && item.model.id === state.getSelectedModel();
                        const fav = state.isFavorite(item.provider, item.model.id);
                        const jump = state.getJumpLabel(index, isMac);
                        return `
                          <div
                            class="mp-model-item ${selected ? "selected" : ""} ${index === highlighted ? "highlighted" : ""}"
                            data-model-id="${escapeHtml(item.model.id)}"
                            data-provider="${escapeHtml(item.provider)}"
                            data-index="${index}"
                          >
                            <div class="mp-model-copy">
                              <div class="mp-model-name">${escapeHtml(shortModelName(item.model.name))}</div>
                              <div class="mp-model-provider">
                                ${providerGlyph(item.provider, "mp-icon-sm")}
                                <span>${escapeHtml(info.name)}</span>
                              </div>
                            </div>
                            <div class="mp-model-actions">
                              ${jump ? `<kbd class="mp-jump">${escapeHtml(jump)}</kbd>` : ""}
                              <button type="button" class="mp-star-btn ${fav ? "is-favorite" : ""}" data-star-provider="${escapeHtml(item.provider)}" data-star-model="${escapeHtml(item.model.id)}" aria-label="${fav ? "Remove from favorites" : "Add to favorites"}" title="${fav ? "Remove from favorites" : "Add to favorites"}">
                                ${STAR_ICON}
                              </button>
                            </div>
                          </div>
                        `;
                      })
                      .join("")
              }
            </div>
          </div>
        </div>
      `
          : ""
      }
    `;

    const triggerBtn = wrapper.querySelector("#mp-trigger-btn");
    triggerBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      state.toggleOpen();
      if (state.isMenuOpen()) bringPickerSurfaceToFront(wrapper);
    });

    if (isOpen) {
      const searchBox = wrapper.querySelector("#mp-search-box") as HTMLInputElement | null;
      searchBox?.addEventListener("input", (e) => {
        state.setSearchQuery((e.target as HTMLInputElement).value);
      });
      searchBox?.addEventListener("keydown", (e) => {
        if (["ArrowDown", "ArrowUp", "Enter", "Escape"].includes(e.key) || e.metaKey || e.ctrlKey) {
          const result = state.handlePickerKeyDown(e);
          if (result === "handled") {
            e.preventDefault();
            e.stopPropagation();
          }
        } else {
          e.stopPropagation();
        }
      });
      const caret = Math.min(savedCaret, searchBox?.value.length ?? 0);
      searchBox?.focus({ preventScroll: true });
      searchBox?.setSelectionRange(caret, caret);

      wrapper.querySelectorAll<HTMLButtonElement>(".mp-rail-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const section = btn.dataset.section;
          if (section) state.setBrowsedSection(section);
        });
      });

      positionSidebarIndicator(menuWasOpen);
      menuWasOpen = true;

      wrapper.querySelectorAll<HTMLElement>(".mp-model-item").forEach((item) => {
        item.addEventListener("mouseenter", () => {
          const index = Number(item.dataset.index);
          if (Number.isNaN(index)) return;
          state.setHighlightedIndex(index, { silent: true });
          wrapper.querySelectorAll(".mp-model-item").forEach((row) => {
            row.classList.toggle("highlighted", row === item);
          });
        });
        item.addEventListener("click", (e) => {
          e.stopPropagation();
          const modelId = item.dataset.modelId;
          const provider = item.dataset.provider;
          if (modelId && provider) {
            state.setModel(modelId, provider);
            state.setOpen(false);
          }
        });
      });

      wrapper.querySelectorAll<HTMLButtonElement>(".mp-star-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const provider = btn.dataset.starProvider;
          const modelId = btn.dataset.starModel;
          if (provider && modelId) state.toggleFavorite(provider, modelId);
        });
      });
    } else {
      menuWasOpen = false;
    }
  }

  const onDocumentClick = (e: MouseEvent) => {
    if (state.isMenuOpen() && !wrapper.contains(e.target as Node)) {
      state.setOpen(false);
    }
  };

  const onDocumentKeyDown = (e: KeyboardEvent) => {
    if (!state.isMenuOpen()) return;
    const isMacPlatform = /mac/i.test(navigator.platform || navigator.userAgent);
    const modHeld = isMacPlatform ? e.metaKey : e.ctrlKey;
    state.setJumpHintsVisible(modHeld && !e.altKey && !e.shiftKey);

    if (e.target instanceof HTMLInputElement) return;
    const result = state.handlePickerKeyDown(e);
    if (result === "handled") {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const onDocumentKeyUp = () => {
    if (!state.isMenuOpen()) return;
    state.setJumpHintsVisible(false);
  };

  let previousOverflow = "";
  const onOpenLock = () => {
    if (state.isMenuOpen()) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = previousOverflow;
    }
  };

  document.addEventListener("click", onDocumentClick);
  document.addEventListener("keydown", onDocumentKeyDown, true);
  document.addEventListener("keyup", onDocumentKeyUp, true);

  const unsubscribe = state.subscribe(() => {
    onOpenLock();
    render();
  });
  render();
  container.appendChild(wrapper);

  return {
    state,
    destroy: () => {
      unsubscribe();
      document.removeEventListener("click", onDocumentClick);
      document.removeEventListener("keydown", onDocumentKeyDown, true);
      document.removeEventListener("keyup", onDocumentKeyUp, true);
      document.body.style.overflow = previousOverflow;
      wrapper.remove();
    },
  };
}
