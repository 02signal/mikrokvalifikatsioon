// Build-time FLOOR GATE for the canonical catalog (self-correcting register).
//
// WHY: the coordinated LKG feed is the committed source for public facts. The
// older `src/data/catalog/*.json` files are NOT a fallback; they retain only the
// historical EHIS identity/floor needed when listing names change. A stale or
// bad data source must NEVER silently degrade the live site (fewer programmes
// shown, fewer EHIS-verified matches in the hero "X programmi" count).
//
// HOW: using the SAME modules the site uses, this gate asserts the built
// `catalog` never regresses below the canonical LKG entry count or historical
// EHIS match floor. It is self-adjusting (no hardcoded 148/169), plus a sane
// absolute backstop. Any future regression FAILS `npm run build`.
//
// Zero deps (node:test). Node imports the .ts source directly (native
// type-strip) and the committed JSON directly, mirroring how the site loads
// them. Runs as the first step of `npm run build` — the pre-commit/pre-deploy gate.
import test from "node:test";
import assert from "node:assert/strict";
import { reconcileDurationEap } from "../src/data/eapGuard.ts";

// The committed snapshot — the AUTHORITATIVE source of truth.
import taltech from "../src/data/catalog/taltech.json" with { type: "json" };
import tartuYlikool from "../src/data/catalog/tartu-ylikool.json" with { type: "json" };
import muudKoolid from "../src/data/catalog/muud-koolid.json" with { type: "json" };
import lkgFeed from "../src/data/catalog/credential-commons-lkg/catalog-feed.json" with { type: "json" };

// The built catalog (whatever source the loader chose) + the EHIS matcher — the
// SAME modules the site renders from. `catalogSource` tells us which source won.
// `chooseCatalogSource` is the pure source-selection decision (trust + shape +
// non-regression), exercised below with fixtures.
import {
  catalog,
  catalogRetired,
  catalogSource,
  chooseCatalogSource,
  committedActiveCount,
  committedKnownIds,
  committedRetired,
  committedRetiredCount,
  declaredContentHashError,
  entryForEhisMatch,
  legacyEhisIdentityRows,
  matchesJsonContentType,
  recomputeCatalogContentHash,
  retiredEntriesError
} from "../src/data/catalog/index.ts";
import { matchForCatalogEntry } from "../src/data/ehisFacts/index.ts";

// ── Recompute canonical count + historical EHIS floor (self-adjusting) ───────
// Only `status: "active"` (or status-less) entries reach the public site.
const legacyActive = [...taltech, ...tartuYlikool, ...muudKoolid].filter(
  (p) => !p.status || p.status === "active"
);
const canonicalActive = lkgFeed.programs.filter((p) => !p.status || p.status === "active");
const canonicalCount = canonicalActive.length;
const isEhisMatch = (e) => matchForCatalogEntry(e).confidence !== "none";
// The floor is identity-based, not a bare number: a historical row whose
// canonical id the committed LKG lists in `retired[]` (a MEASURED withdrawal)
// took its EHIS match with it. Only those rows leave the floor — a match lost
// for any other reason (stale names, broken matching) still fails the gate.
const lkgRetiredIds = new Set(committedRetired.map((r) => r.id));
const ehisFloorFor = (retiredIds) =>
  legacyEhisIdentityRows(retiredIds).filter((row) => isEhisMatch(row.entry)).length;
const legacyEhisFloor = ehisFloorFor(lkgRetiredIds);
const withdrawnEhisMatches = ehisFloorFor(new Set()) - legacyEhisFloor;

// ── What the site will actually render ──────────────────────────────────────
const builtCount = catalog.length;
// The catalog already carries the actual match decision and official EHIS
// metadata. Do not rematch an official normalized display name: duplicate
// official names can be ambiguous even though the original identity resolved.
const builtMatches = catalog.filter((e) => e.ehis.authoritative).length;

test("catalog floor: built entry count never drops below the committed snapshot", () => {
  assert.ok(
    builtCount >= canonicalCount,
    `catalog REGRESSION: built ${builtCount} programmi < committed ${canonicalCount} ` +
      `(source=${catalogSource}). The committed LKG is authoritative — a feed or ` +
      `data edit must never drop entries.`
  );
});

test("catalog floor: built EHIS matches never drop below the committed snapshot", () => {
  // This is the hero "X programmi" (EHIS-verified) number. The stale-feed bug
  // showed 122 instead of 148 because the feed had older programme NAMES that
  // broke EHIS name-matching. This assertion catches exactly that class of bug.
  assert.ok(
    builtMatches >= legacyEhisFloor,
    `EHIS-match REGRESSION: built ${builtMatches} matches < historical floor ${legacyEhisFloor} ` +
      `(source=${catalogSource}). A stale source with older names breaks EHIS name-matching ` +
      `and silently shrinks the hero count.`
  );
});

