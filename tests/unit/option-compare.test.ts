import { describe, it, expect } from "vitest";
import { createMemoryWorkflow } from "../helpers/workflow-fixture.js";
import { OptionService } from "../../src/core/option/option.service.js";
import { payloadFields } from "../../src/ui/storySetup/optionDisplay.js";

describe("option field comparison and merge preview", () => {
  it("compares payload fields and attributes merge contributions", () => {
    const fx = createMemoryWorkflow();
    const project = fx.repos.projects.createProject({ title: "Compare", slug: `compare-${Date.now()}` });
    const [left, right] = fx.repos.options.saveOptions(project.id, "premise", [
      { title: "Cauldron path", summary: "Alchemy", payload: { hook: "stolen lid", tone: "grim", empty: "" } },
      { title: "Sword path", summary: "Duel", payload: { hook: "rival sect", tone: "", setting: "Azure Peak" } },
    ]);
    const options = new OptionService(fx.repos);
    const rows = options.compare(left.id, right.id);
    expect(rows.find((row) => row.field === "hook")?.equal).toBe(false);
    expect(rows.find((row) => row.field === "setting")?.right).toBe("Azure Peak");

    const preview = options.mergePreview([left.id, right.id]);
    expect(preview.merged.hook).toBe("stolen lid");
    expect(preview.contributedBy.hook).toBe(left.id);
    expect(preview.merged.setting).toBe("Azure Peak");
    expect(preview.contributedBy.setting).toBe(right.id);
    expect(payloadFields(preview.merged).some((field) => field.field === "setting")).toBe(true);
    fx.close();
  });
});
