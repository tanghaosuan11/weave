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

export interface BoardPlacement extends EntityBase {
  boardId: BoardId;
  objectId: ObjectId;
  x: number;
  y: number;
  width: number;
  height: number;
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

export const MIN_CARD_WIDTH = 120;
export const MIN_CARD_HEIGHT = 80;
export const DEFAULT_CARD_WIDTH = 260;
export const DEFAULT_CARD_HEIGHT = 160;