test("catalog floor: absolute backstop (count >= 150, matches >= 140)", () => {
  // A conservative absolute floor so even a wholesale data corruption is caught,
  // independent of the committed-vs-built comparison above.
  assert.ok(builtCount >= 150, `catalog below absolute floor: ${builtCount} programmi < 150`);
  assert.ok(builtMatches >= 140, `EHIS matches below absolute floor: ${builtMatches} < 140`);
});

test("EHIS identity aliases restore the historical floor without becoming catalog facts", () => {
  const directMatches = canonicalActive.filter(
    (entry) => matchForCatalogEntry(entry).confidence !== "none"
  ).length;
  const resolvedMatches = canonicalActive.filter(
    (entry) =>
      matchForCatalogEntry(entry).confidence !== "none" ||
      matchForCatalogEntry(entryForEhisMatch(entry)).confidence !== "none"
  ).length;

  assert.ok(resolvedMatches > directMatches, "the current LKG must exercise the bounded identity-alias path");
  assert.ok(
    resolvedMatches >= legacyEhisFloor,
    `current identity + aliases resolved ${resolvedMatches} EHIS matches < historical floor ${legacyEhisFloor}`
  );

  const recovered = canonicalActive.find(
    (entry) =>
      matchForCatalogEntry(entry).confidence === "none" &&
      matchForCatalogEntry(entryForEhisMatch(entry)).confidence !== "none"
  );
  assert.ok(recovered, "expected at least one current AMOS row recovered by a legacy identity alias");
  const matchInput = entryForEhisMatch(recovered);
  for (const key of [
    "id", "url", "summary", "goalText", "intakeText", "priceText", "durationText",
    "format", "outcomes", "outcomeObjects", "assessmentText", "field",
    "providerType", "sourceCheckedAt"
  ]) {
    assert.deepEqual(
      matchInput[key],
      recovered[key],
      `legacy EHIS alias must not replace current AMOS ${key}`
    );
  }
});

test("EHIS floor: a MEASURED withdrawal leaves the floor by identity, nothing else does", () => {
  // Cross-check: with nothing retired the helper covers exactly the historical
  // active rows this file loads independently.
  assert.equal(legacyEhisIdentityRows(new Set()).length, legacyActive.length);

  const fullFloor = ehisFloorFor(new Set());
  const matched = legacyEhisIdentityRows(new Set()).find((row) => isEhisMatch(row.entry));
  const unmatched = legacyEhisIdentityRows(new Set()).find((row) => !isEhisMatch(row.entry));
  assert.ok(matched && unmatched, "fixture needs one EHIS-matched and one unmatched historical row");

  // Retiring an EHIS-matched programme lowers the floor by exactly its one match.
  assert.equal(ehisFloorFor(new Set([matched.id])), fullFloor - 1);
  // Retiring an unmatched programme, or an id the crosswalk has never known,
  // moves nothing: the floor is not a number a feed can talk down.
  assert.equal(ehisFloorFor(new Set([unmatched.id])), fullFloor);
  assert.equal(ehisFloorFor(new Set(["never-known-programme-id"])), fullFloor);

  // The committed LKG's own retired[] is the only subtraction the gate applies.
  const retiredMatched = legacyEhisIdentityRows(new Set()).filter(
    (row) => lkgRetiredIds.has(row.id) && isEhisMatch(row.entry)
  ).length;
  assert.equal(legacyEhisFloor, fullFloor - retiredMatched);
});

test("a legacy alias never suppresses a valid current-identity EHIS match", () => {
  const outputById = new Map(catalog.map((entry) => [entry.id, entry]));
  const currentOnlyMatches = canonicalActive.filter(
    (entry) =>
      matchForCatalogEntry(entry).confidence !== "none" &&
      matchForCatalogEntry(entryForEhisMatch(entry)).confidence === "none"
  );
  assert.ok(currentOnlyMatches.length > 0, "fixture must exercise current-match precedence over a stale alias");
  for (const current of currentOnlyMatches) {
    assert.equal(
      outputById.get(current.id)?.ehis.authoritative,
      true,
      `valid current EHIS match must survive for ${current.id}`
    );
  }
});

