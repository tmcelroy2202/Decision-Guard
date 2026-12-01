export default {
  id: "decision-guard",
  setup(context) {
    function isGuardForm(event) {
      if (event.location) {
        return false
      }
      const fields = event.data.form.fields
      for (const field of fields) {
        if (field.title === "Decision Guard") {
          return true
        }
      }
      return false
    }

    function showError(error) {
      context.ui.toast.show({
        title: "Decision Guard",
        message: "Could not display the pending review. Reopen the session to retry.",
        variant: "error",
      })
    }

    return context.data.on("form.created", function onForm(event) {
      if (!isGuardForm(event)) {
        return
      }
      const sessionID = event.data.form.sessionID
      context.data.session.form.invalidate(sessionID)
      context.data.session.form.sync(sessionID).catch(showError)
    })
  },
}
