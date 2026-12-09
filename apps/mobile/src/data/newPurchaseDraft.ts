import { type PurchaseDraft } from "./apiRepository";
export const emptyDraft = (): PurchaseDraft => ({
  key: `${Date.now()}-${Math.random()}`,
  name: "",
  series: "",
  identifier: "",
  marketValue: "",
  discountPercent: "70",
  askingPrice: "",
  askingPriceTouched: false,
  photo: null,
  language: "fr",
  condition: "NM",
  catalogueImageUrl: "",
  cardSearch: "",
  cardResults: [],
  availableLanguages: ["fr"],
});
