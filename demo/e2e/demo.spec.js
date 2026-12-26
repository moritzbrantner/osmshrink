import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

const sampleCount = "3,383";

test.beforeEach(async ({ page }) => {
  await page.route(/tile\.openstreetmap\.org/, async (route) => {
    await route.fulfill({ status: 204, body: "" });
  });
});

async function openSample(page) {
  await page.goto("/");
  await expect(counts(page)).toHaveText(`${sampleCount} features loaded, ${sampleCount} shown`);
}

test("explains the tool and loads the Saarland sample", async ({ page }) => {
  await openSample(page);

  await expect(page).toHaveTitle(/osmshrink/);
  await expect(page.getByRole("heading", { name: "osmshrink" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Source on GitHub" })).toBeVisible();
  await expect(page.locator(".layers li")).toHaveCount(24);
  await expect(page.locator(".leaflet-control-attribution")).toContainText("OpenStreetMap");

  const colors = await page.locator(".swatch").evaluateAll((chips) => chips.map((chip) => chip.style.backgroundColor));
  expect(new Set(colors).size).toBe(24);
});

test("filters the sample and recovers from an empty map", async ({ page }) => {
  await openSample(page);

  await page.getByRole("button", { name: "Schools" }).click();
  await expect(counts(page)).toHaveText(`${sampleCount} features loaded, 48 shown`);

  await page.getByText("More filters").click();
  await page.getByLabel("Areas").uncheck();
  await expect(counts(page)).toHaveText(`${sampleCount} features loaded, 3 shown`);

  await page.getByRole("button", { name: "Hide all" }).click();
  await expect(counts(page)).toHaveText(`${sampleCount} features loaded, 0 shown`);
  await page.getByRole("button", { name: "Show all layers" }).click();
  await expect(counts(page)).toHaveText(`${sampleCount} features loaded, 3 shown`);

  await page.getByLabel("Search names, tags and IDs").fill("no such place");
  await page.getByRole("button", { name: "Clear the filter" }).click();
  await expect(counts(page)).toHaveText(`${sampleCount} features loaded, ${sampleCount} shown`);
});

test("finds a layer and shows only that one", async ({ page }) => {
  await openSample(page);

  await page.getByLabel("Find a layer").fill("bakery");
  await expect(page.locator(".layers li")).toHaveCount(1);
  await page.getByRole("button", { name: "Show only shop=bakery" }).click();
  await expect(counts(page)).toHaveText(`${sampleCount} features loaded, 55 shown`);
});

test("opens a feature from the list with the keyboard", async ({ page }) => {
  await openSample(page);

  await page.getByLabel("Search names, tags and IDs").fill("Backwerk");
  await page.getByRole("button", { name: "List 2 features" }).press("Enter");
  const row = page.getByRole("button", { name: "Backwerk" }).first();
  await row.press("Enter");

  const popup = page.getByRole("group", { name: "Tags of Backwerk" });
  await expect(popup).toBeFocused();
  await expect(popup).toContainText("bakery");
  await expect(popup.getByRole("link")).toHaveAttribute("href", "https://www.openstreetmap.org/node/271513375");

  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();
  await expect(row).toBeFocused();
});

test("opens a GeoJSON file and saves the shown features", async ({ page }) => {
  await openSample(page);
  await openGeojsonFixture(page);
  await expect(counts(page)).toHaveText("2 features loaded, 2 shown");

  await page.getByRole("tab", { name: "Explore" }).click();
  await page.getByRole("button", { name: "Show only highway=service" }).click();

  await page.getByRole("tab", { name: "Save" }).click();
  await page.getByLabel("Format").selectOption("ndjson");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save 1 feature" }).click()
  ]);

  expect(download.suggestedFilename()).toBe("custom-fixture.ndjson");
  await expect(page.getByText(/Saved 1 feature as custom-fixture\.ndjson/)).toBeVisible();
  const lines = (await readFile(await download.path(), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
  expect(lines).toEqual([
    {
      id: 2002,
      type: "way",
      tags: { highway: "service", name: "Service Lane" },
      geometry: { type: "LineString", coordinates: [[7.01, 49.23], [7.02, 49.24]] }
    }
  ]);
});

test("keeps the map when a file cannot be read", async ({ page }) => {
  await openSample(page);
  await chooseFile(page, "broken.json", "[{");
  await expect(page.getByRole("alert")).toContainText("not valid JSON");
  await expect(counts(page)).toHaveText(`${sampleCount} features loaded, ${sampleCount} shown`);
});

test("checks extract settings next to the field before converting", async ({ page }) => {
  await openSample(page);
  await chooseFile(page, "tiny.osm.pbf", "not a real pbf");

  await page.getByRole("button", { name: "Add a rule" }).first().click();
  await page.getByRole("button", { name: "Convert" }).click();
  await expect(page.getByLabel("Tag key", { exact: true }).last()).toBeFocused();
  await expect(page.getByText("Enter a key, such as amenity.")).toBeVisible();
  await page.getByRole("button", { name: "Remove rule 1" }).click();

  await page.getByLabel("West").fill("7");
  await expect(page.getByText("Fill in all four edges, or clear the area.")).toBeVisible();
  await page.getByRole("button", { name: "Use the current view" }).click();
  await expect(page.getByLabel("North")).toHaveValue(/^49\./);

  await page.getByRole("button", { name: "Convert" }).click();
  await expect(page.getByRole("alert")).toContainText("could not be read as an OpenStreetMap extract");
  await expect(counts(page)).toHaveText(`${sampleCount} features loaded, ${sampleCount} shown`);
});

test("takes the area from a rectangle drawn on the map", async ({ page }) => {
  await openSample(page);
  await chooseFile(page, "tiny.osm.pbf", "not a real pbf");
  await page.getByRole("button", { name: "Draw on the map" }).click();

  const map = await page.locator(".leaflet-map").boundingBox();
  await page.mouse.move(map.x + 200, map.y + 200);
  await page.mouse.down();
  await page.mouse.move(map.x + 400, map.y + 350, { steps: 4 });
  await page.mouse.up();

  await expect(page.getByLabel("West")).toHaveValue(/^[67]\./);
  await expect(page.getByLabel("North")).toHaveValue(/^49\./);
  await expect(page.locator(".draw-surface")).toBeHidden();
});

test("offers a retry when the sample fails to load", async ({ page }) => {
  await page.route(/saarland-sample\.json/, (route) => route.abort());
  await page.goto("/");
  await expect(page.getByText("The sample could not be loaded")).toBeVisible();

  await page.unroute(/saarland-sample\.json/);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(counts(page)).toHaveText(`${sampleCount} features loaded, ${sampleCount} shown`);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("shows the map first and lets one finger scroll the page past it", async ({ page }) => {
    await openSample(page);
    const map = await page.locator(".leaflet-map").boundingBox();
    expect(map.height).toBeGreaterThan(300);
    expect(map.y + map.height).toBeLessThan(844);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    const session = await page.context().newCDPSession(page);
    const startY = Math.round(map.y + map.height / 2);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 195, y: startY }] });
    for (let distance = 20; distance <= 200; distance += 20) {
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 195, y: startY - distance }] });
    }
    await expect(page.getByText("Use two fingers to move the map")).toBeVisible();
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);

    await page.getByRole("button", { name: "Larger map" }).click();
    expect((await page.locator(".leaflet-map").boundingBox()).height).toBeGreaterThan(700);
    await page.getByRole("button", { name: "Smaller map" }).click();
    await expect(page.getByRole("tab", { name: "Explore" })).toBeVisible();
  });
});

function counts(page) {
  return page.locator(".toolbar").getByRole("status");
}

async function chooseFile(page, name, text) {
  await page.getByRole("tab", { name: "Open a file" }).click();
  await page.getByLabel("Map data file").setInputFiles({ name, mimeType: "application/octet-stream", buffer: Buffer.from(text) });
}

async function openGeojsonFixture(page) {
  await chooseFile(page, "custom-fixture.geojson", JSON.stringify({
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        id: "node/1001",
        properties: { osm_id: 1001, osm_type: "node", amenity: "clinic", name: "Clinic Point" },
        geometry: { type: "Point", coordinates: [7.01, 49.23] }
      },
      {
        type: "Feature",
        id: "way/2002",
        properties: { osm_id: 2002, osm_type: "way", highway: "service", name: "Service Lane" },
        geometry: { type: "LineString", coordinates: [[7.01, 49.23], [7.02, 49.24]] }
      }
    ]
  }));
}
