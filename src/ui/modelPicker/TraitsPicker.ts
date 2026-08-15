import type { ProviderOptionDescriptor } from "../../core/providers/types.js";
import { getProviderOptionCurrentValue } from "../../core/providers/optionSelections.js";
import { ModelPickerState } from "./modelPickerState.js";
import { bringPickerSurfaceToFront } from "./popoverStack.js";
import {
  applyClaudePromptEffortPrefix,
  buildTraitsTriggerDisplay,
  getSelectedTraits,
  placeTraitsPopover,
  shouldRenderTraitsControls,
} from "./traits.js";

const ULTRATHINK_PROMPT_PREFIX = "Ultrathink:\n";
const CHEVRON_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>`;
const ZAP_ICON = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 10-14h-7l0-6z"></path></svg>`;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface TraitsPickerOptions {
  state: ModelPickerState;
  prompt?: () => string;
  onPromptChange?: (prompt: string) => void;
  allowPromptInjectedEffort?: boolean;
}

export function createTraitsPicker(
  container: HTMLElement,
  options: TraitsPickerOptions,
): { destroy: () => void } {
  const wrapper = document.createElement("div");
  wrapper.className = "tp-wrapper";
  wrapper.dataset.traitsPicker = "true";
  wrapper.addEventListener("pointerdown", () => bringPickerSurfaceToFront(wrapper));
  let isOpen = false;
  const allowPromptInjectedEffort = options.allowPromptInjectedEffort ?? true;

  function promptText(): string {
    return options.prompt?.() ?? "";
  }

  function render(): void {
    const descriptors = options.state.getResolvedDescriptors();
    if (!shouldRenderTraitsControls(descriptors)) {
      wrapper.innerHTML = "";
      wrapper.hidden = true;
      isOpen = false;
      return;
    }
    wrapper.hidden = false;
    const selected = getSelectedTraits({
      provider: options.state.getSelectedProvider(),
      descriptors,
      prompt: promptText(),
      allowPromptInjectedEffort,
    });
    const display = buildTraitsTriggerDisplay({
      provider: options.state.getSelectedProvider(),
      descriptors: selected.descriptors,
      primarySelectDescriptorId: selected.primarySelectDescriptor?.id ?? null,
      ultrathinkPromptControlled: selected.ultrathinkPromptControlled,
    });
    const isCodexStyle = options.state.getSelectedProvider() === "codex";

    wrapper.innerHTML = `
      <button type="button" class="tp-trigger ${isCodexStyle ? "tp-trigger-codex" : ""}" id="tp-trigger-btn" aria-expanded="${isOpen}" aria-haspopup="menu">
        <span class="tp-trigger-body">
          ${display.showFastModeIcon ? `<span class="tp-zap" title="Fast mode on">${ZAP_ICON}</span>` : ""}
          <span class="tp-trigger-label" title="${escapeHtml(display.label)}">${escapeHtml(display.label)}</span>
        </span>
        <span class="tp-trigger-chevron" aria-hidden="true">${CHEVRON_ICON}</span>
      </button>
      ${
        isOpen
          ? `<div class="tp-popover" role="menu" data-traits-picker-content="true">${renderMenu(selected.descriptors, selected)}</div>`
          : ""
      }
    `;

    wrapper.querySelector("#tp-trigger-btn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      isOpen = !isOpen;
      if (isOpen) bringPickerSurfaceToFront(wrapper);
      render();
    });

    wrapper.querySelectorAll<HTMLButtonElement>("[data-tp-option]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = btn.dataset.tpId;
        const type = btn.dataset.tpType;
        const value = btn.dataset.tpValue;
        if (!id || !type || value === undefined) return;
        handlePick(
          id,
          type === "boolean" ? value === "on" : value,
          selected.descriptors,
          selected.primarySelectDescriptor,
        );
        isOpen = false;
        render();
      });
    });

    const popover = wrapper.querySelector(".tp-popover") as HTMLElement | null;
    const trigger = wrapper.querySelector("#tp-trigger-btn") as HTMLElement | null;
    if (popover && trigger) placeTraitsPopover(popover, trigger);
  }

  function handlePick(
    id: string,
    value: string | boolean,
    descriptors: ReadonlyArray<ProviderOptionDescriptor>,
    primary: ProviderOptionDescriptor | null,
  ): void {
    const descriptor = descriptors.find((item) => item.id === id);
    if (!descriptor) return;
    if (descriptor.type === "select" && typeof value === "string") {
      if (descriptor.promptInjectedValues?.includes(value)) {
        const nextPrompt =
          promptText().trim().length === 0
            ? ULTRATHINK_PROMPT_PREFIX
            : applyClaudePromptEffortPrefix(promptText(), "ultrathink");
        options.onPromptChange?.(nextPrompt);
        return;
      }
      if (isClaudeUltrathinkLocked(primary, id) && /\bultrathink\b/i.test(promptText().replace(/^Ultrathink:\s*/i, ""))) {
        return;
      }
      if (
        allowPromptInjectedEffort &&
        (primary?.type === "select" ? (primary.promptInjectedValues?.length ?? 0) > 0 : false) &&
        /\bultrathink\b/i.test(promptText()) &&
        id === primary?.id
      ) {
        options.onPromptChange?.(promptText().replace(/^Ultrathink:\s*/i, ""));
      }
    }
    options.state.setOption(id, value);
  }

  function isClaudeUltrathinkLocked(primary: ProviderOptionDescriptor | null, id: string): boolean {
    return Boolean(primary && id === primary.id && primary.type === "select" && (primary.promptInjectedValues?.length ?? 0) > 0);
  }

  function renderMenu(
    descriptors: ReadonlyArray<ProviderOptionDescriptor>,
    selected: ReturnType<typeof getSelectedTraits>,
  ): string {
    const sections: string[] = [];
    selected.selectDescriptors.forEach((descriptor, index) => {
      const selectedValue =
        selected.ultrathinkPromptControlled && descriptor.id === selected.primarySelectDescriptor?.id
          ? "ultrathink"
          : String(getProviderOptionCurrentValue(descriptor) ?? "");
      const locked =
        selected.ultrathinkInBodyText && descriptor.id === selected.primarySelectDescriptor?.id;
      sections.push(`
        ${index > 0 ? `<div class="tp-divider"></div>` : ""}
        <div class="tp-group">
          <div class="tp-group-label">${escapeHtml(descriptor.label)}</div>
          ${
            locked
              ? `<div class="tp-hint">Your prompt contains "ultrathink" in the text. Remove it to change this option.</div>`
              : ""
          }
          ${descriptor.options
            .map((option) => {
              const isSelected = option.id === selectedValue;
              return `
                <button type="button" class="tp-item ${isSelected ? "selected" : ""}" data-tp-option="true" data-tp-id="${escapeHtml(descriptor.id)}" data-tp-type="select" data-tp-value="${escapeHtml(option.id)}" ${locked ? "disabled" : ""}>
                  <span class="tp-item-copy">
                    <span class="tp-item-label">${escapeHtml(option.label)}${option.isDefault ? ` <span class="tp-default">Default</span>` : ""}</span>
                    ${option.description ? `<span class="tp-item-desc">${escapeHtml(option.description)}</span>` : ""}
                  </span>
                </button>
              `;
            })
            .join("")}
        </div>
      `);
    });

    selected.booleanDescriptors.forEach((descriptor, index) => {
      const selectedValue = descriptor.currentValue === true ? "on" : "off";
      sections.push(`
        ${index > 0 || selected.selectDescriptors.length > 0 ? `<div class="tp-divider"></div>` : ""}
        <div class="tp-group">
          <div class="tp-group-label">${escapeHtml(descriptor.label)}</div>
          ${(["on", "off"] as const)
            .map(
              (value) => `
                <button type="button" class="tp-item ${selectedValue === value ? "selected" : ""}" data-tp-option="true" data-tp-id="${escapeHtml(descriptor.id)}" data-tp-type="boolean" data-tp-value="${value}">
                  <span class="tp-item-copy"><span class="tp-item-label">${value === "on" ? "On" : "Off"}</span></span>
                </button>
              `,
            )
            .join("")}
        </div>
      `);
    });

    return sections.join("");
  }

  const onDocumentClick = (e: MouseEvent) => {
    if (isOpen && !wrapper.contains(e.target as Node)) {
      isOpen = false;
      render();
    }
  };
  const onDocumentKeyDown = (e: KeyboardEvent) => {
    if (!isOpen) return;
    if (e.key === "Escape") {
      isOpen = false;
      render();
    }
  };

  document.addEventListener("click", onDocumentClick);
  document.addEventListener("keydown", onDocumentKeyDown, true);
  const unsubscribe = options.state.subscribe(() => render());
  render();
  container.appendChild(wrapper);

  return {
    destroy: () => {
      unsubscribe();
      document.removeEventListener("click", onDocumentClick);
      document.removeEventListener("keydown", onDocumentKeyDown, true);
      wrapper.remove();
    },
  };
}
