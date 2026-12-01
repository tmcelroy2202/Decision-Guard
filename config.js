import { DEFAULT_POLICY } from "./decision-client.js"

const DAY_MS = 24 * 60 * 60 * 1000
const CODIV_ENDPOINT = "https://api.codiv.ai/v1/systemone"
const CODIV_MODEL = "openjev-latest"

function valueOrDefault(value, fallback) {
  if (value === undefined || value === null) {
    return fallback
  }
  return value
}

export function readSettings(pluginOptions, environment = process.env) {
  const contextTTLDays = valueOrDefault(pluginOptions.contextTTLDays, 7)

  return {
    client: {
      endpoint: valueOrDefault(environment.DECISION_ENDPOINT, CODIV_ENDPOINT),
      model: valueOrDefault(environment.DECISION_MODEL, CODIV_MODEL),
      apiKey: environment.DECISION_API_KEY,
      timeoutMs: valueOrDefault(pluginOptions.timeoutMs, 15_000),
    },
    policy: {
      reviewThreshold: valueOrDefault(pluginOptions.reviewThreshold, DEFAULT_POLICY.reviewThreshold),
    },
    screenOutputs: valueOrDefault(pluginOptions.screenOutputs, true),
    maxFileContextChars: valueOrDefault(pluginOptions.maxFileContextChars, 4000),
    maxUserPrompts: valueOrDefault(pluginOptions.maxUserPrompts, 3),
    maxRecentCalls: valueOrDefault(pluginOptions.maxRecentCalls, 8),
    contextTTL: contextTTLDays * DAY_MS,
  }
}
