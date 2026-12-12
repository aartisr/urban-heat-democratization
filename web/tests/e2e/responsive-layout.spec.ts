import { expect, test } from "@playwright/test";

const responsiveRoutes = [
  "/", "/modes", "/cities", "/cities/boston", "/cities/new-york-city",
  "/cities/chicago", "/cities/los-angeles", "/cities/houston",
  "/scenarios?cityId=boston", "/exports", "/runs",
  "/runs/responsive-contract-probe", "/robustness", "/mitigation-lab",
  "/address-plan", "/contact", "/solution-suite",
] as const;

test.describe("all-screen responsive contract", () => {
  // Render one route at a time per device. Parallel high-DPI canvases can
  // exhaust a CI worker's GPU process and create false page-hang failures.
  test.describe.configure({ mode: "serial" });

  for (const route of responsiveRoutes) {
    test(`keeps ${route} inside the viewport`, async ({ page }) => {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await expect(page.locator("#root")).toBeVisible();
      await expect(page.locator(".app-shell")).toBeVisible();

      const metrics = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        documentWidth: document.documentElement.scrollWidth,
        bodyWidth: document.body.scrollWidth,
      }));

      expect(metrics.documentWidth, `${route} document overflow`).toBeLessThanOrEqual(metrics.viewport + 1);
      expect(metrics.bodyWidth, `${route} body overflow`).toBeLessThanOrEqual(metrics.viewport + 1);
    });
  }

  test("keeps shared navigation operable without overlap", async ({ page }) => {
    await page.goto("/modes", { waitUntil: "domcontentloaded" });
    const shell = page.locator(".app-shell");
    const box = await shell.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);

    if (page.viewportSize()!.width <= 720) {
      await expect(page.locator(".app-mobile-nav")).toBeVisible();
      await expect(page.locator(".app-sidebar > .app-nav")).toBeHidden();
    }

    const journeyLinks = page.locator(".guided-journey-step a");
    for (let index = 0; index < await journeyLinks.count(); index += 1) {
      const linkBox = await journeyLinks.nth(index).boundingBox();
      expect.soft(linkBox?.height ?? 0, `journey target ${index + 1}`).toBeGreaterThanOrEqual(44);
    }
  });

  test("keeps the focused atlas visible and its mobile HUD separated", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) > 720, "Mobile atlas contract");

    await page.goto("/cities/boston?view=explore#city-atlas", { waitUntil: "domcontentloaded" });
    const atlas = page.locator("#city-atlas");
    await expect(atlas).toBeVisible();
    await expect(page.locator(".maplibre-stage")).toBeVisible({ timeout: 30_000 });

    const actionLens = page.getByRole("button", { name: "What could improve it?" }).first();
    await expect(actionLens).toBeVisible();
    await expect(actionLens).toBeEnabled();
    await actionLens.click();

    const focusedMap = page.locator(".map-card-fullpage");
    await expect(focusedMap).toBeVisible();
    const viewport = page.viewportSize()!;
    const mapBox = await focusedMap.locator(".map-stage-fullpage").boundingBox();
    expect(mapBox).not.toBeNull();
    expect(mapBox!.width).toBeGreaterThanOrEqual(viewport.width - 2);
    expect(mapBox!.height).toBeGreaterThan(220);

    const headerControls = focusedMap.locator(".map-fullpage-header-actions > *");
    for (let index = 0; index < await headerControls.count(); index += 1) {
      const controlBox = await headerControls.nth(index).boundingBox();
      expect.soft(controlBox?.height ?? 0, `focused map control ${index + 1}`).toBeGreaterThanOrEqual(44);
      expect.soft((controlBox?.x ?? -1) + (controlBox?.width ?? 0), `focused map control ${index + 1} right edge`).toBeLessThanOrEqual(viewport.width + 1);
    }

    const actionBrief = focusedMap.locator(".map-action-brief");
    const readingGuide = focusedMap.locator(".map-unit-guide");
    if (await actionBrief.isVisible() && await readingGuide.isVisible()) {
      const briefBox = await actionBrief.boundingBox();
      const guideBox = await readingGuide.boundingBox();
      expect(briefBox).not.toBeNull();
      expect(guideBox).not.toBeNull();
      const overlaps = briefBox!.x < guideBox!.x + guideBox!.width
        && briefBox!.x + briefBox!.width > guideBox!.x
        && briefBox!.y < guideBox!.y + guideBox!.height
        && briefBox!.y + briefBox!.height > guideBox!.y;
      expect(overlaps, "mobile map explanation and reading guide overlap").toBe(false);
    }
  });
});
