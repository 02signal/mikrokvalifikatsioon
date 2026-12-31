import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { MIN_MATCHES, TOPIC_DEFS, programmeLanguage, topicBySlug, topicLanguages } from "../src/data/topics.ts";
import { CAREER_DEFS, careerBySlug, matchesCareer } from "../src/data/careers.ts";
import { catalog } from "../src/data/catalog/index.ts";
import { cleanOutcomeTexts } from "../src/data/outcomes.ts";
import { catalogNameTerms, skillSynonyms } from "../src/data/skillSynonyms.ts";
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

test("üksik küberturbe õpiväljund ei tõsta muud eriala karjäärisoovituseks", () => {
  const def = CAREER_DEFS.find((item) => item.slug === "kuberturve");
  const entry = {
    name: "Kaubaveo korraldus", summary: "Praktiline õpe", goalText: "Planeerib vedusid",
    outcomes: ["Rakendab küberturvalisuse põhimõtteid."],
  };
  assert.equal(matchesCareer(def, entry), false);
  for (const key of ["name", "summary", "goalText"]) {
    assert.ok(matchesCareer(def, { ...entry, [key]: "Küberturvalisuse juhtimine logistikas" }));
  }
});

test("teema katab ka õpiväljundid, karjäärileht nõuab otsesemat seost", () => {
  const expected = catalog.filter((entry) =>
    [entry.name, ...cleanOutcomeTexts(entry)].some((text) => /(?:küber|info)turvalis/i.test(text))
  );
  const topic = topicBySlug.get("kuberturve");
  if (expected.length >= MIN_MATCHES) assert.ok(topic);
  if (topic) {
    const slugs = new Set(topic.entries.map((entry) => entry.slug));
    for (const entry of expected) assert.ok(slugs.has(entry.slug), entry.slug);
  }
  const direct = catalog.filter((entry) =>
    [entry.name, entry.summary, entry.goalText].some((text) => /(?:küber|info)turvalis/i.test(text))
  );
  const career = careerBySlug.get("kuberturve");
  for (const entry of direct) assert.ok(career?.entries.includes(entry), entry.slug);
  for (const entry of career?.entries ?? []) {
    assert.ok([entry.name, entry.summary, entry.goalText].some((text) =>
      career.match.some((term) => text?.toLowerCase().includes(term))
    ), entry.slug);
  }
});

test("kataloogi nimeotsing leiab küberturbe eri sõnakujude korral sama õppe", () => {
  const name = "riskide ja küberturvalisuse juhtimine logistikas";
  for (const q of ["küberturve", "KÜBERTURBE", " Küberturvalisus ", "küberturvet", "infoturvalisus", "infoturve", "infoturbe"]) {
    const terms = catalogNameTerms(q);
    assert.ok(terms.some(t => name.includes(t)), q);
    assert.ok(terms.some(t => "infoturbe spetsialist".includes(t)), q);
    assert.ok(!terms.some(t => "laste turvalisus ja andmekaitse".includes(t)), q);
  }
  for (const q of ["", "AI", "küberturbe juhtimine", "küberturbetest", "tööohutus", "turvalisus", "andmekaitse"]) {
    assert.deepEqual(catalogNameTerms(q), [q.toLowerCase()]);
  }
});

test("teema ja karjäär näitavad programmi õppekeelt ka eestikeelse nime korral", () => {
  for (const [language, text] of [
    ["et", "Õpe eesti keeles"], ["en", "Õpe inglise keeles"], ["ru", "Õpe vene keeles"],
    [null, "Õppekeel on märkimata"], [undefined, "Õppekeel on märkimata"],
  ]) {
    assert.equal(programmeLanguage({ name: "Küberohud", language }), text);
  }
  for (const path of ["teema", "karjaar"]) {
    const src = readFileSync(new URL(`../src/pages/${path}/[slug].astro`, import.meta.url), "utf8");
    const cards = [...src.matchAll(/<li class="prog-card[^"]*">([\s\S]*?)<\/li>/g)];
    assert.ok(cards.length > 0);
    for (const [, card] of cards) assert.match(card, /\{programmeLanguage\(entry\)\}/);
  }
});

test("laiem teemavalik loeb iga programmi õppekeelt üks kord ka tundmatu keele korral", () => {
  const entries = ["en", null, "et", "ru", "en", undefined].map(language => ({ language }));
  assert.equal(topicLanguages(entries), "eesti 1, inglise 2, vene 1, märkimata 2");
  const src = readFileSync(new URL("../src/pages/kataloog/index.astro", import.meta.url), "utf8");
  assert.match(src, /data-security-topic[\s\S]*?topicLanguages\(securityTopic\.entries\)/);
});
