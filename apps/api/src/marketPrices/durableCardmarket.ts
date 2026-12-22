import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";
import {
  cardmarketProfileKey,
  canonicalCardmarketFlags,
  canonicalCardmarketLanguage,
  canonicalCardmarketUrl,
} from "../generated/cardmarketProfileKey.js";
import type {
  MarketPriceQuery,
  MarketPriceResult,
} from "../generated/marketPrices.js";
import { env } from "../env.js";
import { cardmarketProductUrl } from "./cardmarket.js";

const execute = makeFunctionReference<"action">(
  "cardmarketRefreshService:execute",
);
type Operation = "ensure" | "history" | "jobStatus";
type Invoke = (
  operation: Operation,
  payload: Record<string, unknown>,
  secret: string,
) => Promise<any>;
const invokeConvex: Invoke = (operation, payload, secret) =>
  new ConvexHttpClient(env.CONVEX_URL).action(execute, {
    secret,
    operation,
    payload,
  });
const ref = (id: string) => `${id}`;

const supportedLanguages = new Set([
  "fr",
  "en",
  "de",
  "it",
  "es",
  "ja",
  "pt",
  "ru",
  "ko",
  "zh-hans",
  "zh-hant",
]);
const supportedFinishes = new Set(["regular", "holo", "reverse"]);

