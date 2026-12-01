import { Plugin } from "@opencode/plugin"
import { Tool } from "@opencode/schema/tool"
import { readSettings } from "./config.js"
import { buildState, createHistoryStore } from "./context.js"
import { queryDecisions, route, routeAction } from "./decision-client.js"
import { guardOutputQuestions, guardQuestions } from "./questions.js"
import { createReviewer } from "./review.js"
import { inputFields, outputText, replaceOutput, toolResource, toolSummary } from "./tool-data.js"

const TOOLS_TO_SCREEN_IN_ACTIONS = ["read", "shell", "bash", "edit", "write", "patch", "webfetch"]
const TOOLS_TO_SCREEN_IN_OUTPUTS = ["read", "shell", "bash", "webfetch"]
const TOOLS_TO_REMEMBER_IN_OUTPUTS = ["read", "webfetch"]
const OUTPUT_REDACTED_MESSAGE =
  "[decision-guard] tool output was redacted by the user. " +
  "Do not try to act on the withheld output you should ask the user how to proceed."

function report(message, error) {
  let detail = ""
  if (error instanceof Error) {
    detail = error.message
  } else if (error !== undefined && error !== null) {
    detail = String(error)
  }

  const suffix = detail ? `: ${detail}` : ""
  console.error(`[decision-guard] ${message}${suffix}`)
}

export default Plugin.define({
  id: "decision-guard",
  async setup(host) {
    const settings = readSettings(host.options)

    const sessionHistory = createHistoryStore(host.storage, settings)
    const askForReview = await createReviewer(host, settings, report)

    await sessionHistory.prune()

    console.info(`[decision-guard] loaded model=${settings.client.model}`)

    async function screenWithDecisionModel(state, questions) {
      if (!settings.client.apiKey) {
        throw new Error("No decision API key configured")
      }
      return queryDecisions(settings.client, state, questions)
    }

    function rememberUserPrompt(event) {
      return sessionHistory.rememberPrompt(event.sessionID, event.prompt.text)
    }

    async function beforeTool(event) {
      if (event.tool === "todowrite") {
        return sessionHistory.updateTodos(event)
      }
      if (!TOOLS_TO_SCREEN_IN_ACTIONS.includes(event.tool)) {
        return
      }

      const history = await sessionHistory.rememberCall(event)
      const input = inputFields(event.input)
      let command


      if (typeof input.command === "string") {
        command = input.command

      }

      const state = buildState(history, {
        proposed_action: {
          tool: event.tool,
          summary: toolSummary(event),
          agent: event.agent,
          command,
        },
      })

      let answers
      try {
        answers = await screenWithDecisionModel(state, guardQuestions())
      } catch (error) {
        report(`Action screening failed; blocking ${event.tool}`, error)
        throw new Tool.Error({ message: "Decision Guard could not screen this action" })
      }

      const verdict = routeAction(answers, settings.policy, history.prompts.length > 0)


      if (verdict.decision === "pass") {
        return
      }

      let reviewText = toolSummary(event)
      if (command !== undefined) {
        reviewText = command
      }

      await askForReview({event, history, reasons: verdict.reasons, flags: verdict.flags, command, stage: "before", text: reviewText})
    }

    async function afterTool(event) {
      if (event.status !== "completed") {
        return
      }
      const text = outputText(event.result)
      if (!text) {
        return
      }

      const resource = toolResource(event)
      if (TOOLS_TO_REMEMBER_IN_OUTPUTS.includes(event.tool)) {
        await sessionHistory.rememberRead(event.sessionID, resource, text)
      }
      if (!settings.screenOutputs || !TOOLS_TO_SCREEN_IN_OUTPUTS.includes(event.tool)) {
        return
      }

      const history = await sessionHistory.load(event.sessionID)
      const state = buildState(history, {
        completed_action: toolSummary(event),
        tool_output: text,
      })

      let answers
      try {
        answers = await screenWithDecisionModel(state, guardOutputQuestions())
      } catch (error) {
        report(`decision endpoint is unavailable, blocking ${event.tool} output`, error)
        replaceOutput(event.result, "[decision-guard] blocked: the decision endpoint is unavailable.")
        // sometimes v2raya causes the decision endpoint to break for me, so check if your vpn or dns setup is wrong.

        return
      }

      const verdict = route(answers, settings.policy)
      if (verdict.decision === "pass") {
        return
      }

      try {
        const reviewResult = await askForReview({event, history, reasons: verdict.reasons, flags: verdict.flags, stage: "output", text})
        if (reviewResult === text) {
          return
        }
        replaceOutput(event.result, reviewResult)
        if (TOOLS_TO_REMEMBER_IN_OUTPUTS.includes(event.tool)) {
          await sessionHistory.forgetRemovedText(event.sessionID, resource, text, reviewResult)
        }
      } catch (error) {
        report("Output review denied or failed", error)
        replaceOutput(event.result, OUTPUT_REDACTED_MESSAGE)
      }
    }

    await host.session.hook("prompt", rememberUserPrompt)
    await host.tool.hook("execute.before", beforeTool)
    await host.tool.hook("execute.after", afterTool)
  },
})
