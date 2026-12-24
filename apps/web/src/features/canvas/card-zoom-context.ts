import { createContext, useContext } from "react";
import type { CardZoomTier } from "./presentation/card-detail";

export const CardZoomContext = createContext<CardZoomTier>("normal");

export function useCardZoomTier(): CardZoomTier {
  return useContext(CardZoomContext);
}
