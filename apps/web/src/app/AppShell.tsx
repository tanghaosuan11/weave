import { useEffect, useState } from "react";
import { api, downloadJson } from "../infrastructure/http/api";
import { useCanvasUI } from "../state/canvas-ui";
import { BoardCanvas } from "../features/canvas/BoardCanvas";
import { Toolbar } from "../features/canvas/Toolbar";
import { ObjectEditorPanel } from "../features/knowledge/editor/ObjectEditorPanel";
import { DiscussionPanel } from "../features/discussion/DiscussionPanel";
import { dispatch } from "./commands";
import { useRemoteQuery } from "../hooks/use-remote-list";
import type { Board } from "@thinking/core";

export function AppShell() {
  const [ready, setReady] = useState(false);
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const setWorkspace = useCanvasUI((s) => s.setWorkspace);
  const setActiveBoard = useCanvasUI((s) => s.setActiveBoard);
  const lastError = useCanvasUI((s) => s.lastError);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const bumpDataVersion = useCanvasUI((s) => s.bumpDataVersion);

  const boards = useRemoteQuery<Board[]>(
    workspaceId,
    async () => {
      const data = await api.getWorkspace();
      return data.boards;
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const boot = await api.bootstrap();
      if (cancelled) return;
      setWorkspace(boot.workspace.id);
      setActiveBoard(boot.board.id);
      bumpDataVersion();
      setReady(true);
    })().catch((error: unknown) => {
      setLastError(error instanceof Error ? error.message : "Bootstrap failed");
    });
    return () => {
      cancelled = true;
    };
  }, [setWorkspace, setActiveBoard, setLastError, bumpDataVersion]);

  async function createBoard() {
    if (!workspaceId) return;
    const result = await dispatch({
      type: "create_board",
      workspaceId,
      title: `Board ${boards.length + 1}`,
    });
    if (!result.ok) {
      setLastError(result.error.message);
      return;
    }
    const id =
      result.value.result &&
      typeof result.value.result === "object" &&
      result.value.result !== null &&
      "boardId" in result.value.result
        ? String((result.value.result as { boardId: string }).boardId)
        : null;
    if (id) setActiveBoard(id);
  }

  async function handleExport() {
    if (!workspaceId) return;
    const envelope = await api.exportWorkspace(workspaceId);
    downloadJson(`weave-workspace-${workspaceId.slice(0, 8)}.json`, envelope);
  }

  async function handleImport(file: File) {
    const text = await file.text();
    const parsed = JSON.parse(text) as unknown;
    const boot = await api.importWorkspace(parsed);
    setWorkspace(boot.workspace.id);
    setActiveBoard(boot.board.id);
    bumpDataVersion();
  }

  if (!ready) {
    return <div className="boot-screen">Connecting to Weave server…</div>;
  }

  return (
    <div className="app-shell">
      <Toolbar />
      <div className="app-body">
        <nav className="board-rail">
          <div className="board-rail__title">Boards</div>
          <ul>
            {boards.map((board) => (
              <li key={board.id}>
                <button
                  type="button"
                  className={board.id === boardId ? "active" : ""}
                  onClick={() => setActiveBoard(board.id)}
                >
                  {board.title}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => void createBoard()}>
            New board
          </button>
          <div className="board-rail__io">
            <button type="button" onClick={() => void handleExport()}>
              Export
            </button>
            <label className="import-label">
              Import
              <input
                type="file"
                accept="application/json,.json"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImport(file);
                  e.currentTarget.value = "";
                }}
              />
            </label>
          </div>
        </nav>
        <main className="board-main">
          <BoardCanvas />
        </main>
        <ObjectEditorPanel />
        <DiscussionPanel />
      </div>
      {lastError && (
        <div className="toast-error" role="alert">
          <span>{lastError}</span>
          <button type="button" onClick={() => setLastError(null)}>
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
