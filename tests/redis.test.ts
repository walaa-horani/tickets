import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { getCachedEvents, invalidateEvent, type CatalogEvent } from "@/server/redis/event-cache";
import { createEventIndex, querySearchIndex, writeSearchDocuments } from "@/server/redis/event-search";
import { eventCacheKey } from "@/server/redis/keys";
import { startFakeUpstash } from "./fake-upstash";

const A = "00000000-0000-7000-8000-00000000000a";
const B = "00000000-0000-7000-8000-00000000000b";
const EVENT = "00000000-0000-7000-8000-000000000001";
const OTHER = "00000000-0000-7000-8000-000000000002";

const fake = await startFakeUpstash();
process.env.UPSTASH_REDIS_REST_URL = fake.url;
process.env.UPSTASH_REDIS_REST_TOKEN = "test";
after(() => fake.close());
beforeEach(() => {
  fake.store.clear();
  fake.commands.length = 0;
  fake.state.down = false;
});

const event = (id: string, title: string, priceMinor = 1000): CatalogEvent => ({
  id,
  title,
  category: "Concert",
  status: "PUBLISHED",
  startsAt: new Date("2999-01-01T19:00:00Z"),
  endsAt: new Date("2999-01-01T22:00:00Z"),
  ticketTypes: [{ id: OTHER, name: "Standing", admission: "GENERAL", priceMinor, currency: "EUR" }],
  cachedAt: new Date(),
});
const price = (events: CatalogEvent[]) => events[0]?.ticketTypes[0]?.priceMinor;
const never = () => Promise.reject(new Error("should have come from the cache"));

test("details are cached under tenant:{tenantId}:event:{eventId} with a TTL", async () => {
  await getCachedEvents(A, [EVENT], async () => [event(EVENT, "Jazz")]);
  assert.deepEqual([...fake.store.keys()], [`tenant:${A}:event:${EVENT}`]);
  const set = fake.commands.find(([name]) => name?.toUpperCase() === "SET")?.map((arg) => String(arg).toLowerCase());
  assert.ok(set?.includes("ex") && set.includes("nx"));

  const [cached] = await getCachedEvents(A, [EVENT], never);
  assert.equal(cached?.title, "Jazz");
  assert.ok(cached.startsAt instanceof Date);
});

test("a tenant cannot read another tenant's cached event", async () => {
  await getCachedEvents(A, [EVENT], async () => [event(EVENT, "Jazz")]);
  assert.deepEqual(await getCachedEvents(B, [EVENT], async () => []), []);
});

test("a price change is visible at once", async () => {
  await getCachedEvents(A, [EVENT], async () => [event(EVENT, "Jazz", 1000)]);
  await invalidateEvent(A, EVENT);
  assert.equal(price(await getCachedEvents(A, [EVENT], async () => [event(EVENT, "Jazz", 2000)])), 2000);
});

test("a slow reader cannot put the old price back", async () => {
  await getCachedEvents(A, [EVENT], async () => {
    const old = [event(EVENT, "Jazz", 1000)];
    await invalidateEvent(A, EVENT); // The price changes while this page is still loading.
    return old;
  });
  assert.equal(price(await getCachedEvents(A, [EVENT], async () => [event(EVENT, "Jazz", 2000)])), 2000);
});

test("search finds words in title and category, for one tenant only", async () => {
  await createEventIndex();
  await writeSearchDocuments(A, [EVENT], [event(EVENT, "Harbour Jazz")]);
  await writeSearchDocuments(B, [OTHER], [event(OTHER, "Harbour Jazz")]);
  assert.deepEqual(await querySearchIndex(A, "ja", 10), [EVENT]);
  assert.deepEqual(await querySearchIndex(B, "concert harb", 10), [OTHER]);
  assert.deepEqual(await querySearchIndex(A, "opera", 10), []);
  // Queries are data: syntax in them cannot widen the filter.
  assert.deepEqual(await querySearchIndex(A, `"}},{"tenantId":{"$eq":"${B}"}}`, 10), []);
});

test("the search copy follows the price and disappears when the event is off sale", async () => {
  const key = `search:events:t:${A}:${EVENT}`;
  await writeSearchDocuments(A, [EVENT], [event(EVENT, "Jazz", 2000)]);
  assert.equal(JSON.parse(fake.store.get(key) ?? "{}").priceMinor, 2000);
  await writeSearchDocuments(A, [EVENT], []);
  assert.equal(fake.store.has(key), false);
});

test("without Redis, details come from the database and a failed invalidation is reported", async () => {
  fake.state.down = true;
  assert.equal(price(await getCachedEvents(A, [EVENT], async () => [event(EVENT, "Jazz", 1000)])), 1000);
  await assert.rejects(invalidateEvent(A, EVENT));
});

test("a missing index is an error, not an empty result", async () => {
  fake.indexes.clear();
  await assert.rejects(querySearchIndex(A, "jazz", 10), /pnpm search:index/);
});

test("keys reject anything but UUIDs", () => {
  assert.throws(() => eventCacheKey("*", EVENT));
  assert.throws(() => eventCacheKey(A, `${EVENT}:x`));
});
