import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = (route) => readFileSync(new URL(`../src/pages/${route}.astro`, import.meta.url), "utf8");
const topic = page("teema/[slug]");
const funding = page("kes-maksab/index");

test("teema rahastusviide avab tööandja näite ja on tavaline siselink", () => {
  const block = topic.match(/<div class="faq">([\s\S]*?)<\/div>/)?.[1];
  const links = [...block.matchAll(/<a\b([^>]+)>\{f\.guide\}<\/a>/g)];
  assert.equal(links.length, 1);
  const attrs = links[0][1];
  assert.match(attrs, /href="\/kes-maksab\/#tooandja"/);
  assert.match(attrs, /data-track-event="cta_click"/);
  assert.match(attrs, /data-track-label="topic_kesmaksab"/);
  assert.equal(funding.match(/id="tooandja"/g)?.length, 1);
  const card = funding.match(/<article\b[^>]*id="tooandja"[^>]*>([\s\S]*?)<\/article>/)?.[1];
  assert.match(card, /Tööandja koolituseelarve/);
  assert.match(card, /Kuidas küsida/);
});

test("KKK nähtav vastus ja JSON-LD kasutavad sama küsimust, teksti ja juhendi pealkirja", () => {
  assert.match(topic, /guide: "Kes maksab\?"/);
  assert.match(topic, /<summary>\{f\.q\}<\/summary>/);
  assert.match(topic, /\{f\.a\}[\s\S]*?\{f\.guide &&/);
  assert.match(topic, /mainEntity: faq\.map\([\s\S]*?name: f\.q,[\s\S]*?text: \[f\.a, f\.guide\]\.filter\(Boolean\)\.join\(" "\)/);
});
