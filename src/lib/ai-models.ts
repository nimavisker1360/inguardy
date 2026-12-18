// OpenAI Standard (synchronous, no tools). Published rates converted to nano-USD/token.
export const luna = "gpt-6-luna";
export const sol = "gpt-6.2-sol";
export const astra = "gpt-6.3-astra";
export const modelIds = [luna, sol, astra] as const;
export type ModelId = (typeof modelIds)[number];
export const pricingVersion = "openai-standard-2026-12-18";
const standard = {
  [luna]: { input: 100, cached: 10, write30: 125, write12: 250, output: 500 },
  [sol]: {
    input: 2000,
    cached: 100,
    write30: 2500,
    write12: 5000,
    output: 10000,
  },
  [astra]: {
    input: 8000,
    cached: 400,
    write30: 10000,
    write12: 20000,
    output: 40000,
  },
} as const;
export const priceVersions = { [pricingVersion]: standard };
export const modelRegistry = modelIds.map((id, index) => ({
  id,
  displayName: ["GPT-6 Luna", "GPT-6.2 Sol", "GPT-6.3 Astra"][index],
  level: index + 1,
  provider: "OpenAI",
  availability: "listed",
  // One synthetic, schema-constrained Responses call per ID. No vision validation.
  executionVerified: true,
  lastVerified: "2026-12-18",
  deprecated: false,
  text: true,
  image: true,
  structured: true,
  context: 1050000,
  maxOutput: 128000,
  pricingVersion,
  rates: {
    ...priceVersions[pricingVersion][id],
    longAt: 272000,
    longInput: 2,
    longOutput: 1.5,
  },
  imagePricing: {
    unit: "billable input token",
    nanoUsd: standard[id].input,
    pixelMultiplier: null,
  },
  supportedParameters: [
    "input",
    "instructions",
    "store",
    "max_output_tokens",
    "service_tier",
    "reasoning.effort",
    "text.format",
  ],
  pricingUrl: "https://developers.openai.com/api/docs/pricing",
  docs: "https://developers.openai.com/api/docs/models/" + id,
}));
export function registered(id: string) {
  return modelRegistry.find(
    (m) => m.id === id && !m.deprecated && m.availability === "listed",
  );
}
// Dated identifiers are accepted for rating a response, never for selecting a new model.
export function tariff(model: string, version: string = pricingVersion) {
  if (!Object.hasOwn(priceVersions, version)) return;
  const entry = registered(model.replace(/-\d{4}-\d\d-\d\d$/, ""));
  if (!entry) return;
  const rates = priceVersions[version as keyof typeof priceVersions][entry.id];
  if (
    !rates ||
    !Object.values(rates).every((n) => Number.isSafeInteger(n) && n > 0)
  )
    return;
  return { ...rates, longAt: 272000, longInput: 2, longOutput: 1.5 };
}
