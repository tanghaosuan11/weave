import { createContext } from "react";
import type { SectionId } from "@thinking/core";
import type { SectionEdgeRole } from "./presentation/section-focus";

export interface SectionFocusContextValue {
  active: boolean;
  focusedSectionId: SectionId | null;
  relatedPlacementIds: ReadonlySet<string>;
  externalPlacementIds: ReadonlySet<string>;
  relatedSectionIds: ReadonlySet<SectionId>;
  edgeRoles: ReadonlyMap<string, SectionEdgeRole>;
}

const EMPTY_IDS: ReadonlySet<string> = new Set();
const EMPTY_EDGE_ROLES: ReadonlyMap<string, SectionEdgeRole> = new Map();

export const EMPTY_SECTION_FOCUS: SectionFocusContextValue = {
  active: false,
  focusedSectionId: null,
  relatedPlacementIds: EMPTY_IDS,
  externalPlacementIds: EMPTY_IDS,
  relatedSectionIds: EMPTY_IDS,
  edgeRoles: EMPTY_EDGE_ROLES,
};

export const SectionFocusContext = createContext<SectionFocusContextValue>(
  EMPTY_SECTION_FOCUS,
);
