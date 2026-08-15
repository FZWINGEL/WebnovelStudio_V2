import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getProviderOptionCurrentValue } from "../../core/providers/optionSelections.js";
import { ModelPickerState } from "./modelPickerState.js";
import { nextPickerSurfaceLayer } from "./popoverStack.js";
import {
  applyClaudePromptEffortPrefix,
  buildTraitsTriggerDisplay,
  getSelectedTraits,
  placeTraitsPopover,
  shouldRenderTraitsControls,
} from "./traits.js";

const ULTRATHINK_PROMPT_PREFIX = "Ultrathink:\n";

export interface TraitsPickerReactProps {
  state: ModelPickerState;
  prompt?: string;
  onPromptChange?: (prompt: string) => void;
  allowPromptInjectedEffort?: boolean;
}

export function TraitsPickerReact({
  state,
  prompt = "",
  onPromptChange,
  allowPromptInjectedEffort = true,
}: TraitsPickerReactProps) {
  const [, setTick] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [surfaceLayer, setSurfaceLayer] = useState<number>();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const descriptors = state.getResolvedDescriptors();

  useEffect(() => state.subscribe(() => setTick((value) => value + 1)), [state]);

  useLayoutEffect(() => {
    if (!isOpen || !popoverRef.current || !triggerRef.current) return;
    placeTraitsPopover(popoverRef.current, triggerRef.current);
  }, [isOpen, descriptors]);

  useEffect(() => {
    if (isOpen) setSurfaceLayer(nextPickerSurfaceLayer());
  }, [isOpen]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (isOpen && containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [isOpen]);

  if (!shouldRenderTraitsControls(descriptors)) return null;

  const selected = getSelectedTraits({
    provider: state.getSelectedProvider(),
    descriptors,
    prompt,
    allowPromptInjectedEffort,
  });
  const display = buildTraitsTriggerDisplay({
    provider: state.getSelectedProvider(),
    descriptors: selected.descriptors,
    primarySelectDescriptorId: selected.primarySelectDescriptor?.id ?? null,
    ultrathinkPromptControlled: selected.ultrathinkPromptControlled,
  });
  const isCodexStyle = state.getSelectedProvider() === "codex";

  const pick = (id: string, value: string | boolean) => {
    const descriptor = selected.descriptors.find((item) => item.id === id);
    if (descriptor?.type === "select" && typeof value === "string") {
      if (descriptor.promptInjectedValues?.includes(value)) {
        const nextPrompt =
          prompt.trim().length === 0 ? ULTRATHINK_PROMPT_PREFIX : applyClaudePromptEffortPrefix(prompt, "ultrathink");
        onPromptChange?.(nextPrompt);
        setIsOpen(false);
        return;
      }
      if (selected.ultrathinkInBodyText && id === selected.primarySelectDescriptor?.id) return;
      if (selected.ultrathinkPromptControlled && id === selected.primarySelectDescriptor?.id) {
        onPromptChange?.(prompt.replace(/^Ultrathink:\s*/i, ""));
      }
    }
    state.setOption(id, value);
    setIsOpen(false);
  };

  const bringToFront = () => setSurfaceLayer(nextPickerSurfaceLayer());

  return (
    <div
      className="tp-wrapper"
      ref={containerRef}
      data-traits-picker="true"
      style={surfaceLayer != null ? { zIndex: surfaceLayer } : undefined}
      onPointerDown={bringToFront}
    >
      <button
        ref={triggerRef}
        type="button"
        className={`tp-trigger ${isCodexStyle ? "tp-trigger-codex" : ""}`}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((open) => !open);
        }}
      >
        <span className="tp-trigger-body">
          {display.showFastModeIcon ? (
            <span className="tp-zap" title="Fast mode on">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M13 2 4 14h7l-1 8 10-14h-7l0-6z" />
              </svg>
            </span>
          ) : null}
          <span className="tp-trigger-label" title={display.label}>
            {display.label}
          </span>
        </span>
        <span className="tp-trigger-chevron" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </span>
      </button>
      {isOpen ? (
        <div ref={popoverRef} className="tp-popover" role="menu" data-traits-picker-content="true">
          {selected.selectDescriptors.map((descriptor, index) => {
            const selectedValue =
              selected.ultrathinkPromptControlled && descriptor.id === selected.primarySelectDescriptor?.id
                ? "ultrathink"
                : String(getProviderOptionCurrentValue(descriptor) ?? "");
            const locked = selected.ultrathinkInBodyText && descriptor.id === selected.primarySelectDescriptor?.id;
            return (
              <div key={descriptor.id}>
                {index > 0 ? <div className="tp-divider" /> : null}
                <div className="tp-group">
                  <div className="tp-group-label">{descriptor.label}</div>
                  {locked ? (
                    <div className="tp-hint">Your prompt contains &quot;ultrathink&quot; in the text. Remove it to change this option.</div>
                  ) : null}
                  {descriptor.options.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className={`tp-item ${option.id === selectedValue ? "selected" : ""}`}
                      disabled={locked}
                      onClick={(e) => {
                        e.stopPropagation();
                        pick(descriptor.id, option.id);
                      }}
                    >
                      <span className="tp-item-copy">
                        <span className="tp-item-label">
                          {option.label}
                          {option.isDefault ? <span className="tp-default">Default</span> : null}
                        </span>
                        {option.description ? <span className="tp-item-desc">{option.description}</span> : null}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
          {selected.booleanDescriptors.map((descriptor, index) => {
            const selectedValue = descriptor.currentValue === true ? "on" : "off";
            return (
              <div key={descriptor.id}>
                {index > 0 || selected.selectDescriptors.length > 0 ? <div className="tp-divider" /> : null}
                <div className="tp-group">
                  <div className="tp-group-label">{descriptor.label}</div>
                  {(["on", "off"] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={`tp-item ${selectedValue === value ? "selected" : ""}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        pick(descriptor.id, value === "on");
                      }}
                    >
                      <span className="tp-item-copy">
                        <span className="tp-item-label">{value === "on" ? "On" : "Off"}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