test("catalog output keeps current AMOS facts; only official EHIS facts may override", () => {
  const outputById = new Map(catalog.map((entry) => [entry.id, entry]));
  const officialOverrideKeys = new Set(["name", "ects", "language"]);
  for (const current of canonicalActive) {
    const output = outputById.get(current.id);
    assert.ok(output, `missing canonical AMOS row ${current.id}`);
    // Allikas keelab automaatse kogumise: avalik kirje on tahtlikult ainult-EHIS (src/data/ehisOnly.ts);
    // selle sisu piiri valvab scripts/ehis-only-restriction.test.mjs.
    if (output.publicBasis === "ehis_only") continue;
    for (const [key, value] of Object.entries(current)) {
      if (officialOverrideKeys.has(key)) continue;
      // EAP valvur (src/data/eapGuard.ts): märgitud "vajab kontrolli" kirjel ei avaldata
      // ka EAP-d kordavat durationText'i ("3 EAP"); ainus lubatud erand.
      // Kestuse tekst joondatakse avaldatava EAP-ga (reconcileDurationEap): ainus lubatud erinevus.
      if (key === "durationText") {
        assert.equal(output.durationText, reconcileDurationEap(value, output.ects), `durationText ${current.id}`);
        continue;
      }
      if (key === "instances") continue; // kestuse joondus; sisu kontrollitakse eap-guard.test.mjs-is
      assert.deepEqual(output[key], value, `catalog must preserve current AMOS ${key} for ${current.id}`);
    }
  }
});

test("canonical IDs absent from the legacy crosswalk use current EHIS matching", () => {
  const directMatch = canonicalActive.find(
    (entry) => matchForCatalogEntry(entry).confidence !== "none"
  );
  assert.ok(directMatch, "fixture must contain a current-identity EHIS match");
  const newProgramme = { ...directMatch, id: "future-canonical-programme" };
  assert.strictEqual(
    entryForEhisMatch(newProgramme),
    newProgramme,
    "unknown canonical id must use the current AMOS record unchanged"
  );
  assert.notEqual(
    matchForCatalogEntry(entryForEhisMatch(newProgramme)).confidence,
    "none",
    "unknown canonical id must still use normal current-identity matching"
  );
});

// ── Source-selection decision (the stale-feed bug, pinned) ───────────────────
// `chooseCatalogSource` is the pure trust + shape + non-regression gate. These
// fixtures simulate the exact production scenarios the fix targets.
const C = canonicalCount; // committed LKG active count (the non-regression floor)
const canonicalRow = (i, prefix = "p") => ({ provider: "X", name: `${prefix}${i}`, id: `${prefix}-${i}` });

test("source: feed URL set but NOT trusted → committed (the production default today)", () => {
  // Today production has PUBLIC_CATALOG_FEED_URL set and no trust flag → must use
  // the committed snapshot, NO Vercel env change needed.
  const d = chooseCatalogSource({
    feedUrl: "https://amos.example/catalog-feed.json",
    trusted: false,
    data: { programs: Array.from({ length: C + 50 }, (_, i) => canonicalRow(i)) },
    committedCount: C
  });
  assert.equal(d.use, "committed", "untrusted feed must never be used");
  assert.match(d.reason, /PUBLIC_CATALOG_FEED_TRUSTED/);
});

test("source: trusted feed that DROPS entries (stale-feed regression) → committed", () => {
  // The actual bug: a stale feed with fewer/older entries (122 vs 148). Even when
  // trusted, the non-regression guard must REJECT it and fall back to committed.
  const d = chooseCatalogSource({
    feedUrl: "https://amos.example/catalog-feed.json",
    trusted: true,
    data: { programs: Array.from({ length: C - 1 }, (_, i) => canonicalRow(i)) },
    committedCount: C
  });
  assert.equal(d.use, "committed", "a feed that drops entries must be rejected");
  assert.match(d.reason, /kaotaks kirjeid/);
});

// amos-ops#5772 (28.12.2026): kaks peatatud (hind kinnitamata) programmi kadusid feedist ilma
// retired[] kirjeta ja värav keeldus kogu uuendusest. suspended[] on kolmas, nimetatud hulk.
const suspendedRow = (id) => ({ id, name: id, provider: "X", providerType: "ülikool", field: "IT ja andmed", url: "https://x.example/" + id });
const feedFor = (n, extra = {}) => ({ programs: Array.from({ length: n }, (_, i) => canonicalRow(i)), ...extra });
const suspendedBase = {
  feedUrl: "https://amos.example/catalog-feed.json",
  trusted: true,
  committedCount: 10
};

test("suspended: programmid, mis kadusid feedist ILMA suspended[]-ita, keelatakse (vaikne kahanemine)", () => {
  const d = chooseCatalogSource({ ...suspendedBase, data: feedFor(8), committedKnownIds: new Set(["p-8", "p-9"]) });
  assert.equal(d.use, "committed");
  assert.match(d.reason, /kaotaks kirjeid/);
});

test("suspended: samad kaks id-d suspended[]-is → feed läheb läbi (põrand arvestab peatatuid)", () => {
  const known = new Set(["p-8", "p-9"]);
  const d = chooseCatalogSource({
    ...suspendedBase,
    data: feedFor(8, { suspended: [suspendedRow("p-8"), suspendedRow("p-9")] }),
    committedKnownIds: known
  });
  assert.equal(d.use, "feed", d.reason);
  assert.equal(d.entries.length, 8);
});

