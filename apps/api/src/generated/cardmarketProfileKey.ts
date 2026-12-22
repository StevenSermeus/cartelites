// Generated from packages/domain/src/cardmarketProfileKey.ts. Do not edit.
export function canonicalCardmarketUrl(value: string): string {
  const url = new URL(value);
  const id = url.searchParams.get("idProduct");
  if (id && /^[1-9]\d*$/.test(id))
    return `https://www.cardmarket.com/en/Pokemon/Products?idProduct=${id}`;
  const path = url.pathname.replace(/^\/[a-z]{2}\//, "/en/").replace(/\/$/, "");
  return `https://www.cardmarket.com${path}`;
}

export function canonicalCardmarketLanguage(value: string): string {
  const token = value.trim().toLowerCase().replace(/_/g, "-");
  if (token === "zhhans" || token === "zh-hans" || token === "zh-cn")
    return "zh-hans";
  if (token === "zhhant" || token === "zh-hant" || token === "zh-tw")
    return "zh-hant";
  if (token === "pt-br" || token === "pt-pt") return "pt";
  return token;
}

export function canonicalCardmarketFlags(values: string[] = []): string[] {
  const normalize = (value: string) => {
    const token = value
      .trim()
      .toLowerCase()
      .replace(/[\s_-]/g, "");
    return token === "firstedition" || token === "1stedition"
      ? "firstEdition"
      : token;
  };
  return [...new Set(values.map(normalize).filter(Boolean))].sort();
}

export function cardmarketProfileKey(input: {
  url: string;
  language: string;
  finish: string;
  flags?: string[];
}): string {
  const language = canonicalCardmarketLanguage(input.language);
  const finish = input.finish.trim().toLowerCase();
  const flags = canonicalCardmarketFlags(input.flags);
  const policy = language === "fr" ? "be_fr" : "all";
  return JSON.stringify([
    canonicalCardmarketUrl(input.url),
    language,
    finish,
    flags,
    "EUR",
    policy,
    1,
  ]);
}
