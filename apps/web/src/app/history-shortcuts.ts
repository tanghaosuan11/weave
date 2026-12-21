import { useEffect } from "react";
import { useCanvasUI } from "../state/canvas-ui";
import { performRedo, performUndo } from "./commands";

export type HistoryShortcut = "undo" | "redo";

export function resolveHistoryShortcut(event: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): HistoryShortcut | null {
  if (event.altKey) return null;
  if (!event.metaKey && !event.ctrlKey) return null;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && !event.shiftKey) return "redo";
  return null;
}

export function isHistoryShortcutIgnoredTarget(
  target: EventTarget | null,
): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) {
    return false;
  }
  return Boolean(
    target.closest(
      [
        "input",
        "textarea",
        "select",
        "[contenteditable]:not([contenteditable='false'])",
        ".cm-editor",
        "[role='textbox']",
        "[role='dialog']",
        "[data-history-shortcut-ignore]",
      ].join(", "),
    ),
  );
}

export function historyShortcutPlatform(): "mac" | "other" {
  if (typeof navigator === "undefined") return "other";
  const source = `${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`;
  return /Mac|iPhone|iPad/.test(source) ? "mac" : "other";
}

export function useHistoryShortcuts(): void {
  const workspaceId = useCanvasUI((s) => s.workspaceId);

  useEffect(() => {
    if (!workspaceId) return;
    const activeWorkspaceId = workspaceId;
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat) return;
      if (
        isHistoryShortcutIgnoredTarget(event.target) ||
        isHistoryShortcutIgnoredTarget(document.activeElement)
      ) {
        return;
      }
      const action = resolveHistoryShortcut(event);
      if (!action) return;
      event.preventDefault();
      if (action === "undo") {
        void performUndo(activeWorkspaceId);
      } else {
        void performRedo(activeWorkspaceId);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [workspaceId]);
}
