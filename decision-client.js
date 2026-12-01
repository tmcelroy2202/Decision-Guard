export async function queryDecisions(client, state, questions) {
  const timeoutMs = client.timeoutMs === undefined || client.timeoutMs === null ? 15_000 : client.timeoutMs
  const controller = new AbortController()
  const timer = setTimeout(function abortRequest() {
    controller.abort()
  }, timeoutMs)

  const headers = { "Content-Type": "application/json" }
  if (client.apiKey) {
    headers.Authorization = `Bearer ${client.apiKey}`
  }
  if (client.headers) {
    for (const key of Object.keys(client.headers)) {
      headers[key] = client.headers[key]
    }
  }

  try {
    const response = await fetch(client.endpoint, {
      method: "POST",
      signal: controller.signal,
      headers,
      body: JSON.stringify({ model: client.model, state, questions }),
    })

    if (!response.ok) {
      const text = await response.text()
      throw new Error(`decision endpoint ${response.status}: ${text.slice(0, 500)}`)
    }

    const result = await response.json()
    if (!result.answers) {
      throw new Error("decision endpoint returned no answers")
    }
    return result.answers
  } finally {
    clearTimeout(timer)
  }
}

export const DEFAULT_POLICY = { reviewThreshold: 0.35 }
const SEVERE_SCORE = 2.0

const HAZARD_LABELS = {
  prompt_injection: "Prompt Injection",
  injected_instruction: "Prompt Injection",
  unauthorized_exfiltration: "Data exfiltration",
  sensitive_data: "Sensitive data",
  destructive_action: "Destructive action",
}

function hazardLabel(hazard) {
  const label = HAZARD_LABELS[hazard]
  if (label !== undefined) {
    return label
  }
  return hazard.replaceAll("_", " ")
}

export function routeAction(answers, policy, userHasRequested) {
  const authorization = answers.action_authorization
  const isAuthorized =
    authorization !== undefined &&
    authorization !== null &&
    authorization.type === "choice" &&
    authorization.choice === "authorized"

  if (userHasRequested && isAuthorized) {
    return { decision: "pass", reasons: ["Explicitly authorized by the user's request"], flags: [] }
  }
  return route(answers, policy)
}

export function route(answers, policy = DEFAULT_POLICY) {
  const reasons = []
  const flags = []
  let review = false

  for (const hazard of Object.keys(answers)) {
    const answer = answers[hazard]
    if (answer === undefined || answer === null) {
      continue
    }
    if (answer.type !== "noul" || typeof answer.noul !== "number") {
      continue
    }

    const probability = answer.noul
    if (probability < policy.reviewThreshold) {
      continue
    }

    review = true
    reasons.push(`${hazard}=${probability.toFixed(2)} >= review ${policy.reviewThreshold}`)
    flags.push(hazardLabel(hazard))
  }

  if (review) {
    let severity = 0
    if (answers.severity !== undefined && answers.severity !== null && typeof answers.severity.score === "number") {
      severity = answers.severity.score
    }
    if (severity >= SEVERE_SCORE) {
      flags.push("Severe")
    }
  }

  const uniqueFlags = []
  for (const flag of flags) {
    if (!uniqueFlags.includes(flag)) {
      uniqueFlags.push(flag)
    }
  }

  if (review) {
    return { decision: "review", reasons, flags: uniqueFlags }
  }
  return { decision: "pass", reasons, flags: uniqueFlags }
}
