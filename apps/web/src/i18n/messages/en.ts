/** English is the source-of-truth catalog. Every locale must cover these keys. */
export const en = {
  "app.boot": "Connecting to Weave server…",
  "app.brand": "Weave",
  "app.brandSub": "thinking workspace",
  "app.dismiss": "Dismiss",

  "board.railTitle": "Boards",
  "board.new": "New board",
  "board.export": "Export",
  "board.import": "Import",
  "board.titleFallback": "Board {n}",
  "board.mainTitle": "Main Board",

  "toolbar.add": "Add",
  "toolbar.addSection": "Section",
  "toolbar.edit": "Edit in panel",
  "toolbar.toggleSection": "Toggle section",
  "toolbar.assignSection": "Assign to section",
  "toolbar.assignSectionHint": "Select a card and a section (Shift-click)",
  "toolbar.leaveSection": "Leave section",
  "toolbar.undo": "Undo",
  "toolbar.redo": "Redo",
  "toolbar.hideAi": "Hide AI",
  "toolbar.showAi": "Show AI",
  "toolbar.locale": "Language",
  "toolbar.newObject": "New {type}",
  "toolbar.newObjectTitle": "New {type}",
  "toolbar.sectionDefaultTitle": "Section",

  "objectType.note": "Note",
  "objectType.question": "Question",
  "objectType.claim": "Claim",
  "objectType.evidence": "Evidence",
  "objectType.fact": "Fact",
  "objectType.hypothesis": "Hypothesis",
  "objectType.conclusion": "Conclusion",

  "relationType.supports": "Supports",
  "relationType.contradicts": "Contradicts",
  "relationType.causes": "Causes",
  "relationType.depends_on": "Depends on",
  "relationType.related_to": "Related to",
  "relationType.part_of": "Part of",

  "canvas.noBoard": "No board selected",
  "canvas.loading": "Loading board…",
  "canvas.notFound": "Board not found",
  "canvas.removeOne":
    "Remove this card from the board? The knowledge object is kept.",
  "canvas.removeMany":
    "Remove {count} cards from the board? Knowledge objects are kept.",
  "canvas.deleteRelationOne": "Delete this relation?",
  "canvas.deleteRelationMany": "Delete {count} relations?",
  "canvas.moveFailed": "Move failed",
  "canvas.sectionAssignFailed": "Moved, but could not update section membership.",

  "relation.createTitle": "Create relation",
  "relation.type": "Type",
  "relation.statement": "Statement (optional)",
  "relation.statementPlaceholder": "Why are these linked?",
  "relation.cancel": "Cancel",
  "relation.create": "Create",

  "editor.emptyTitle": "Nothing open",
  "editor.empty":
    "Cards are always editable on the canvas. Select one and open this panel for attachments.",
  "editor.loading": "Loading…",
  "editor.placeholder": "Write Markdown…",
  "editor.titleHeading": "Edit knowledge",
  "editor.close": "Close",
  "editor.attach": "Attach",
  "editor.fieldTitle": "Title",
  "editor.fieldBody": "Body",
  "editor.conflictBody":
    "Remote revision changed. Your local draft was kept — choose how to continue.",
  "editor.loadRemote": "Load remote",
  "editor.keepMine": "Keep mine & overwrite",
  "editor.conflictToast":
    "Content changed elsewhere — resolve the conflict before saving.",
  "editor.uploadFailed": "Upload failed",

  "inline.editing": "Editing",
  "inline.saving": "Saving…",
  "inline.saved": "Saved",
  "inline.done": "Done",
  "inline.hints": "Esc to exit · ⌘/Ctrl+Enter to save",

  "cardMenu.openPanel": "Open in side panel",
  "cardMenu.remove": "Remove from board",

  "docEditor.title": "Markdown editor",
  "docEditor.subtitle": "WYSIWYG Markdown — toolbar, slash commands, auto-save",
  "docEditor.hints": "Esc to close · ⌘/Ctrl+Enter to save now · / for block commands",

  "preview.empty": "Empty note",

  "discussion.title": "Discussion",
  "discussion.new": "New discussion",
  "discussion.defaultTitle": "Board discussion",
  "discussion.modeAnswer": "Answer",
  "discussion.modePropose": "Propose",
  "discussion.placeholder": "Ask about the selected cards…",
  "discussion.placeholderPropose": "Ask AI to propose objects and relations…",
  "discussion.send": "Send",
  "discussion.cancel": "Cancel",
  "discussion.thinking": "Thinking…",
  "discussion.stop": "Stop",
  "discussion.empty": "No messages yet — ask about selected cards.",
  "discussion.missingMessageId": "Missing assistant message id",
  "discussion.sendFailed": "Send failed",
  "discussion.roleUser": "You",
  "discussion.roleAssistant": "Assistant",
  "discussion.streaming": "Streaming…",

  "proposal.title": "Proposal",
  "proposal.dependsOn": "depends on: {deps}",
  "proposal.reject": "Reject",
  "proposal.apply": "Apply",
  "proposal.reload": "Reload proposal",
  "proposal.includeDeps": "Also include dependency operations: {deps}?",

  "locale.en": "English",
  "locale.zh": "中文",

  "error.REVISION_CONFLICT":
    "Someone else changed this item — reloaded the latest version.",
  "error.PROPOSAL_STALE":
    "Proposal is stale — underlying objects changed. Reload and review again.",
  "error.DUPLICATE_RELATION": "That relation already exists.",
  "error.generic": "{code}: {message}",
  "error.bootstrapFailed": "Bootstrap failed",
} as const;

export type MessageKey = keyof typeof en;
