export function inputFields(input) {
  if (typeof input !== "object" || input === null) {
    return {}
  }
  return input
}

export function shorten(text, limit) {
  if (text.length <= limit) {
    return text
  }
  return text.slice(0, limit) + `…[truncated ${text.length - limit} chars]`
}

export function toolSummary(event) {
  const input = JSON.stringify(event.input)
  return `${event.tool} ${shorten(input === undefined ? "{}" : input, 800)}`
}

export function toolResource(event) {
  const input = inputFields(event.input)
  if (typeof input.path === "string") {
    return input.path
  }
  if (typeof input.url === "string") {
    return input.url
  }
  if (typeof input.command === "string") {
    return input.command
  }
  return event.tool
}

export function outputText(result) {
  const content = result.content
  if (typeof content === "string") {
    return content
  }
  if (!Array.isArray(content)) {
    return ""
  }

  const texts = []
  for (const part of content) {
    if (part.type === "text") {
      texts.push(part.text)
    }
  }
  return texts.join("\n")
}

export function replaceOutput(result, text) {
  result.content = text
  const metadata = result.metadata === undefined || result.metadata === null ? {} : result.metadata
  metadata.decision_guard_redacted = true
  result.metadata = metadata
}
