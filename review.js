import { Tool } from "@opencode/schema/tool"
import { locateEvidence, parseNumberedLine, redactEvidence } from "./evidence.js"
import { shorten, toolResource } from "./tool-data.js"

const REDACTION_UNAVAILABLE =
  "Section-only redaction unavailable: attribution is incomplete or includes earlier context."

export async function createReviewer(host, settings, report) {
  let questionTool

  function captureQuestion(editor) {
    questionTool = undefined
    for (const tool of editor.list()) {
      if (tool.name === "question") {
        questionTool = tool
        break
      }
    }
  }

  await host.tool.transform(captureQuestion)

  return async function review(request) {
    if (!questionTool) {
      throw new Error("Decision Guard requires OpenCode2's question tool")
    }

    let evidence
    try {
      evidence = await locateEvidence(settings.client, reviewSources(request), {
        stage: request.stage,
        reasons: request.reasons,
      })
    } catch (error) {
      report("Evidence selection failed", error)
      evidence = undefined
    }

    const isReadOutput = request.stage === "output" && request.event.tool === "read"
    let canRedact = false
    if (
      request.stage === "output" &&
      evidence !== undefined &&
      evidence.complete === true &&
      evidence.items.length > 0
    ) {
      canRedact = true
      for (const flaggedRange of evidence.items) {
        if (flaggedRange.sourceID !== request.event.id) {
          canRedact = false
          break
        }
      }
    }

    const labels = reviewLabels(request, isReadOutput)
    const description = reviewDescription(request, evidence, canRedact, isReadOutput)
    const options = [
      { label: labels.block, description: "" },
      { label: labels.allow, description: "" },
    ]
    if (canRedact) {
      options.push({ label: labels.redact, description: "" })
    }

    const toolContext = {}
    for (const key of Object.keys(request.event)) {
      toolContext[key] = request.event[key]
    }
    toolContext.signal = new AbortController().signal
    toolContext.progress = async function progress() {}

    const result = await questionTool.execute(
      {
        questions: [
          {
            header: "Decision Guard",
            title: "Decision Guard",
            question: description,
            options,
            custom: false,
          },
        ],
      },
      toolContext,
    )

    const answer = firstAnswer(result)
    if (answer === labels.allow) {
      return request.text
    }
    if (answer === labels.redact && canRedact && evidence !== undefined) {
      return redactEvidence(request.text, evidence.items, request.event.id)
    }
    throw new Tool.Error({ message: "Decision Guard review was not approved" })
  }
}

function reviewLabels(request, isReadOutput) {
  if (request.stage === "before") {
    if (request.command) {
      return { block: "Block the command", allow: "Allow the command" }
    }
    return { block: "Block the tool call", allow: "Allow the action" }
  }

  let block = "Block the whole tool call"
  let redact = "Redact the flagged section, but allow the rest of the output"
  if (isReadOutput) {
    block = "Block the whole read tool call"
    redact = "Redact the flagged section, but allow the rest of the read"
  }
  return { block, allow: "Allow with no censorship", redact }
}

function reviewDescription(request, evidence, canRedact, isReadOutput) {
  const parts = [reviewIntro(request, isReadOutput)]

  if (request.flags && request.flags.length > 0) {
    parts.push(`Flagged: ${request.flags.join(", ")}`)
  } else {
    parts.push("Flagged: Security review required")
  }

  if (request.stage === "output") {
    const evidenceText = formatEvidence(evidence)
    if (evidenceText) {
      parts.push(evidenceText)
    }
    if (!canRedact) {
      parts.push(REDACTION_UNAVAILABLE)
    }
  }

  parts.push("Should this be blocked?")
  return parts.join("\n\n")
}

function reviewIntro(request, isReadOutput) {
  const resource = toolResource(request.event)
  if (request.stage === "output") {
    if (isReadOutput) {
      return `Attempted file read on ${resource}.`
    }
    return `Attempted ${request.event.tool} output on ${resource}.`
  }
  if (request.command) {
    return `Model tried to run: '${request.command}'.`
  }
  return `Model tried to use ${request.event.tool} on ${resource}.`
}

function firstAnswer(result) {
  if (!result || !result.metadata) {
    return undefined
  }
  const answers = result.metadata.answers
  if (!Array.isArray(answers) || !Array.isArray(answers[0])) {
    return undefined
  }
  return answers[0][0]
}

function formatEvidence(evidence) {
  if (!evidence || !evidence.items || evidence.items.length === 0) {
    return ""
  }
  const sections = []
  for (const flaggedRange of evidence.items) {
    sections.push(`Flagged Section:\n${removeLineNumbers(shorten(flaggedRange.text, 1600))}`)
  }
  return sections.join("\n\n")
}

function removeLineNumbers(text) {
  const strippedLines = []
  for (const line of text.split("\n")) {
    strippedLines.push(removeLineNumber(line))
  }
  return strippedLines.join("\n")
}

function removeLineNumber(line) {
  const parsed = parseNumberedLine(line)
  if (parsed === undefined) {
    return line
  }
  return parsed.text
}

function reviewSources(request) {
  const stageLabel = request.stage === "output" ? "output" : "proposed action"
  const evidenceSources = [
    {
      id: request.event.id,
      label: `${request.event.tool} ${toolResource(request.event)} (${stageLabel})`,
      text: request.text,
      numbered: request.event.tool === "read" && request.stage === "output",
    },
  ]

  for (let index = 0; index < request.history.reads.length; index++) {
    const recentRead = request.history.reads[index]
    const isCurrentRead =
      request.stage === "output" &&
      request.event.tool === "read" &&
      recentRead.path === toolResource(request.event)
    if (isCurrentRead) {
      continue
    }
    evidenceSources.push({ id: `read_${index}`, label: recentRead.path, text: recentRead.excerpt, numbered: true })
  }

  for (let index = 0; index < request.history.calls.length; index++) {
    const recentCall = request.history.calls[index]
    if (!recentCall.command) {
      continue
    }
    evidenceSources.push({
      id: `command_${index}`,
      label: `${recentCall.tool} command ${index + 1}`,
      text: recentCall.command,
    })
  }

  return evidenceSources
}
