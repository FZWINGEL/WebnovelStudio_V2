import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getProviderMeta } from "./modelPickerMeta.js";
import { ModelPickerState, type ModelPickerSelection } from "./modelPickerState.js";
import { nextPickerSurfaceLayer } from "./popoverStack.js";
import { providerIconSvg, shortModelName } from "./providerIcons.js";
import type { ProviderOptionSelection } from "../../core/providers/types.js";

export interface ModelPickerReactProps {
  apiBaseUrl?: string;
  initialProvider?: string;
  initialModel?: string;
  initialOptions?: ProviderOptionSelection[];
  onChange?: (selection: ModelPickerSelection) => void;
  className?: string;
}

function ProviderGlyph({ providerId, sizeClass }: { providerId: string; sizeClass: string }) {
  return (
    <span
      className={`mp-brand-wrap ${sizeClass}`}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: providerIconSvg(providerId) }}
    />
  );
}

function StarIcon({ filled = false }: { filled?: boolean }) {
  return (
    <svg
      className={filled ? "mp-rail-star" : undefined}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.2 18.18 21.02 12 17.77 5.82 21.02 7 14.2 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

export function ModelPickerReact({
  apiBaseUrl = "",
  initialProvider = "codex",
  initialModel = "gpt-5.6-luna",
  initialOptions,
  onChange,
  className = "",
}: ModelPickerReactProps) {
  const [state] = useState(
    () =>
      new ModelPickerState({
        apiBaseUrl,
        initialProvider,
        initialModel,
        initialOptions,
        onChange,
      }),
  );

  const [, setTick] = useState(0);
  const [surfaceLayer, setSurfaceLayer] = useState<number>();
  const containerRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLDivElement>(null);
  const [indicatorTop, setIndicatorTop] = useState<number | null>(null);
  const skipIndicatorTransition = useRef(true);
  const searchRef = useRef<HTMLInputElement>(null);
  const isMac =
    typeof navigator !== "undefined" && /mac/i.test(navigator.platform || navigator.userAgent);

  const selectedProvider = state.getSelectedProvider();
  const selectedModel = state.getSelectedModel();
  const isOpen = state.isMenuOpen();
  const providers = state.getProviders();
  const filteredModels = state.getFilteredModels();
  const browsed = state.getBrowsedSection();
  const highlighted = state.getHighlightedIndex();
  const showSidebar = state.showSidebar();

  useEffect(() => {
    return state.subscribe(() => setTick((t) => t + 1));
  }, [state]);

  useLayoutEffect(() => {
    if (!isOpen || !showSidebar) {
      skipIndicatorTransition.current = true;
      setIndicatorTop(null);
      return;
    }
    const selected = railRef.current?.querySelector<HTMLElement>(
      `[data-model-picker-provider="${CSS.escape(String(browsed))}"]`,
    );
    if (!selected) return;
    const nextTop = selected.offsetTop + selected.offsetHeight / 2 - 10;
    const indicator = indicatorRef.current;
    if (skipIndicatorTransition.current && indicator) {
      indicator.style.transition = "none";
      indicator.style.top = `${nextTop}px`;
      indicator.style.opacity = "1";
      void indicator.getBoundingClientRect();
      indicator.style.transition = "";
      skipIndicatorTransition.current = false;
    }
    setIndicatorTop(nextTop);
  }, [browsed, isOpen, providers.length, showSidebar]);

  useEffect(() => {
    if (state.isMenuOpen()) {
      searchRef.current?.focus({ preventScroll: true });
    }
  }, [state, state.isMenuOpen(), state.getBrowsedSection(), state.isSearching()]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (state.isMenuOpen() && containerRef.current && !containerRef.current.contains(e.target as Node)) {
        state.setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!state.isMenuOpen()) return;
      const modHeld = isMac ? e.metaKey : e.ctrlKey;
      state.setJumpHintsVisible(modHeld && !e.altKey && !e.shiftKey);
      if (e.target instanceof HTMLInputElement) return;
      if (state.handlePickerKeyDown(e) === "handled") {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const handleKeyUp = () => {
      if (state.isMenuOpen()) state.setJumpHintsVisible(false);
    };

    document.addEventListener("click", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("keyup", handleKeyUp, true);
    return () => {
      document.removeEventListener("click", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("keyup", handleKeyUp, true);
    };
  }, [isMac, state]);

  const bringToFront = () => setSurfaceLayer(nextPickerSurfaceLayer());

  return (
    <div
      className={`mp-wrapper ${className}`}
      ref={containerRef}
      data-model-picker="true"
      style={surfaceLayer != null ? { zIndex: surfaceLayer } : undefined}
      onPointerDown={bringToFront}
    >
      <button
        type="button"
        className="mp-trigger"
        onClick={(e) => {
          e.stopPropagation();
          state.toggleOpen();
          if (state.isMenuOpen()) bringToFront();
        }}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        data-chat-provider-model-picker="true"
      >
        <span className="mp-trigger-body">
          <ProviderGlyph providerId={selectedProvider} sizeClass="mp-icon-md" />
          <span className="mp-trigger-label" title={state.getTriggerLabel()}>
            {state.getTriggerLabel()}
          </span>
        </span>
        <span className="mp-trigger-chevron" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </span>
      </button>

      {isOpen && (
        <div className="mp-popover" role="dialog" data-model-picker-content="true">
          {showSidebar && (
            <div className="mp-sidebar" data-model-picker-sidebar="true">
              <div className="mp-sidebar-rail" ref={railRef}>
                <div
                  ref={indicatorRef}
                  className="mp-sidebar-indicator"
                  data-model-picker-selected-indicator="true"
                  style={
                    indicatorTop === null
                      ? undefined
                      : { top: `${indicatorTop}px`, opacity: 1 }
                  }
                />
                <div className="mp-rail-item" data-model-picker-provider="favorites">
                  <button
                    type="button"
                    className={`mp-rail-btn ${browsed === "favorites" ? "active" : ""}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      state.setBrowsedSection("favorites");
                    }}
                    aria-label="Favorites"
                    title="Favorites"
                  >
                    <StarIcon filled />
                  </button>
                </div>
                <div className="mp-rail-divider" aria-hidden="true" />
                {providers.map((p) => {
                  const info = getProviderMeta(p);
                  return (
                    <div key={p} className="mp-rail-item" data-model-picker-provider={p}>
                      <button
                        type="button"
                        className={`mp-rail-btn ${p === browsed ? "active" : ""}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          state.setBrowsedSection(p);
                        }}
                        aria-label={info.name}
                        title={info.name}
                      >
                        <ProviderGlyph providerId={p} sizeClass="mp-icon-lg" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mp-main">
            <div className="mp-popover-header">
              <div className="mp-search-shell">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  ref={searchRef}
                  type="text"
                  className="mp-search-input"
                  placeholder="Search models..."
                  value={state.getSearchQuery()}
                  onChange={(e) => state.setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (state.handlePickerKeyDown(e.nativeEvent) === "handled") {
                      e.preventDefault();
                      e.stopPropagation();
                    } else {
                      e.stopPropagation();
                    }
                  }}
                  autoFocus
                />
              </div>
            </div>

            <div className="mp-model-list-pane">
              {filteredModels.length === 0 ? (
                <div className="mp-empty">
                  {browsed === "favorites" && !state.isSearching()
                    ? "No favorite models yet. Star a model to pin it here."
                    : "No models found"}
                </div>
              ) : (
                filteredModels.map((item, index) => {
                  const info = getProviderMeta(item.provider);
                  const selected = item.provider === selectedProvider && item.model.id === selectedModel;
                  const fav = state.isFavorite(item.provider, item.model.id);
                  const jump = state.getJumpLabel(index, isMac);
                  return (
                    <div
                      key={`${item.provider}:${item.model.id}`}
                      className={`mp-model-item ${selected ? "selected" : ""} ${index === highlighted ? "highlighted" : ""}`}
                      onMouseEnter={() => state.setHighlightedIndex(index)}
                      onClick={(e) => {
                        e.stopPropagation();
                        state.setModel(item.model.id, item.provider);
                        state.setOpen(false);
                      }}
                    >
                      <div className="mp-model-copy">
                        <div className="mp-model-name">{shortModelName(item.model.name)}</div>
                        <div className="mp-model-provider">
                          <ProviderGlyph providerId={item.provider} sizeClass="mp-icon-sm" />
                          <span>{info.name}</span>
                        </div>
                      </div>
                      <div className="mp-model-actions">
                        {jump ? <kbd className="mp-jump">{jump}</kbd> : null}
                        <button
                          type="button"
                          className={`mp-star-btn ${fav ? "is-favorite" : ""}`}
                          aria-label={fav ? "Remove from favorites" : "Add to favorites"}
                          title={fav ? "Remove from favorites" : "Add to favorites"}
                          onClick={(e) => {
                            e.stopPropagation();
                            state.toggleFavorite(item.provider, item.model.id);
                          }}
                        >
                          <StarIcon />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
