import type { AppCommand, CommandError, CommandResult, Result } from "@thinking/core";
import { api } from "../infrastructure/http/api";
import { useCanvasUI } from "../state/canvas-ui";

export async function dispatch(
  command: AppCommand,
): Promise<Result<CommandResult, CommandError>> {
  const result = await api.dispatch(command);
  if (result.ok) {
    useCanvasUI.getState().bumpDataVersion();
  }
  return result;
}

export async function undo(workspaceId: string) {
  const result = await api.undo(workspaceId);
  if (result.ok) useCanvasUI.getState().bumpDataVersion();
  return result;
}

export async function redo(workspaceId: string) {
  const result = await api.redo(workspaceId);
  if (result.ok) useCanvasUI.getState().bumpDataVersion();
  return result;
}
