import { create } from "zustand";
import type { ThinkingReview } from "@thinking/core";

const DISMISSED_STORAGE_KEY = "weave.thinkingReview.dismissed.v1";
const MAX_DISMISSED = 200;

interface ReviewLensState {
  review: ThinkingReview | null;
  visible: boolean;
  dismissed: Record<string, number>;
  setReview(review: ThinkingReview | null): void;
  setVisible(visible: boolean): void;
  dismiss(key: string): void;
  restoreKeys(keys: string[]): void;
  clear(): void;
}

export const useReviewLens = create<ReviewLensState>((set) => ({
  review: null,
  visible: false,
  dismissed: readDismissed(),
  setReview: (review) => set({ review }),
  setVisible: (visible) => set({ visible }),
  dismiss: (key) =>
    set((state) => {
      const next = trimDismissed({ ...state.dismissed, [key]: Date.now() });
      persistDismissed(next);
      return { dismissed: next };
    }),
  restoreKeys: (keys) =>
    set((state) => {
      const next = { ...state.dismissed };
      let changed = false;
      for (const key of keys) {
        if (key in next) {
          delete next[key];
          changed = true;
        }
      }
      if (!changed) return state;
      persistDismissed(next);
      return { dismissed: next };
    }),
  clear: () => set({ review: null, visible: false }),
}));

function readDismissed(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "number") out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

function persistDismissed(dismissed: Record<string, number>): void {
  try {
    window.localStorage.setItem(
      DISMISSED_STORAGE_KEY,
      JSON.stringify(dismissed),
    );
  } catch {
    // Dismissals still apply for this session if storage is unavailable.
  }
}

function trimDismissed(
  dismissed: Record<string, number>,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(dismissed)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_DISMISSED),
  );
}
