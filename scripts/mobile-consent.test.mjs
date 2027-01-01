import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const src = (file) => readFileSync(new URL("../src/" + file, import.meta.url), "utf8");

test("pikk nimi ei venita kataloogi ega lükka brauseri küpsisevalikuid ekraanilt välja", () => {
  const catalog = src("pages/kataloog/index.astro");
  assert.match(catalog, /\.report-hero h1, \[data-catalog-list\]\s*\{[^}]*overflow-wrap:\s*anywhere/);
  const analytics = src("components/Analytics.astro");
  const banner = analytics.match(/\.cookie-banner\s*\{([^}]+)\}/)?.[1];
  assert.match(banner, /max-height:\s*calc\(100dvh - 32px\)/);
  assert.match(banner, /overflow-y:\s*auto/);
  for (const action of ["accept", "decline"]) {
    assert.equal(analytics.match(new RegExp(`<button[^>]+data-cookie-${action}\\b`, "g"))?.length, 1);
  }
});
