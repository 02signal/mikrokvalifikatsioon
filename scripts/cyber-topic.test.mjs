import assert from "node:assert/strict";
import test from "node:test";
import { MIN_MATCHES, TOPIC_DEFS, topicBySlug } from "../src/data/topics.ts";
import { CAREER_DEFS, careerBySlug } from "../src/data/careers.ts";
import { catalog } from "../src/data/catalog/index.ts";
import { cleanOutcomeTexts } from "../src/data/outcomes.ts";
import { skillSynonyms } from "../src/data/skillSynonyms.ts";
import { expandQuery } from "../src/lib/skill-match.ts";

test("teema ja karjäär tunnevad liitsõnu, kuid mitte üldist turvalisust", () => {
  for (const defs of [TOPIC_DEFS, CAREER_DEFS]) {
    const terms = defs.find((item) => item.slug === "kuberturve").match;
    const matches = (text) => terms.some((term) => text.toLowerCase().includes(term));
    assert.ok(matches("Küberturvalisuse juhtimine logistikas"));
    assert.ok(matches("rakendab infoturvalisuse põhimõtteid"));
    assert.ok(matches("küberturbe spetsialist"));
    assert.ok(!matches("liiklusohutus ja laste turvalisus"));
  }
});

test("oskuste otsing seob lühikese ja pika sõnakuju mõlemas suunas", () => {
  for (const [query, outcome] of [
    ["küberturve", "tunneb küberturvalisuse põhimõtteid"],
    ["küberturvalisus", "rakendab infoturbe põhimõtteid"],
    ["infoturvalisus", "valib küberturbe meetmed"],
  ]) {
    const { terms } = expandQuery(query, skillSynonyms);
    assert.ok(terms.some((term) => outcome.includes(term)), query);
  }
});

test("kataloogi pealkirja või õpiväljundi vaste jõuab mõlemale avalikule lehele", () => {
  const expected = catalog.filter((entry) =>
    [entry.name, ...cleanOutcomeTexts(entry)].some((text) => /(?:küber|info)turvalis/i.test(text))
  );
  for (const [page, threshold] of [[topicBySlug.get("kuberturve"), MIN_MATCHES], [careerBySlug.get("kuberturve"), 1]]) {
    if (expected.length >= threshold) assert.ok(page, "piisava kattega leht peab olemas olema");
    if (!page) continue;
    const slugs = new Set(page.entries.map((entry) => entry.slug));
    for (const entry of expected) assert.ok(slugs.has(entry.slug), entry.slug);
  }
});
