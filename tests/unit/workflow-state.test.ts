import { describe, expect, it } from "vitest";
import { primaryDeskAction } from "../../src/core/chapter/workflow-state.service.js";
import type { WorkflowState } from "../../src/core/models/workflow.types.js";

function state(partial: Partial<WorkflowState>): WorkflowState {
  return {
    generation: "idle",
    plan: "missing",
    draft: "none",
    audit: "required",
    settlement: "not_started",
    continuity: "clean",
    debtCount: 0,
    reasons: [],
    ...partial,
  };
}

describe("primaryDeskAction", () => {
  it("follows Commit plan → Generate draft → Run L1 → Approve → Settle → Continue", () => {
    expect(primaryDeskAction(state({ plan: "missing" })).label).toBe("Commit plan");
    expect(primaryDeskAction(state({ plan: "committed", draft: "none" })).label).toBe("Generate draft");
    expect(primaryDeskAction(state({ plan: "committed", draft: "candidate", audit: "required" })).label).toBe("Run L1");
    expect(primaryDeskAction(state({ plan: "committed", draft: "candidate", audit: "passed" })).label).toBe("Approve");
    expect(primaryDeskAction(state({ plan: "committed", draft: "approved", settlement: "pending" })).label).toBe("Settle");
    expect(primaryDeskAction(state({ plan: "committed", draft: "approved", settlement: "complete" })).label).toBe("Continue");
  });

  it("keeps Continue as primary after a settled chapter even if the plan facet is missing", () => {
    expect(primaryDeskAction(state({
      plan: "missing",
      draft: "approved",
      audit: "stale",
      settlement: "complete",
    })).label).toBe("Continue");
  });
});
