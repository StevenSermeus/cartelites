import assert from "node:assert/strict";
import test from "node:test";
import { convexTest } from "convex-test";
import { defineSchema, makeFunctionReference } from "convex/server";
import { catalogTables } from "../shared/catalogSchema";
import { cardmarketRefreshTables, marketTables } from "../shared/marketCapture";
import { cardmarketProfileKey } from "../../packages/domain/src/cardmarketProfileKey";

const schema = defineSchema({
  ...marketTables,
  ...cardmarketRefreshTables,
  ...catalogTables,
});
const dispatch = makeFunctionReference<"mutation">(
  "cardmarketRefresh:dispatch",
);

for (const model of ["legacy", "canonical"]) {
  test(`${model}: on-demand finish trust comes from the published exact product and language mapping`, async () => {
    const modules =
      model === "legacy"
        ? {
            "./functions/cardmarketRefresh.ts": () =>
              import("../functions/cardmarketRefresh"),
            "./functions/_generated/server.js": () =>
              import("../functions/_generated/server.js"),
          }
        : {
            "./functions/cardmarketRefresh.ts": () =>
              import("../rebuild/functions/cardmarketRefresh"),
            "./functions/_generated/server.js": () =>
              import("../rebuild/functions/_generated/server.js"),
          };
    const db = convexTest(schema, modules);
    await db.run(async (ctx) => {
      await ctx.db.insert("catalogSources", {
        id: "pokemon",
        gameId: "pokemon",
        attribution: "test",
        languages: ["fr"],
        publishedGeneration: "g1",
        publishedVersion: "v1",
        updatedAt: Date.now(),
      });
      await ctx.db.insert("catalogCards", {
        kind: "card",
        id: "card-1",
        gameId: "pokemon",
        language: "fr",
        finish: "regular",
        edition: "first-edition",
        variant: "regular",
        generation: "g1",
        sourceId: "pokemon",
        digest: "d1",
      });
      await ctx.db.insert("catalogExternalRefs", {
        kind: "externalRef",
        id: "ref-1",
        gameId: "pokemon",
        language: "fr",
        provider: "cardmarket",
        targetId: "card-1",
        targetKind: "card",
        externalId: "869837",
        generation: "g1",
        sourceId: "pokemon",
        digest: "d2",
      });
    });
    const ensure = async (id: number, flags: string[]) => {
      const productUrl = `https://www.cardmarket.com/en/Pokemon/Products?idProduct=${id}`;
      return db.mutation(dispatch, {
        operation: "ensure",
        payload: {
          key: cardmarketProfileKey({
            url: productUrl,
            language: "fr",
            finish: "regular",
            flags,
          }),
          productUrl,
          cardName: "Psyduck",
          language: "fr",
          finish: "regular",
          flags,
          condition: "NM",
          ownerId: "owner-a",
          priority: 10,
        },
      }) as Promise<any>;
    };
    await ensure(869837, ["firstEdition"]);
    await ensure(123456, []);
    const profiles = await db.run((ctx) =>
      ctx.db.query("marketRefreshProfiles").collect(),
    );
    const mapped = profiles.find((row) => row.productUrl.endsWith("869837"));
    const unknown = profiles.find((row) => row.productUrl.endsWith("123456"));
    assert.equal(mapped?.finishEvidence, "catalogue_printing");
    assert.equal(mapped?.mappingState, "verified");
    assert.equal(unknown?.finishEvidence, "unknown");
    assert.equal(unknown?.mappingState, "mapping_required");
  });
}