test("suspended: tundmatu id (varem kommititult tundmata) keelab feedi, põrand ei ole võltsitav", () => {
  const d = chooseCatalogSource({
    ...suspendedBase,
    data: feedFor(8, { suspended: [suspendedRow("p-8"), suspendedRow("fake-1")] }),
    committedKnownIds: new Set(["p-8", "p-9"])
  });
  assert.equal(d.use, "committed");
  assert.match(d.reason, /suspended\[\] väidab tundmatu/);
});

test("suspended: id kattub aktiivse või mahavõetud programmiga, lisaväli või topelt → keeldub", () => {
  const known = new Set(["p-8", "p-9", "p-0"]);
  const active = chooseCatalogSource({ ...suspendedBase, data: feedFor(8, { suspended: [suspendedRow("p-0"), suspendedRow("p-8")] }), committedKnownIds: known });
  assert.equal(active.use, "committed");
  assert.match(active.reason, /kattub aktiivse/);
  const extra = chooseCatalogSource({ ...suspendedBase, data: feedFor(8, { suspended: [{ ...suspendedRow("p-8"), priceText: "100 €" }, suspendedRow("p-9")] }), committedKnownIds: known });
  assert.equal(extra.use, "committed");
  assert.match(extra.reason, /lubamatu väli/);
  const dup = chooseCatalogSource({ ...suspendedBase, data: feedFor(8, { suspended: [suspendedRow("p-8"), suspendedRow("p-8")] }), committedKnownIds: known });
  assert.equal(dup.use, "committed");
  assert.match(dup.reason, /dubleeritud/);
});

test("source: trusted, well-formed, NON-regressing feed → feed (opt-in works)", () => {
  // When the AMOS feed is fixed + known-good, trusting it re-enables it.
  const feedEntries = Array.from({ length: C + 5 }, (_, i) => canonicalRow(i));
  const d = chooseCatalogSource({
    feedUrl: "https://amos.example/catalog-feed.json",
    trusted: true,
    data: { programs: feedEntries, checkedAt: "2026-06-25", generatedAt: "2026-06-25", contentHash: "abc" },
    committedCount: C
  });
  assert.equal(d.use, "feed", "a trusted non-regressing feed should be accepted");
  if (d.use === "feed") {
    assert.equal(d.entries.length, feedEntries.length);
    assert.equal(d.contentHash, "abc");
  }
});

test("source: 'kontrollitud' tuleb checkedAt-st ja 'uuendatud' dataUpdatedAt-st (mitte generatedAt)", () => {
  // Nädalane kontroll ilma sisumuutuseta: checkedAt/generatedAt on värske
  // (13.07), aga andmed muutusid viimati 06.06. "Uuendatud" peab näitama
  // tegelikku muutuse kuupäeva, "kontrollitud" viimast kontrolli.
  const feedEntries = Array.from({ length: C + 5 }, (_, i) => canonicalRow(i));
  const d = chooseCatalogSource({
    feedUrl: "https://amos.example/catalog-feed.json",
    trusted: true,
    data: {
      programs: feedEntries,
      checkedAt: "2026-07-13",
      dataUpdatedAt: "2026-06-06",
      generatedAt: "2026-07-13T00:45:00.000Z",
      contentHash: "abc",
    },
    committedCount: C,
  });
  assert.equal(d.use, "feed");
  if (d.use === "feed") {
    assert.equal(d.checkedAt, "2026-07-13", "kontrollitud = checkedAt");
    assert.equal(d.updatedAt, "2026-06-06", "uuendatud = dataUpdatedAt, mitte generatedAt");
  }
});

test("source: dataUpdatedAt puudumisel taandub 'uuendatud' generatedAt-le (tagasiühilduvus)", () => {
  const feedEntries = Array.from({ length: C + 5 }, (_, i) => canonicalRow(i));
  const d = chooseCatalogSource({
    feedUrl: "https://amos.example/catalog-feed.json",
    trusted: true,
    data: { programs: feedEntries, checkedAt: "2026-07-13", generatedAt: "2026-07-10", contentHash: "abc" },
    committedCount: C,
  });
  assert.equal(d.use, "feed");
  if (d.use === "feed") assert.equal(d.updatedAt, "2026-07-10");
});

test("source: trusted but malformed feed (no programs[]) → committed", () => {
  const d = chooseCatalogSource({
    feedUrl: "https://amos.example/catalog-feed.json",
    trusted: true,
    data: { unexpected: true },
    committedCount: C
  });
  assert.equal(d.use, "committed");
  assert.match(d.reason, /vigase kujuga/);
});

test("source: trusted but fetch failed (data null) → committed", () => {
  const d = chooseCatalogSource({
    feedUrl: "https://amos.example/catalog-feed.json",
    trusted: true,
    data: null,
    committedCount: C
  });
  assert.equal(d.use, "committed");
});

