/**
 * /docs/features shares as itself, not as the home page.
 * Run with `npx tsx --test scripts/docs-og.test.ts`.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { metadata } from "../src/app/docs/features/page"

test("/docs/features has its own Open Graph and Twitter card", () => {
  const og = metadata.openGraph as { title: string; description: string; url: string; images: string[] }
  const twitter = metadata.twitter as { card: string; title: string; description: string; images: string[] }
  assert.equal(og.url, "https://openaffiliate.dev/docs/features")
  assert.deepEqual(og.images, ["/opengraph-image"])
  assert.deepEqual(twitter.images, ["/opengraph-image"])
  assert.equal(twitter.card, "summary")
  for (const card of [og, twitter]) {
    assert.match(card.title, /^Features/)
    assert.equal(card.description, metadata.description)
  }
})
