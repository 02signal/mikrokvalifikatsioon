import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const pages = [
  "en/index.astro",
  "index.astro",
  "kataloog/[slug].astro",
  "kataloog/index.astro",
  "konto/index.astro",
  "koolitajale/index.astro",
  "oskused/index.astro",
  "teema/[slug].astro",
  "valdkond/[slug].astro"
];
for (const page of pages) {
  test(page + ' blocks native submission until the submit handler is installed', () => {
    const source = readFileSync(new URL('../src/pages/' + page, import.meta.url), 'utf8');
    const form = source.match(/<form\b[^>]*>[\s\S]*?<\/form>/)?.[0];
    assert.ok(form);
    assert.match(form, /^<form\s[^>]*method="post"/i);
    assert.match(form, /<button[^>]*type="submit"[^>]*\bdisabled\b/);
    assert.match(form, /<p data-form-help>[^<]*<a href=(?:"mailto:|\{emailHref\})/);
    const handler = source.search(/addEventListener\(["']submit["']/);
    const prevent = source.indexOf(".preventDefault()", handler);
    const enable = source.indexOf('removeAttribute("disabled")', handler);
    assert.ok(handler > 0 && prevent > handler && enable > prevent);
    assert.ok(source.indexOf('querySelector("[data-form-help]")?.remove()', enable) > enable);
  });
}