test("source: feed accepts an active-only count that meets the floor (status filtered)", () => {
  // Inactive entries are filtered before the non-regression check — a feed with
  // exactly `committedCount` ACTIVE entries (plus some inactive) is accepted.
  const data = {
    programs: [
      ...Array.from({ length: C }, (_, i) => ({ ...canonicalRow(i, "active"), status: "active" })),
      { provider: "X", name: "archived", id: "archived-1", status: "archived" }
    ]
  };
  const d = chooseCatalogSource({ feedUrl: "u", trusted: true, data, committedCount: C });
  assert.equal(d.use, "feed");
  if (d.use === "feed") assert.equal(d.entries.length, C, "archived entry filtered out");
});

// ── Defense-in-depth gates (2026-07-01): schemaVersion / count / forbidden keys ──
// Real AMOS feeds always carry schemaVersion + count (see
// mkval-catalog-feed-contract.mjs), so these gates only ever REJECT a present-
// but-wrong value — they never affect the bare fixtures above (no schemaVersion
// field there), keeping the pinned stale-feed-bug tests unchanged.
test("source: trusted feed with an unknown schemaVersion → committed", () => {
  const feedEntries = Array.from({ length: C + 5 }, (_, i) => canonicalRow(i));
  const d = chooseCatalogSource({
    feedUrl: "u",
    trusted: true,
    data: { schemaVersion: "amos.mkval.catalog/v99", programs: feedEntries },
    committedCount: C
  });
  assert.equal(d.use, "committed");
  assert.match(d.reason, /schemaVersion/);
});

test("source: trusted feed whose count disagrees with programs.length → committed", () => {
  const feedEntries = Array.from({ length: C + 5 }, (_, i) => canonicalRow(i));
  const d = chooseCatalogSource({
    feedUrl: "u",
    trusted: true,
    data: { schemaVersion: "amos.mkval.catalog/v1", count: feedEntries.length - 1, programs: feedEntries },
    committedCount: C
  });
  assert.equal(d.use, "committed");
  assert.match(d.reason, /count/);
});

test("source: trusted feed carrying a forbidden field (e.g. email) → committed", () => {
  const feedEntries = Array.from({ length: C + 5 }, (_, i) => canonicalRow(i));
  feedEntries[0].email = "leak@example.com";
  const d = chooseCatalogSource({
    feedUrl: "u",
    trusted: true,
    data: { programs: feedEntries },
    committedCount: C
  });
  assert.equal(d.use, "committed");
  assert.match(d.reason, /keelatud/);
});

test("source: trusted feed with correct schemaVersion + count is still accepted", () => {
  const feedEntries = Array.from({ length: C + 5 }, (_, i) => canonicalRow(i));
  const d = chooseCatalogSource({
    feedUrl: "u",
    trusted: true,
    data: { schemaVersion: "amos.mkval.catalog/v1", count: feedEntries.length, programs: feedEntries },
    committedCount: C
  });
  assert.equal(d.use, "feed");
});

test("source: duplicate canonical programme id → committed fallback", () => {
  const feedEntries = Array.from({ length: C + 5 }, (_, i) => canonicalRow(i, "programme"));
  feedEntries[1].id = feedEntries[0].id;
  const d = chooseCatalogSource({ feedUrl: "u", trusted: true, data: { programs: feedEntries }, committedCount: C });
  assert.equal(d.use, "committed");
  if (d.use === "committed") assert.match(d.reason, /dubleeritud programmi id/);
});

test("source: malformed canonical programme id → committed fallback", () => {
  const feedEntries = Array.from({ length: C + 5 }, (_, i) => canonicalRow(i, "programme"));
  feedEntries[0].id = "not a canonical id";
  const d = chooseCatalogSource({ feedUrl: "u", trusted: true, data: { programs: feedEntries }, committedCount: C });
  assert.equal(d.use, "committed");
  if (d.use === "committed") assert.match(d.reason, /vigane programmi id/);
});

test("source: AMOS programme id accepts underscore", () => {
  const feedEntries = Array.from({ length: C + 5 }, (_, i) => canonicalRow(i, "underscore"));
  feedEntries[0].id = "programme_ref_1";
  const d = chooseCatalogSource({ feedUrl: "u", trusted: true, data: { programs: feedEntries }, committedCount: C });
  assert.equal(d.use, "feed");
});

test("source: AMOS programme id over 121 characters → committed fallback", () => {
  const feedEntries = Array.from({ length: C + 5 }, (_, i) => canonicalRow(i, "length"));
  feedEntries[0].id = "a".repeat(122);
  const d = chooseCatalogSource({ feedUrl: "u", trusted: true, data: { programs: feedEntries }, committedCount: C });
  assert.equal(d.use, "committed");
  if (d.use === "committed") assert.match(d.reason, /vigane programmi id/);
});

