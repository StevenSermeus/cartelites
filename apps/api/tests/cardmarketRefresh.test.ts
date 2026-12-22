import test from "node:test";
import assert from "node:assert/strict";
import { cardmarketProductUrl } from "../src/marketPrices/cardmarket.js";
import { marketPriceQuerySchema } from "../src/marketPrices/index.js";
import {
  cardmarketProfileKey,
  canonicalCardmarketFlags,
  canonicalCardmarketUrl,
} from "../src/generated/cardmarketProfileKey.js";

test("numeric Cardmarket product references accept only a single positive idProduct", () => {
  assert.equal(
    cardmarketProductUrl(
      "https://www.cardmarket.com/en/Pokemon/Products?idProduct=869837",
    ),
    "https://www.cardmarket.com/en/Pokemon/Products?idProduct=869837",
  );
  for (const value of [
    "https://www.cardmarket.com/en/Pokemon/Products?idProduct=0",
    "https://www.cardmarket.com/en/Pokemon/Products?idProduct=869837&foo=1",
    "https://evil.example/en/Pokemon/Products?idProduct=869837",
  ])
    assert.throws(() => cardmarketProductUrl(value));
});

test("durable query validates exact condition, variant and numeric URL", () => {
  const parsed = marketPriceQuerySchema.parse({
    source: "cardmarket",
    mode: "active",
    query: "Psyduck",
    language: "fr",
    condition: "MT",
    finish: "reverse",
    variantFlags: "signed,altered",
    productUrl:
      "https://www.cardmarket.com/en/Pokemon/Products?idProduct=869837",
  });
  assert.deepEqual(parsed.variantFlags, ["signed", "altered"]);
  assert.equal(parsed.condition, "MT");
  assert.equal(
    marketPriceQuerySchema.safeParse({
      source: "cardmarket",
      query: "x",
      productUrl:
        "https://www.cardmarket.com/en/Pokemon/Products?idProduct=869837&x=1",
    }).success,
    false,
  );
  assert.equal(
    marketPriceQuerySchema.safeParse({
      source: "cardmarket",
      query: "x",
      finish: "foil",
    }).success,
    false,
  );
  assert.equal(
    marketPriceQuerySchema.safeParse({
      source: "cardmarket",
      query: "x",
      productUrl:
        "https://www.cardmarket.com/en/Pokemon/Products/Ascended-Heroes/Psyduck-V2-ASC226",
    }).success,
    false,
  );
});

test("profile key matches numeric aliases and excludes exact condition", () => {
  assert.equal(
    canonicalCardmarketUrl(
      "https://www.cardmarket.com/fr/Pokemon/Products?idProduct=869837",
    ),
    "https://www.cardmarket.com/en/Pokemon/Products?idProduct=869837",
  );
  assert.equal(
    cardmarketProfileKey({
      url: "https://www.cardmarket.com/fr/Pokemon/Products?idProduct=869837",
      language: "fr",
      finish: "regular",
    }),
    cardmarketProfileKey({
      url: "https://www.cardmarket.com/en/Pokemon/Products?idProduct=869837",
      language: "FR",
      finish: "REGULAR",
      flags: [],
    }),
  );
  assert.deepEqual(
    canonicalCardmarketFlags(["altered", "first-edition", "altered"]),
    ["altered", "firstEdition"],
  );
  assert.equal(
    cardmarketProfileKey({
      url: "https://www.cardmarket.com/en/Pokemon/Products?idProduct=869837",
      language: "fr",
      finish: "regular",
      flags: ["altered", "firstEdition"],
    }),
    cardmarketProfileKey({
      url: "https://www.cardmarket.com/en/Pokemon/Products?idProduct=869837",
      language: "fr",
      finish: "regular",
      flags: ["first-edition", "altered", "altered"],
    }),
  );
});
