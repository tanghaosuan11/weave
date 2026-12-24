import type {
  BoardId,
  EntityBase,
  ObjectId,
  SectionId,
  Timestamp,
} from "../common/types.js";

export interface Workspace extends EntityBase {
  name: string;
  description?: string;
}

export interface Board extends EntityBase {
  title: string;
  description?: string;
}

export interface BoardViewState {
  boardId: BoardId;
  viewport: {
    x: number;
    y: number;
    zoom: number;
  };
  updatedAt: Timestamp;
}

/** Auto: height follows content; Fixed: user-controlled height. */
export type CardHeightMode = "auto" | "fixed";

export interface BoardPlacement extends EntityBase {
  boardId: BoardId;
  objectId: ObjectId;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Missing on legacy payloads — treat as `"auto"`. */
  heightMode?: CardHeightMode;
  sectionId: SectionId | null;
  collapsed: boolean;
  zIndex: number;
}

export interface Section extends EntityBase {
  boardId: BoardId;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  collapsed: boolean;
  color: string | null;
}

export const MIN_CARD_WIDTH = 280;
export const MIN_CARD_HEIGHT = 80;
export const MAX_CARD_WIDTH = 1200;
export const MAX_CARD_HEIGHT = 1000;
export const DEFAULT_CARD_WIDTH = 320;
export const DEFAULT_CARD_HEIGHT = 185;

export function resolveCardHeightMode(
  placement: Pick<BoardPlacement, "heightMode">,
): CardHeightMode {
  return placement.heightMode === "fixed" ? "fixed" : "auto";
}