test("source: missing or null canonical programme id → committed fallback", () => {
  for (const missingValue of [undefined, null]) {
    const feedEntries = Array.from({ length: C + 5 }, (_, i) => canonicalRow(i, "required"));
    if (missingValue === undefined) delete feedEntries[0].id;
    else feedEntries[0].id = missingValue;
    const d = chooseCatalogSource({ feedUrl: "u", trusted: true, data: { programs: feedEntries }, committedCount: C });
    assert.equal(d.use, "committed");
    if (d.use === "committed") assert.match(d.reason, /puuduv programmi id/);
  }
});

test("LKG feed: AMOS stable-JSON contentHash recomputes exactly", () => {
  assert.equal(declaredContentHashError(lkgFeed), null);
  assert.equal(recomputeCatalogContentHash(lkgFeed), lkgFeed.contentHash);
});

test("feed hash: one programme fact change with old declared hash is rejected", () => {
  const altered = {
    ...lkgFeed,
    programs: lkgFeed.programs.map((program, index) => index === 0 ? { ...program, name: `${program.name} muutunud` } : program)
  };
  assert.match(declaredContentHashError(altered) ?? "", /stable-JSON/);
});

test("feed transport: only application/json (with optional charset) is accepted", () => {
  assert.equal(matchesJsonContentType("application/json; charset=utf-8"), true);
  assert.equal(matchesJsonContentType("application/json"), true);
  assert.equal(matchesJsonContentType("application/ld+json"), false);
  assert.equal(matchesJsonContentType(null), false);
});

// ── retired[] (AMOS-measured withdrawal) — non-regression accounts for it ────
const retiredRow = (i, activeSet) => {
  let id = `retired-${i}`;
  while (activeSet.has(id)) id = `${id}-x`;
  return {
    id,
    name: `Programm ${i}`,
    provider: "X",
    providerType: "ülikool",
    field: "muu",
    url: "https://example.ee/programm",
    withdrawnOn: "2026-08-18"
  };
};
// `chooseCatalogSource`'i tasandi testid (erinevalt paljasest `retiredEntriesError`-ist)
// peavad simuleerima ka IDENTITEEDI kontrolli: retired[] id peab kuuluma
// `committedKnownIds` hulka (programmid, mida sait on VAREM kommititult tundnud).
// `retiredRow(1, ...)`/`retiredRow(2, ...)` toodavad deterministlikult "retired-1"/
// "retired-2" — need "teatakse eelnevalt" fixture'ites, kus test ei uuri identiteeti ennast.
const KNOWN_RETIRED_TEST_IDS = new Set(["retired-1", "retired-2"]);

test("retiredEntriesError: a well-formed retired array is valid", () => {
  const retired = [retiredRow(1, new Set())];
  assert.equal(retiredEntriesError(retired, new Set()), null);
});

test("retiredEntriesError: an unlisted key (e.g. summary) rejects the whole row", () => {
  const retired = [{ ...retiredRow(1, new Set()), summary: "leaked prose" }];
  assert.match(retiredEntriesError(retired, new Set()) ?? "", /lubamatu väli/);
});

test("retiredEntriesError: malformed id rejects", () => {
  const retired = [{ ...retiredRow(1, new Set()), id: "not a canonical id" }];
  assert.match(retiredEntriesError(retired, new Set()) ?? "", /id on vigane/);
});

test("retiredEntriesError: duplicate ids within retired[] reject", () => {
  const a = retiredRow(1, new Set());
  const b = { ...retiredRow(2, new Set()), id: a.id };
  assert.match(retiredEntriesError([a, b], new Set()) ?? "", /dubleeritud retired id/);
});

test("retiredEntriesError: an id colliding with an active programme rejects (tombstone XOR live, never both)", () => {
  const row = retiredRow(1, new Set());
  assert.match(retiredEntriesError([row], new Set([row.id])) ?? "", /kattub aktiivse/);
});

for (const [field, bad, matcher] of [
  ["providerType", "school", /providerType/],
  ["field", "made up field", /field/],
  ["url", "ftp://example.ee", /url/],
  ["withdrawnOn", "18.08.2026", /withdrawnOn/]
]) {
  test(`retiredEntriesError: invalid ${field} rejects`, () => {
    const row = { ...retiredRow(1, new Set()), [field]: bad };
    assert.match(retiredEntriesError([row], new Set()) ?? "", matcher);
  });
}

test("source: an EXPLAINED decrease (active drops, retired[] accounts for exactly the gap) → feed accepted", () => {
  // The actual production shape: C active programmes shrink to C-1, but the
  // missing one reappears in retired[] with a measured withdrawal. Active +
  // retired covers the committed floor exactly — this must NOT fall back.
  const active = Array.from({ length: C - 1 }, (_, i) => canonicalRow(i));
  const activeIds = new Set(active.map((p) => p.id));
  const retired = [retiredRow(1, activeIds)];
  const d = chooseCatalogSource({
    feedUrl: "u",
    trusted: true,
    data: { programs: active, retired },
    committedCount: C,
    committedKnownIds: KNOWN_RETIRED_TEST_IDS
  });
  assert.equal(d.use, "feed", "an explained withdrawal must not trigger the non-regression fallback");
  if (d.use === "feed") {
    assert.equal(d.entries.length, C - 1);
    assert.equal(d.retired.length, 1);
  }
});

