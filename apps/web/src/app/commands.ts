import type { AppCommand, CommandError, CommandResult, Result } from "@thinking/core";
import { tNow } from "../i18n";
import { api } from "../infrastructure/http/api";
import { useCanvasUI } from "../state/canvas-ui";
import { describeCommandError } from "./command-result";
import { flushPendingEditors } from "./editor-flush";

export async function dispatch(
  command: AppCommand,
  options?: { historyGroupId?: string },
): Promise<Result<CommandResult, CommandError>> {
  const result = await api.dispatch(command, options);
  if (result.ok) {
    useCanvasUI.getState().bumpDataVersion();
  }
  return result;
}

export async function undo(workspaceId: string, historyId?: string) {
  const result = await api.undo(workspaceId, historyId);
  if (result.ok) useCanvasUI.getState().bumpDataVersion();
  return result;
}

export async function redo(workspaceId: string, historyId?: string) {
  const result = await api.redo(workspaceId, historyId);
  if (result.ok) useCanvasUI.getState().bumpDataVersion();
  return result;
}

let historyActionInFlight = false;

async function performHistoryAction(
  workspaceId: string,
  direction: "undo" | "redo",
): Promise<boolean> {
  if (historyActionInFlight) return false;
  historyActionInFlight = true;
  const ui = useCanvasUI.getState();
  ui.clearAppliedBranchLayout();
  ui.clearReadingLayoutPreview();
  ui.setFocusedSection(null);
  try {
    if (!(await flushPendingEditors())) return false;
    const state = await api.getHistoryState(workspaceId);
    const target =
      direction === "undo" ? state.undoEntry : state.redoEntry;
    const available =
      direction === "undo" ? state.canUndo : state.canRedo;
    if (!available || !target) return false;
    const result =
      direction === "undo"
        ? await api.undo(workspaceId, target.id)
        : await api.redo(workspaceId, target.id);
    if (!result.ok) {
      const latest = useCanvasUI.getState();
      latest.setLastError(describeCommandError(result.error));
      latest.bumpDataVersion();
      return false;
    }
    useCanvasUI.getState().bumpDataVersion();
    return true;
  } catch (error) {
    useCanvasUI
      .getState()
      .setLastError(
        error instanceof Error ? error.message : tNow("error.INTERNAL_ERROR"),
      );
    return false;
  } finally {
    historyActionInFlight = false;
  }
}

export function performUndo(workspaceId: string): Promise<boolean> {
  return performHistoryAction(workspaceId, "undo");
}

export function performRedo(workspaceId: string): Promise<boolean> {
  return performHistoryAction(workspaceId, "redo");
}