export function createDurableCardmarketService(
  options: {
    secret?: string;
    invoke?: Invoke;
    now?: () => number;
  } = {},
) {
  const secret = options.secret ?? env.CARDMARKET_API_SERVICE_SECRET;
  const invoke = options.invoke ?? invokeConvex;
  const clock = options.now ?? Date.now;

  async function result(
    query: MarketPriceQuery,
    ownerId = "unknown",
  ): Promise<MarketPriceResult> {
    const now = clock();
    const base = {
      source: "cardmarket" as const,
      provider: "cardmarket_public" as const,
      query: query.query,
      mode: "active" as const,
      page: 1,
      nextPage: null,
      nextCursor: null,
      fetchedAt: new Date(now).toISOString(),
      cached: true,
      listings: [] as MarketPriceResult["listings"],
      limitations: [] as string[],
    };
    if (!secret)
      return {
        ...base,
        status: "unavailable",
        message: "Le service Cardmarket durable n’est pas configuré.",
      };
    if (
      !query.productUrl ||
      !query.language ||
      !query.condition ||
      !query.finish
    ) {
      return {
        ...base,
        status: "unsupported",
        message:
          "Choisissez une fiche produit exacte, sa langue imprimée, sa finition et son état avant de consulter les offres.",
      };
    }
    if (query.gradingCompany || query.grade) {
      return {
        ...base,
        status: "unsupported",
        message:
          "Les annonces Cardmarket pour cartes gradées ne sont pas incluses dans cette référence.",
      };
    }
    const language = canonicalCardmarketLanguage(query.language);
    const finish = query.finish;
    if (!supportedLanguages.has(language) || !supportedFinishes.has(finish)) {
      return {
        ...base,
        status: "unsupported",
        message:
          "Langue imprimée ou finition non prise en charge pour une comparaison Cardmarket exacte.",
      };
    }
    let url: string;
    try {
      url = canonicalCardmarketUrl(cardmarketProductUrl(query.productUrl));
    } catch {
      return {
        ...base,
        status: "unsupported",
        message: "Lien produit Cardmarket invalide.",
      };
    }
    if (!new URL(url).searchParams.has("idProduct")) {
      return {
        ...base,
        status: "unsupported",
        message:
          "Choisissez un identifiant produit Cardmarket vérifié dans le catalogue.",
      };
    }
    const condition = query.condition;
    const flags = canonicalCardmarketFlags(query.variantFlags ?? []);
    const key = cardmarketProfileKey({ url, language, finish, flags });
    try {
      const data = await invoke(
        "ensure",
        {
          key,
          productUrl: url,
          cardName: query.query.slice(0, 200),
          language,
          finish,
          flags,
          condition,
          priority: 10,
          ownerId,
        },
        secret,
      );
      if (data?.quotaExceeded) {
        return {
          ...base,
          condition,
          language,
          finish,
          status: "unavailable",
          message:
            "La limite quotidienne de nouvelles comparaisons Cardmarket est atteinte.",
          limitations: [`quota ${data.quotaLimit}`],
        };
      }
      const current = data.current;
      const age = current
        ? Math.max(0, Math.floor((now - current.observedAt) / 1000))
        : null;
      const listings =
        current?.offers?.map((offer: any) => ({
          id: offer.listingId,
          source: "cardmarket",
          provider: "cardmarket_public",
          title: offer.sellerName || query.query,
          sellerName: offer.sellerName,
          url: `${url}#articleRow${encodeURIComponent(offer.listingId)}`,
          imageUrl: null,
          state: "active",
          format: "fixed_price",
          price: { amountMinor: offer.priceMinor, currency: "EUR" },
          priceRange: null,
          priceBasis: "asking",
          shipping: null,
          buyerProtectionFee: null,
          totalBeforeShipping: null,
          soldAt: null,
          condition,
          language: query.language,
          gradingCompany: null,
          grade: null,
          collectorNumber: query.collectorNumber ?? null,
          setName: query.setName ?? null,
          sellerCountry: offer.sellerCountry,
          sellerSalesCount: offer.sellerSalesCount,
          sellerSalesDisplay: offer.sellerSalesDisplay,
          sellerComment: offer.comment,
          sellerQuantity: offer.quantity,
          commentTruncated: offer.commentTruncated,
          match: {
            language: "match",
            gradingCompany: "unknown",
            grade: "unknown",
            collectorNumber: "unknown",
            setName: "unknown",
          },
          matchConfidence: "candidate",
          matchReasons: [],
          warnings: ["Prix demandé, hors frais de port."],
        })) ?? [];
      const emptyResult =
        current?.coverage === "exhausted" && current.offers.length === 0;
      const freshnessLimit = emptyResult ? 2 * 3600 : 24 * 3600;
      const stale = age !== null && age > freshnessLimit;
      const hardStale = age !== null && age > 7 * 86_400;
      return {
        ...base,
        condition,
        language: query.language,
        finish,
        listings: hardStale ? [] : listings,
        status: hardStale
          ? "pending"
          : current
            ? listings.length
              ? "ready"
              : current.coverage === "exhausted"
                ? "empty"
                : "pending"
            : "pending",
        fetchedAt: current
          ? new Date(current.observedAt).toISOString()
          : base.fetchedAt,
        message: hardStale
          ? "Les données enregistrées ont plus de sept jours. Actualisation demandée; aucune ancienne offre n’est présentée comme une référence utilisable."
          : current
            ? `${listings.length} offre(s) enregistrée(s) · couverture ${current.coverage}${stale ? " · données périmées, actualisation demandée" : ""}.`
            : "Actualisation Cardmarket demandée; les offres apparaîtront après collecte.",
        limitations: [
          current?.limitation,
          current?.coverage === "partial"
            ? "Échantillon partiel : le minimum affiché peut ne pas être le moins cher du marché."
            : null,
        ].filter(Boolean) as string[],
        stale: stale || false,
        ...(current
          ? {
              ageSeconds: age!,
              coverage: current.coverage,
              observedAt: new Date(current.observedAt).toISOString(),
            }
          : {}),
        refreshState:
          data.job?.state ??
          data.lastJobState ??
          (stale ? "queued" : "succeeded"),
        refreshJobId: data.jobId
          ? ref(data.jobId)
          : data.lastJobId
            ? ref(data.lastJobId)
            : undefined,
        refreshRetryAt: data.nextRetryAt
          ? new Date(data.nextRetryAt).toISOString()
          : undefined,
        firstPriceVerified: current?.firstPriceVerified ?? false,
      };
    } catch {
      return {
        ...base,
        status: "unavailable",
        message:
          "Le service Cardmarket durable est momentanément indisponible.",
        limitations: ["durable service unavailable"],
      };
    }
  }

  async function jobStatus(jobId: string) {
    if (!secret) return null;
    return invoke("jobStatus", { jobId }, secret) as Promise<{
      id: string;
      state: string;
      attempts: number;
      createdAt: number;
      completedAt: number | null;
      nextEligibleAt: number;
      errorCode: string | null;
      requestCount: number;
    } | null>;
  }

  async function history(query: MarketPriceQuery, ownerId = "unknown") {
    if (
      !secret ||
      !query.productUrl ||
      !query.language ||
      !query.condition ||
      !query.finish
    )
      return null;
    let url: string;
    try {
      url = canonicalCardmarketUrl(cardmarketProductUrl(query.productUrl));
    } catch {
      return null;
    }
    if (!new URL(url).searchParams.has("idProduct")) return null;
    const finish = query.finish;
    const flags = canonicalCardmarketFlags(query.variantFlags ?? []);
    const language = canonicalCardmarketLanguage(query.language);
    if (!supportedLanguages.has(language) || !supportedFinishes.has(finish))
      return null;
    const key = cardmarketProfileKey({ url, language, finish, flags });
    const ensured = await invoke(
      "ensure",
      {
        key,
        productUrl: url,
        cardName: query.query.slice(0, 200),
        language,
        finish,
        flags,
        condition: query.condition,
        priority: 0,
        ownerId,
      },
      secret,
    );
    if (ensured?.quotaExceeded) return null;
    const page = await invoke(
      "history",
      { targetId: ensured.targetId, cursor: query.cursor ?? null, limit: 100 },
      secret,
    );
    return {
      condition: query.condition,
      language: query.language,
      finish,
      priceHistory: (page.points ?? []).map((point: any) => ({
        observedAt: new Date(point.observedAt).toISOString(),
        firstPrice:
          point.firstPriceMinor === null
            ? null
            : { amountMinor: point.firstPriceMinor, currency: "EUR" },
        sampleCount: point.sampleCount,
        coverage: point.coverage,
        firstPriceVerified: point.firstPriceVerified,
      })),
      continueCursor: page.continueCursor,
      isDone: page.isDone,
    };
  }

  return { result, history, jobStatus };
}

const durableService = createDurableCardmarketService();
export const durableCardmarketResult = durableService.result;
export const durableCardmarketHistory = durableService.history;
export const durableCardmarketJobStatus = durableService.jobStatus;