test("source: an UNEXPLAINED decrease still rejects even though retired[] is present but too small", () => {
  // Two active entries vanish, but only one is accounted for in retired[] —
  // the guard must still catch the unexplained one, proving it isn't a bare
  // count comparison that a coincidental retired[] entry could satisfy by luck.
  const active = Array.from({ length: C - 2 }, (_, i) => canonicalRow(i));
  const activeIds = new Set(active.map((p) => p.id));
  const retired = [retiredRow(1, activeIds)];
  const d = chooseCatalogSource({
    feedUrl: "u",
    trusted: true,
    data: { programs: active, retired },
    committedCount: C,
    committedKnownIds: KNOWN_RETIRED_TEST_IDS
  });
  assert.equal(d.use, "committed", "active + retired still short of the committed floor must reject");
  if (d.use === "committed") assert.match(d.reason, /kaotaks kirjeid/);
});

test("source: an UNEXPLAINED decrease with NO retired[] at all still rejects (retired[] is optional, not a loophole)", () => {
  const active = Array.from({ length: C - 1 }, (_, i) => canonicalRow(i));
  const d = chooseCatalogSource({ feedUrl: "u", trusted: true, data: { programs: active }, committedCount: C });
  assert.equal(d.use, "committed");
  if (d.use === "committed") assert.match(d.reason, /kaotaks kirjeid/);
});

test("source: a malformed retired[] row (forbidden extra field) rejects the whole trusted feed", () => {
  const active = Array.from({ length: C - 1 }, (_, i) => canonicalRow(i));
  const activeIds = new Set(active.map((p) => p.id));
  const retired = [{ ...retiredRow(1, activeIds), goalText: "leaked prose" }];
  const d = chooseCatalogSource({ feedUrl: "u", trusted: true, data: { programs: active, retired }, committedCount: C });
  assert.equal(d.use, "committed");
  if (d.use === "committed") assert.match(d.reason, /retired\[\] on vigane/);
});

test("source: a retired id colliding with a live active id rejects the whole trusted feed", () => {
  const active = Array.from({ length: C + 5 }, (_, i) => canonicalRow(i));
  const retired = [{ ...retiredRow(1, new Set()), id: active[0].id }];
  const d = chooseCatalogSource({ feedUrl: "u", trusted: true, data: { programs: active, retired }, committedCount: C });
  assert.equal(d.use, "committed");
  if (d.use === "committed") assert.match(d.reason, /kattub aktiivse/);
});

test("source: retired[] surviving unchanged alongside a growing feed is still accepted (not just the boundary case)", () => {
  const active = Array.from({ length: C + 10 }, (_, i) => canonicalRow(i));
  const activeIds = new Set(active.map((p) => p.id));
  const retired = [retiredRow(1, activeIds), retiredRow(2, activeIds)];
  const d = chooseCatalogSource({
    feedUrl: "u",
    trusted: true,
    data: { programs: active, retired },
    committedCount: C,
    committedKnownIds: KNOWN_RETIRED_TEST_IDS
  });
  assert.equal(d.use, "feed");
  if (d.use === "feed") assert.equal(d.retired.length, 2);
});

test("source: retired[] id never previously known (fabricated) rejects the whole trusted feed, even when the arithmetic floor is met", () => {
  // The exact incident class this guard exists to catch: N real active
  // programmes silently vanish, and retired[] is padded with N fabricated
  // rows (ids/providers the site never committed) that satisfy the bare
  // active+retired>=committedCount arithmetic. Identity linkage must reject
  // this — a retired id must be a programme the committed snapshot already
  // knew about (active or already-retired), not an invented string.
  const DROPPED = 5;
  const active = Array.from({ length: C - DROPPED }, (_, i) => canonicalRow(i));
  const retired = Array.from({ length: DROPPED }, (_, i) => ({
    id: `fabricated-${i}`,
    name: `Väljamõeldud programm ${i}`,
    provider: "Fake Kool",
    providerType: "ülikool",
    field: "muu",
    url: "https://example.ee/fabricated",
    withdrawnOn: "2026-08-18"
  }));
  const d = chooseCatalogSource({
    feedUrl: "u",
    trusted: true,
    data: { programs: active, retired },
    committedCount: C,
    committedKnownIds // the REAL module export — none of "fabricated-0..4" are in it
  });
  assert.equal(d.use, "committed", "a feed padding retired[] with unknown ids must be rejected, not accepted");
  if (d.use === "committed") assert.match(d.reason, /tundmatu programmi/);
});

