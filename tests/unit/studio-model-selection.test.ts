import { describe, expect, it } from "vitest";
import {
  STUDIO_DEFAULT_MODEL,
  STUDIO_DEFAULT_PROVIDER,
  loadStudioModelSelection,
  persistStudioModelSelection,
  toGenerationRequestBody,
} from "../../src/ui/studio/studioModelSelection.js";
import { STANDARD_CODEX_MODEL } from "../../src/core/providers/modelCatalog.js";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
  };
}

describe("studio model selection", () => {
  it("defaults to Codex Luna instead of the mock gpt-4 engine", () => {
    const selection = loadStudioModelSelection(memoryStorage());
    expect(STUDIO_DEFAULT_PROVIDER).toBe("codex");
    expect(STUDIO_DEFAULT_MODEL).toBe(STANDARD_CODEX_MODEL);
    expect(selection.provider).toBe("codex");
    expect(selection.model).toBe("gpt-5.6-luna");
  });

  it("treats a legacy mock-gpt4 model with no stored provider as unset", () => {
    const selection = loadStudioModelSelection(memoryStorage({ "wsv2.modelName": "mock-gpt4" }));
    expect(selection.provider).toBe("codex");
    expect(selection.model).toBe("gpt-5.6-luna");
  });

  it("keeps an explicit mock selection", () => {
    const storage = memoryStorage();
    persistStudioModelSelection(
      { provider: "mock", model: "mock-gpt4", options: [] },
      storage,
    );
    const selection = loadStudioModelSelection(storage);
    expect(selection.provider).toBe("mock");
    expect(selection.model).toBe("mock-gpt4");
  });

  it("puts provider, model, and traits on desk generate bodies", () => {
    const body = toGenerationRequestBody({
      provider: "codex",
      model: "gpt-5.6-luna",
      options: [
        { id: "reasoningEffort", value: "max" },
        { id: "serviceTier", value: "flex" },
      ],
      reasoningEffort: "max",
    });
    expect(body).toEqual({
      provider: "codex",
      model: "gpt-5.6-luna",
      modelName: "gpt-5.6-luna",
      reasoningEffort: "max",
      optionSelections: [
        { id: "reasoningEffort", value: "max" },
        { id: "serviceTier", value: "flex" },
      ],
    });
  });
});
