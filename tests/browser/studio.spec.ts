import { expect, test } from "@playwright/test";

const projectId = "browser-project";
const chapterId = "browser-chapter";
const deskUrl = "/chapter-desk?projectId=" + projectId + "&chapterId=" + chapterId;

test.describe("studio browser regressions", () => {
  test("loads the isolated mock studio and preserves prose when evidence toggles", async ({ page }) => {
    await page.goto(deskUrl);
    await expect(page.getByRole("heading", { name: "Browser Chapter" })).toBeVisible();
    await page.locator("[data-phase=write]").click();
    const prose = page.locator("#cd-prose");
    await prose.fill("Typed prose survives a pane toggle.");
    await page.locator("button[data-chrome=evidence]").click();
    await expect(prose).toHaveValue("Typed prose survives a pane toggle.");
    await expect(page.locator("[data-save-status]")).toHaveText("Saved", { timeout: 5_000 });
    await page.reload();
    await page.locator("[data-phase=write]").click();
    await expect(page.locator("#cd-prose")).toHaveValue("Typed prose survives a pane toggle.");
  });

  test("does not commit a plan when the latest working-plan save fails", async ({ page }) => {
    let commitRequests = 0;
    await page.route(`**/api/chapters/${chapterId}/working-plan`, async (route) => {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ success: false, error: "Working plan save failed" }) });
    });
    await page.route(`**/api/chapters/${chapterId}/plan/commit`, async (route) => {
      commitRequests += 1;
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ success: false, error: "Commit should not run" }) });
    });
    await page.goto(deskUrl);
    await expect(page.locator("[data-option-id]").first()).toBeVisible();
    await page.locator("[data-option-id]").first().click();
    await page.locator('[data-action="commit-plan"]').last().click();
    await expect(page.locator(".cd-error")).toContainText("Working plan save failed");
    expect(commitRequests).toBe(0);
  });

  test("preserves the selected plan and hand edits across a delayed refresh and commit", async ({ page }) => {
    const plans: Array<Record<string, unknown>> = [];
    const commits: Array<Record<string, unknown>> = [];
    page.on("request", (request) => {
      if (request.method() !== "PUT" && request.method() !== "POST") return;
      const url = request.url();
      try {
        const body = JSON.parse(request.postData() || "{}");
        if (url.endsWith("/working-plan")) plans.push(body);
        if (url.endsWith("/plan/commit")) commits.push(body);
      } catch {
        // Ignore requests without JSON bodies.
      }
    });
    await page.addInitScript(() => {
      localStorage.setItem("wsv2.provider", "mock");
      localStorage.setItem("wsv2.modelName", "mock-gpt4");
    });
    await page.goto(deskUrl);
    const firstOption = page.locator("[data-option-id]").first();
    await expect(firstOption).toBeVisible();
    const originalOptionId = await firstOption.getAttribute("data-option-id");
    let releaseRefresh!: () => void;
    const refreshReleased = new Promise<void>((resolve) => { releaseRefresh = resolve; });
    let snapshotCaptured!: () => void;
    const refreshCaptured = new Promise<void>((resolve) => { snapshotCaptured = resolve; });
    await page.route(`**/api/chapters/${chapterId}/desk`, async (route) => {
      // Capture the server snapshot before the author edits, then deliver it late.
      const response = await route.fetch();
      snapshotCaptured();
      await refreshReleased;
      await route.fulfill({ response });
    }, { times: 1 });
    await page.locator('[data-action="generate-plan"]').click();
    await refreshCaptured;
    await firstOption.click();
    await page.locator("[data-beat-field=instruction]").first().fill("Author hand edit survives commit.");
    releaseRefresh();
    await expect(firstOption).not.toHaveAttribute("data-option-id", originalOptionId!);
    await expect(page.locator("[data-beat-field=instruction]").first()).toHaveValue("Author hand edit survives commit.");
    const committed = page.waitForResponse((response) => response.url().endsWith("/plan/commit") && response.request().method() === "POST");
    await page.locator('[data-action="commit-plan"]').last().click();
    expect((await committed).ok()).toBeTruthy();
    const persistedResponse = await page.request.get(`/api/chapters/${chapterId}`);
    expect(persistedResponse.ok()).toBeTruthy();
    const persistedJson = await persistedResponse.json() as {
      data?: {
        active_plan_revision_id?: string | null;
        working_plan_json?: Record<string, unknown> | null;
        plan_revisions?: Array<{ id: string; payload?: Record<string, unknown> }>;
      };
    };
    const persistedChapter = persistedJson.data;
    expect(persistedChapter?.active_plan_revision_id).toEqual(expect.any(String));
    const persistedPlan = persistedChapter?.working_plan_json;
    expect(persistedPlan).toMatchObject({
      sourceOptionId: originalOptionId,
      source_option_id: originalOptionId,
      title: expect.any(String),
      summary: expect.any(String),
      cliffhanger_hook: expect.any(String),
      active_canon_ids: expect.any(Array),
    });
    expect((persistedPlan?.beats as Array<Record<string, unknown>>)[0]).toMatchObject({ instruction: "Author hand edit survives commit." });
    const activeRevision = persistedChapter?.plan_revisions?.find((revision) => revision.id === persistedChapter.active_plan_revision_id);
    expect(activeRevision?.payload).toMatchObject({
      title: persistedPlan?.title,
      summary: persistedPlan?.summary,
      cliffhanger_hook: persistedPlan?.cliffhanger_hook,
    });
    expect((activeRevision?.payload?.beats as Array<Record<string, unknown>>)[0]).toMatchObject({ instruction: "Author hand edit survives commit." });
    const savedPlan = plans.at(-1)!;
    expect(savedPlan).toMatchObject({
      sourceOptionId: originalOptionId,
      source_option_id: originalOptionId,
      title: expect.any(String),
      summary: expect.any(String),
      cliffhanger_hook: expect.any(String),
      active_canon_ids: expect.any(Array),
    });
    expect((savedPlan.beats as Array<Record<string, unknown>>)[0]).toMatchObject({ instruction: "Author hand edit survives commit." });
    expect(commits.at(-1)).toMatchObject({ optionId: originalOptionId });
  });

  test("Stop targets the current first and second client run IDs", async ({ page }) => {
    const writeBodies: Array<Record<string, unknown>> = [];
    const stopUrls: string[] = [];
    const releases: Array<() => void> = [];
    await page.route("**/api/chapters/*/desk/write", async (route) => {
      writeBodies.push(JSON.parse(route.request().postData() || "{}"));
      await new Promise<void>((resolve) => releases.push(resolve));
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { draft: {}, run: { status: "cancelled" } } }) });
    });
    await page.route("**/api/runs/*/stop", async (route) => {
      stopUrls.push(route.request().url());
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { status: "cancelled" } }) });
    });
    await page.goto(deskUrl);
    await page.locator("[data-phase=write]").click();

    await page.getByRole("button", { name: "Write draft" }).click();
    await expect.poll(() => writeBodies.length).toBe(1);
    const firstRunId = String(writeBodies[0]!.runId);
    await page.locator('[data-action="stop"]').first().click();
    await expect.poll(() => stopUrls.length).toBe(1);
    expect(stopUrls[0]).toContain(`/runs/${firstRunId}/stop`);
    releases.shift()!();
    await page.locator("[data-phase=write]").click();
    await expect(page.getByRole("button", { name: "Write draft" })).toBeEnabled({ timeout: 5_000 });

    await page.getByRole("button", { name: "Write draft" }).click();
    await expect.poll(() => writeBodies.length).toBe(2);
    const secondRunId = String(writeBodies[1]!.runId);
    expect(secondRunId).not.toBe(firstRunId);
    await page.locator('[data-action="stop"]').first().click();
    await expect.poll(() => stopUrls.length).toBe(2);
    expect(stopUrls[1]).toContain(`/runs/${secondRunId}/stop`);
    releases.shift()!();
  });

  test("runs the mock chapter through L1, approval, settlement, summary, and Continue", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("wsv2.provider", "mock");
      localStorage.setItem("wsv2.modelName", "mock-gpt4");
    });
    await page.goto(deskUrl);
    await page.locator("[data-phase=plan]").click();
    if (await page.locator("[data-option-id]").count()) {
      await page.locator("[data-option-id]").first().click();
      await page.locator('[data-action="commit-plan"]').last().click();
    }
    await page.locator("[data-phase=write]").click();
    await page.getByRole("button", { name: "Write draft" }).click();
    await expect(page.locator("[data-phase=finalize]")).toHaveAttribute("aria-selected", "true", { timeout: 15_000 });

    await page.locator('[data-action="l1"]').last().click();
    await expect(page.locator('[data-action="approve"]').last()).toBeEnabled({ timeout: 10_000 });
    await page.locator('[data-action="approve"]').last().click();
    await expect(page.locator('[data-action="settle"]').last()).toBeEnabled({ timeout: 10_000 });
    await page.locator('[data-action="settle"]').last().click();
    await expect(page.locator('[data-decision="accepted"]')).toHaveCount(1, { timeout: 10_000 });
    await page.locator('[data-decision="accepted"]').click();

    await page.locator("#cd-summary").fill("Han Chen finds the living shard beneath the furnace district.");
    await page.locator('[data-action="summary"]').last().click();
    await expect(page.locator('[data-action="continue"]').last()).toBeEnabled({ timeout: 10_000 });
    await page.locator('[data-action="continue"]').last().click();
    await expect(page).toHaveURL(/\/chapter-desk\?projectId=browser-project&chapterId=/, { timeout: 10_000 });
  });
});