test("source: a retired id already known from a PRIOR withdrawal (carried forward) is accepted", () => {
  // committedKnownIds covers both currently-active AND already-retired ids —
  // a feed that keeps re-reporting a programme retired in an earlier cycle
  // must not be rejected just because that id is no longer active anywhere.
  const priorRetiredId = "already-retired-earlier";
  const knownIds = new Set([...KNOWN_RETIRED_TEST_IDS, priorRetiredId]);
  const active = Array.from({ length: C }, (_, i) => canonicalRow(i));
  const activeIds = new Set(active.map((p) => p.id));
  const retired = [{ ...retiredRow(1, activeIds), id: priorRetiredId }];
  const d = chooseCatalogSource({
    feedUrl: "u",
    trusted: true,
    data: { programs: active, retired },
    committedCount: C,
    committedKnownIds: knownIds
  });
  assert.equal(d.use, "feed", "an id already known as retired from a prior cycle must be accepted");
});

test("committed LKG feed: retired[] wiring matches the raw committed JSON (whatever it says today)", () => {
  // This documents TODAY's data only (this specific withdrawal was resolved via
  // the old hand-edit path before this mechanism existed). It must never be
  // read as "retired[] must be 0/empty" — that would forbid the mechanism from
  // ever being used: the day AMOS ships a real retired[] entry, an assertion
  // hardcoding 0 here would fail the build for the CORRECT, intended outcome.
  // So this only checks internal consistency, never a specific count — but it
  // cross-checks against the RAW imported `lkgFeed` JSON, not against another
  // export (`committedRetired`) that index.ts defines as a direct alias of
  // `committedRetiredCount`. `committedRetiredCount === committedRetired.length`
  // would be a tautology (both sides trace to the same one-line definition in
  // index.ts) that passes even if the JSON -> `committedRetired` wiring silently
  // dropped a real retired[] row — it would prove nothing. Comparing against the
  // raw JSON actually exercises that wiring. The general parsing rule (absence
  // -> [], presence -> parsed and usable) is proven with fixtures against the
  // real committed-snapshot loader in scripts/committed-lkg-retired.test.mjs.
  const rawRetiredIds = (lkgFeed.retired ?? []).map((r) => r.id).sort();
  assert.equal(committedRetiredCount, rawRetiredIds.length);
  assert.deepEqual(committedRetired.map((r) => r.id).sort(), rawRetiredIds);
  assert.deepEqual(catalogRetired.map((r) => r.id).sort(), rawRetiredIds);
});

test("catalogRetired never leaks into the active catalog (count, list, or slug collision)", () => {
  const activeIds = new Set(catalog.map((e) => e.id));
  for (const r of catalogRetired) {
    assert.ok(!activeIds.has(r.id), `retired id ${r.id} must not also be an active catalog id`);
  }
  // No duplicate ids in the built active catalog — true regardless of which
  // source (committed/feed) produced it, so it still holds once a trusted
  // feed can legitimately grow the active set beyond the committed floor.
  assert.equal(new Set(catalog.map((e) => e.id)).size, catalog.length, "active catalog must not contain duplicate ids");
  // `catalog.length === committedActiveCount` ONLY holds because `node --test`
  // has no `import.meta.env`, so this module always resolves `catalogSource`
  // to "committed" here (verified: FEED_URL/FEED_TRUSTED are always undefined
  // under plain node). It is NOT a general invariant — once a trusted, growing
  // AMOS feed legitimately adds newly-approved programmes beyond the committed
  // floor (the 41-pending-approval scenario this PR's id-churn fix exists to
  // allow), `catalog.length` will correctly exceed `committedActiveCount`. Kept
  // here only as a same-harness regression check for a same-file leak bug
  // (e.g. accidentally concatenating `catalogRetired` into `catalog`).
  if (catalogSource === "committed") {
    assert.equal(catalog.length, committedActiveCount, "retired entries must never inflate the active catalog count");
  }
});

test("committedKnownIds covers every real committed active + retired id (the identity-linkage base set)", () => {
  for (const entry of catalog) {
    assert.ok(committedKnownIds.has(entry.id), `committedKnownIds must contain active catalog id ${entry.id}`);
  }
  for (const r of catalogRetired) {
    assert.ok(committedKnownIds.has(r.id), `committedKnownIds must contain retired id ${r.id}`);
  }
});

// Visible during the build so the chosen source + counts are auditable in logs.
console.log(
  `[catalog-floor] source=${catalogSource} | committed LKG: ${canonicalCount} entries` +
    ` | historical EHIS floor: ${legacyEhisFloor} (${withdrawnEhisMatches} left with retired[]) | built: ${builtCount} entries / ${builtMatches} EHIS matches`
);
