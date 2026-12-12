import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  MarkerType,
  useReactFlow,
  type Connection,
  type Node,
  type OnMoveEnd,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useBoardSnapshot } from "./hooks/use-board-snapshot";
import { projectBoard } from "./adapter/projector";
import { KnowledgeNode } from "./nodes/KnowledgeNode";
import { SectionNode } from "./nodes/SectionNode";
import { RelationEdge } from "./edges/RelationEdge";
import { useCanvasUI } from "../../state/canvas-ui";
import { dispatch } from "../../app/commands";
import { api } from "../../infrastructure/http/api";

const nodeTypes = {
  knowledge: KnowledgeNode,
  section: SectionNode,
};

const edgeTypes = {
  relation: RelationEdge,
};

function BoardCanvasInner() {
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const snapshot = useBoardSnapshot(boardId);
  const draggingPositions = useCanvasUI((s) => s.draggingPositions);
  const draggingSectionPositions = useCanvasUI((s) => s.draggingSectionPositions);
  const setDraggingPosition = useCanvasUI((s) => s.setDraggingPosition);
  const setDraggingSectionPosition = useCanvasUI((s) => s.setDraggingSectionPosition);
  const clearDraggingPositions = useCanvasUI((s) => s.clearDraggingPositions);
  const setSelection = useCanvasUI((s) => s.setSelection);
  const setEditingObject = useCanvasUI((s) => s.setEditingObject);
  const pendingRelationType = useCanvasUI((s) => s.pendingRelationType);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const { fitView } = useReactFlow();
  const viewTimer = useRef<number | null>(null);
  const didFit = useRef(false);

  const projection = useMemo(() => {
    if (!snapshot) return { nodes: [], edges: [] };
    return projectBoard(snapshot, {
      positions: draggingPositions,
      sizes: {},
      sectionPositions: draggingSectionPositions,
    });
  }, [snapshot, draggingPositions, draggingSectionPositions]);

  useEffect(() => {
    didFit.current = false;
  }, [boardId]);

  useEffect(() => {
    if (snapshot && !didFit.current && snapshot.placements.length > 0) {
      didFit.current = true;
      window.setTimeout(() => fitView({ padding: 0.2 }), 50);
    }
  }, [snapshot, fitView]);

  const onNodeDrag = useCallback(
    (_: unknown, node: Node) => {
      if (node.type === "section") {
        const sectionId = String(node.data.sectionId);
        setDraggingSectionPosition(sectionId, node.position);
        // Move children transiently
        if (!snapshot) return;
        const section = snapshot.sections.find((s) => s.id === sectionId);
        if (!section) return;
        const dx = node.position.x - section.x;
        const dy = node.position.y - section.y;
        for (const item of snapshot.placements) {
          if (item.placement.sectionId === sectionId) {
            setDraggingPosition(item.placement.id, {
              x: item.placement.x + dx,
              y: item.placement.y + dy,
            });
          }
        }
        return;
      }
      setDraggingPosition(node.id, node.position);
    },
    [setDraggingPosition, setDraggingSectionPosition, snapshot],
  );

  const onNodeDragStop = useCallback(
    async (_: unknown, node: Node) => {
      if (!snapshot) return;
      try {
        if (node.type === "section") {
          const sectionId = String(node.data.sectionId);
          const section = snapshot.sections.find((s) => s.id === sectionId);
          if (!section) return;
          const result = await dispatch({
            type: "move_section",
            sectionId,
            expectedRevision: section.revision,
            position: node.position,
          });
          if (!result.ok) setLastError(result.error.message);
        } else {
          const item = snapshot.placements.find(
            (p) => p.placement.id === node.id,
          );
          if (!item) return;
          const result = await dispatch({
            type: "move_placement",
            placementId: node.id,
            expectedRevision: item.placement.revision,
            position: node.position,
          });
          if (!result.ok) setLastError(result.error.message);
        }
      } finally {
        clearDraggingPositions();
      }
    },
    [snapshot, clearDraggingPositions, setLastError],
  );

  const onConnect = useCallback(
    async (connection: Connection) => {
      if (!snapshot || !workspaceId || !connection.source || !connection.target) {
        return;
      }
      const sourceItem = snapshot.placements.find(
        (p) => p.placement.id === connection.source,
      );
      const targetItem = snapshot.placements.find(
        (p) => p.placement.id === connection.target,
      );
      if (!sourceItem || !targetItem) return;
      const result = await dispatch({
        type: "create_relation",
        workspaceId,
        sourceObjectId: sourceItem.object.id,
        targetObjectId: targetItem.object.id,
        relationType: pendingRelationType,
      });
      if (!result.ok) setLastError(result.error.message);
    },
    [snapshot, workspaceId, pendingRelationType, setLastError],
  );

  const onSelectionChange = useCallback(
    ({ nodes }: { nodes: Node[] }) => {
      const placements = nodes
        .filter((n) => n.type === "knowledge")
        .map((n) => n.id);
      const sections = nodes
        .filter((n) => n.type === "section")
        .map((n) => String(n.data.sectionId));
      setSelection(placements, sections);
      const first = nodes.find((n) => n.type === "knowledge");
      if (first && typeof first.data.objectId === "string") {
        // keep selection only; editing opened via toolbar/double-click
      }
    },
    [setSelection],
  );

  const onNodeDoubleClick = useCallback(
    (_: unknown, node: Node) => {
      if (node.type === "knowledge" && typeof node.data.objectId === "string") {
        setEditingObject(node.data.objectId);
      }
    },
    [setEditingObject],
  );

  const onNodesDelete = useCallback(
    async (nodes: Node[]) => {
      if (!snapshot) return;
      for (const node of nodes) {
        if (node.type !== "knowledge") continue;
        const item = snapshot.placements.find((p) => p.placement.id === node.id);
        if (!item) continue;
        const result = await dispatch({
          type: "remove_placement",
          placementId: item.placement.id,
          expectedRevision: item.placement.revision,
        });
        if (!result.ok) setLastError(result.error.message);
      }
    },
    [snapshot, setLastError],
  );

  const onEdgesDelete = useCallback(
    async (edges: Array<{ id: string; data?: { relationId?: string } }>) => {
      if (!snapshot) return;
      for (const edge of edges) {
        const relationId =
          edge.data?.relationId ?? edge.id.replace(/^relation:/, "");
        const relation = snapshot.relations.find((r) => r.id === relationId);
        if (!relation) continue;
        const result = await dispatch({
          type: "delete_relation",
          relationId: relation.id,
          expectedRevision: relation.revision,
        });
        if (!result.ok) setLastError(result.error.message);
      }
    },
    [snapshot, setLastError],
  );

  const onMoveEnd: OnMoveEnd = useCallback(
    (_event, viewport) => {
      if (!boardId) return;
      if (viewTimer.current) window.clearTimeout(viewTimer.current);
      viewTimer.current = window.setTimeout(() => {
        void api.saveViewState({
          boardId,
          viewport: {
            x: viewport.x,
            y: viewport.y,
            zoom: viewport.zoom,
          },
          updatedAt: Date.now(),
        });
      }, 400);
    },
    [boardId],
  );

  if (!boardId) {
    return <div className="canvas-empty">No board selected</div>;
  }

  if (snapshot === undefined) {
    return <div className="canvas-empty">Loading board…</div>;
  }

  if (snapshot === null) {
    return <div className="canvas-empty">Board not found</div>;
  }

  const defaultViewport = snapshot.viewState?.viewport;

  return (
    <ReactFlow
      nodes={projection.nodes}
      edges={projection.edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodeDrag={onNodeDrag}
      onNodeDragStop={onNodeDragStop}
      onConnect={onConnect}
      onSelectionChange={onSelectionChange}
      onNodeDoubleClick={onNodeDoubleClick}
      onNodesDelete={onNodesDelete}
      onEdgesDelete={onEdgesDelete}
      onMoveEnd={onMoveEnd}
      fitView={!defaultViewport}
      defaultViewport={defaultViewport}
      selectionMode={SelectionMode.Partial}
      multiSelectionKeyCode="Shift"
      deleteKeyCode={["Backspace", "Delete"]}
      defaultEdgeOptions={{
        markerEnd: { type: MarkerType.ArrowClosed },
      }}
      proOptions={{ hideAttribution: true }}
    >
      <Background gap={20} size={1} color="#d6d0c4" />
      <Controls />
      <MiniMap pannable zoomable />
    </ReactFlow>
  );
}

export function BoardCanvas() {
  return (
    <div className="canvas-host">
      <ReactFlowProvider>
        <BoardCanvasInner />
      </ReactFlowProvider>
    </div>
  );
}
