import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../src/components/Analytics.astro", import.meta.url), "utf8");
const hook = [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
  .map((match) => match[1]).find((script) => script.includes("window.mkvalBeforeSend ="));
const home = "https://mikrokvalifikatsioon.ee/";
function send(payload) {
  assert.ok(hook);
  const window = { location: { href: home } };
  runInNewContext(hook, { window, URL, URLSearchParams, document: { referrer: "", addEventListener() {} } });
  return JSON.parse(JSON.stringify(window.mkvalBeforeSend("event", payload)));
}

test("Umami guards automatic page views, including login links, before loading the tracker", () => {
  assert.match(source, /<script[^>]+data-website-id=[^>]+data-before-send="mkvalBeforeSend"/);
  assert.ok(source.indexOf(hook) < source.indexOf("data-before-send="));
  for (const path of ["konto/", "konto/kinnita/", "kataloog/"]) {
    const tags = "utm_source=02nis.eu&utm_medium=ristviide&utm_campaign=keelevahetus&utm_content=ru_ai";
    const clean = send({url: home + path + "?token=DROP&" + tags + "&gclid=DROP&q=DROP#DROP",
      referrer: "https://example.test/DROP?a=DROP#DROP"});
    assert.equal(clean.url, home + path + "?" + tags);
    assert.equal(clean.referrer, "https://example.test/");
  }
});

test("Umami protects URL-derived event properties without mutating consent-controlled GA data", () => {
  const data = Object.freeze({ brand: "mikrokvalifikatsioon", source_path: "/konto/", landing_path: "/konto/kinnita/?token=DROP",
    cta_href: "https://teekaart.ee/kuts/?q=DROP#DROP", utm_medium: "DROP", fbclid: "DROP",
    utm_source: "DROP", utm_term: "DROP", search_term: "DROP", term: "DROP", results: 3 });
  const clean = send(Object.freeze({ name: "view_search_results", url: home + "kataloog/?utm_source=google&q=DROP", data }));
  assert.deepEqual(clean.data, {brand: "mikrokvalifikatsioon", source_path: "/konto/", landing_path: "/konto/kinnita/",
    cta_href: "https://teekaart.ee/kuts/", utm_source: "google", results: 3});
  assert.equal(clean.name, "view_search_results");
  assert.equal(data.utm_source, "DROP");
});

test("Invalid and duplicate labels, stale attribution and non-web CTA targets cannot leak into Umami", () => {
  for (const query of ["", "?utm_source=one&utm_source=two&utm_medium=old", "?utm_content=user%40example.test", "?utm_campaign=" + "a".repeat(64)]) {
    const clean = send({url: home + query, data: {utm_source: "old", cta_href: "mailto:test@example.test"}});
    assert.equal(clean.url, home);
    assert.deepEqual(clean.data, {cta_href: ""});
  }
  assert.equal(send({url: "data:text/plain,anything"}), null);
});

test("Only the current document can supply attribution and CTA, even with old keys in the tab", () => {
  const script = [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map((match) => match[1]).find((part) => part.includes("window.digiteekaartTrack ="));
  const writes = [];
  const storage = {
    getItem(key) { writes.push(key); return '{"utm_campaign":"DROP","cta_label":"DROP"}'; },
    setItem(key) { writes.push(key); }, removeItem(key) { writes.push(key); }
  };
  class Anchor {
    href = home + "oskused/?q=DROP#DROP";
    closest() { return this; }
    getAttribute(key) { return ({ "data-track-label": "Compare", "data-track-event": "cta_click" })[key]; }
  }
  for (const [query, expectedSource, expectedCampaign, click] of [
    ["?utm_source=linkedin&utm_campaign=promo&fbclid=DROP&token=DROP#DROP", "linkedin", "promo", "fbclid"],
    ["?utm_source=google", "google", "", ""],
    ["?utm_source=google&utm_campaign=not%20a%20tag", "", "", ""],
    ["", "", "", ""]
  ]) {
    const listeners = {};
    const events = [];
    const location = new URL(home + "kataloog/" + query);
    const window = { location, sessionStorage: storage, localStorage: storage,
      dispatchEvent() {}, umami: { track: (name, data) => events.push(data) } };
    const document = { referrer: home + "konto/kinnita/?token=DROP", addEventListener(name, fn) { listeners[name] = fn; } };
    runInNewContext(script, { window, document, sessionStorage: storage, localStorage: storage,
      URL, URLSearchParams, brand: "mikrokvalifikatsioon", CustomEvent: class {}, Element: Anchor, HTMLAnchorElement: Anchor });
    assert.deepEqual(writes, []);
    assert.deepEqual(Object.keys(window.digiteekaartGetLastCta()), []);
    window.digiteekaartTrack("lead_form_submit_attempt");
    assert.equal(events[0].utm_source, expectedSource);
    assert.equal(events[0].utm_campaign, expectedCampaign);
    assert.equal(events[0].click_id_type, click);
    assert.equal(events[0].last_cta_label, "");
    assert.equal(events[0].referrer_host, "");
    listeners.click({ target: new Anchor() });
    assert.equal(window.digiteekaartGetLastCta().cta_href, home + "oskused/");
    assert.equal(events[1].last_cta_label, "Compare");
    assert.doesNotMatch(JSON.stringify([events, window.digiteekaartGetAttribution(), window.digiteekaartGetLastCta()]), /DROP/);
    assert.deepEqual(writes, []);
  }
});
