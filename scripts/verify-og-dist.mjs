// Kontroll pärast jooniste PNG-ks teisendamist, kui kõik jagamispildid on olemas.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, sep } from "node:path";

const site = "https://mikrokvalifikatsioon.ee";
const dist = "dist";
const files = readdirSync(dist, { recursive: true }).filter((file) => file.endsWith("index.html"));
assert.ok(files.length, "Ehita sait enne jagamispiltide kontrolli");
for (const file of files) {
  const path = "/" + file.split(sep).join("/").slice(0, -"index.html".length);
  const html = readFileSync(join(dist, file), "utf8");
  const head = html.split("</head>")[0];
  const meta = (key) => {
    const attr = key.startsWith("og:") ? "property" : "name";
    const tags = [...head.matchAll(new RegExp(`<meta ${attr}="${key}" content="([^"]+)"`, "g"))];
    assert.equal(tags.length, 1, `${path} ${key}`);
    return tags[0][1].trim();
  };
  assert.ok(head.includes(`<link rel="canonical" href="${site}${path}"`), path);
  assert.equal(meta("og:url"), site + path, path);
  assert.doesNotMatch(html, /href="\/privaatsus"/, path);
  const image = new URL(meta("og:image"));
  assert.equal(image.origin, site, path);
  assert.equal(meta("og:image:secure_url"), image.href, path);
  assert.equal(meta("twitter:image"), image.href, path);
  assert.equal(meta("og:image:type"), "image/png", path);
  const alt = meta("og:image:alt");
  assert.ok(alt, path);
  assert.equal(meta("twitter:image:alt"), alt, path);
  const data = readFileSync(join(dist, image.pathname));
  assert.equal(data.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", path);
  assert.equal(data.subarray(-8, -4).toString(), "IEND", path);
  assert.equal(data.readUInt32BE(16), 1200, path);
  assert.equal(data.readUInt32BE(20), 630, path);
  assert.equal(meta("og:image:width"), "1200", path);
  assert.equal(meta("og:image:height"), "630", path);
  // Sama nimega teema, valdkond ja karjäär võivad anda eri tulemusi.
  if (/^\/(teema|valik)\/[^/]+\/$/.test(path)) {
    const count = html.match(/"numberOfItems":(\d+)/)?.[1];
    assert.ok(count && alt.includes(` ${count} programmi`), path);
    if (path.startsWith("/valik/")) assert.equal(image.pathname, `/og/valik-${path.split("/")[2]}.png`, path);
    if (path.startsWith("/teema/")) assert.equal(alt.split(" – ")[0], meta("og:title").split(" – ")[0], path);
  }
}
console.log(`Jagamispildid kontrollitud ${files.length} lehel.`);
