import { test, expect } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { collector, Store } from "@vigla/collector";
import axe from "axe-core";
import { shop } from "../examples/demo-shop/server.mjs";
import { listen } from "../tests/helpers.mjs";

let dir, store, site, receiver, url, sent, errors;
test.beforeEach(async ({ page }) => {
  dir = mkdtempSync("test-results-db-");
  store = new Store(dir);
  receiver = collector(store);
  const config = { endpoint: await listen(receiver) };
  site = shop(config);
  url = await listen(site);
  config.key = store.create("shop", [url]);
  errors = [];
  sent = [];
  page.on("pageerror", (error) => errors.push(error));
  page.on("request", (req) => {
    if (req.url() === config.endpoint + "/api/v1/ingest")
      sent.push(...req.postDataJSON().events);
  });
});

test.afterEach(async () => {
  for (const server of [site, receiver]) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  store.db.close();
  rmSync(dir, { recursive: true, force: true });
});

const events = () =>
  store.db
    .prepare("SELECT body FROM events")
    .all()
    .map((row) => JSON.parse(row.body));
const add = (page) => page.getByRole("button", { name: "Add to cart" });
const checkout = (page) => page.getByRole("button", { name: "Checkout" });
const message = "Something went wrong. Please try again.";

async function singleEvent(type) {
  await expect.poll(() => events().length).toBe(1);
  // Allow another recorder batch to arrive before checking for duplicates.
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(sent).toHaveLength(1);
  expect(JSON.stringify(sent)).not.toContain("break=");
  const stored = events();
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({
    event_id: sent[0].event_id,
    env: "production",
    release: "shop-1.4.2",
    type,
  });
  return stored[0];
}

test("cart totals and successful checkout send no event", async ({ page }) => {
  await page.goto(url);
  await expect(add(page)).toHaveCount(4);
  await expect(checkout(page)).toBeDisabled();
  await add(page).first().press("Enter");
  await add(page).nth(1).press("Space");
  await page
    .getByRole("button", { name: "Add one Cedar Grove" })
    .press("Enter");
  await expect(page.locator("#total")).toHaveText("$76");
  await page
    .getByRole("button", { name: "Remove one Amber Dusk" })
    .press("Enter");
  await expect(page.locator("#total")).toHaveText("$48");
  await checkout(page).press("Enter");
  await expect(page.getByText("Order placed (demo)")).toBeVisible();
  await expect(page.locator("#total")).toHaveText("$0");
  await expect(checkout(page)).toBeDisabled();
  // Leaving also flushes any events waiting in the recorder's queue.
  await page.goto("about:blank");
  expect(errors).toEqual([]);
  expect(sent).toEqual([]);
  expect(events()).toEqual([]);
});

test("uncaught checkout TypeError preserves both clicks and a usable cart", async ({
  page,
}) => {
  await page.goto(url + "/?break=checkout");
  await add(page).first().click();
  await checkout(page).click();
  await expect(page.getByRole("alert")).toHaveText(message);
  await expect(page.getByRole("alert")).toBeInViewport();
  await add(page).last().click();
  await expect(page.locator("#total")).toHaveText("$50");
  await page.getByRole("button", { name: "Remove one Cedar Grove" }).click();
  await expect(page.locator("#total")).toHaveText("$26");
  await expect(checkout(page)).toBeEnabled();
  const event = await singleEvent("error");
  expect(errors).toHaveLength(1);
  expect(errors[0].message).toContain("undefined");
  expect(event.error.name).toBe("TypeError");
  expect(event.error.frames.find((frame) => frame.in_app)).toMatchObject({
    fn: "applyDiscount",
    file: "/checkout.js",
  });
  expect(
    event.breadcrumbs.filter((b) => b.cat === "click").map((b) => b.data.name),
  ).toEqual(["Add-to-cart", "Checkout"]);
});

test("failed payment is one HTTP 503 event", async ({ page }) => {
  await page.goto(url + "/?break=payment");
  await add(page).last().click();
  const payment = page.waitForResponse(url + "/payment?break=payment");
  await checkout(page).click();
  expect((await payment).status()).toBe(503);
  await expect(page.getByRole("alert")).toHaveText(message);
  await expect(page.locator("#total")).toHaveText("$26");
  await expect(checkout(page)).toBeEnabled();
  const event = await singleEvent("http");
  expect(event.breadcrumbs.at(-1)).toMatchObject({
    cat: "net",
    data: { method: "POST", path: "/payment", status: "503" },
  });
  expect(errors).toEqual([]);
});

test("a blocked recorder does not prevent checkout", async ({ page }) => {
  await page.route("**/recorder.js", (route) => route.abort());
  await page.goto(url);
  await add(page).first().click();
  await checkout(page).click();
  await expect(page.getByText("Order placed (demo)")).toBeVisible();
  expect(errors).toEqual([]);
});

async function checkAccessibility(page) {
  const violations = await page.evaluate(async () => {
    const result = await axe.run({
      runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
    });
    return result.violations.map((v) => [
      v.id,
      v.nodes.map((node) => node.target),
    ]);
  });
  expect(violations, "width " + page.viewportSize().width).toEqual([]);
}

test("WCAG 2.1 A/AA and reflow on mobile and both video sizes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(url + "/?break=checkout");
  await page.addScriptTag({ content: axe.source });
  await checkAccessibility(page);
  await add(page).first().click();
  await checkout(page).click();
  await expect(page.getByRole("alert")).toHaveText(message);
  for (const [width, height] of [
    [320, 640],
    [1080, 1920],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    const size = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      document.documentElement.scrollHeight,
    ]);
    expect(size[0]).toBeLessThanOrEqual(width);
    if (width > 320) expect(size[1]).toBeLessThanOrEqual(height);
    await checkAccessibility(page);
  }
});
