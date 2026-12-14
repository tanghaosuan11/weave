import { create } from "zustand";
import type { AIProposalRecord } from "@thinking/core";

interface DraftPreviewState {
  proposal: AIProposalRecord | null;
  setProposal(proposal: AIProposalRecord): void;
  clear(): void;
}

export const useDraftPreview = create<DraftPreviewState>((set) => ({
  proposal: null,
  setProposal: (proposal) => set({ proposal }),
  clear: () => set({ proposal: null }),
}));
