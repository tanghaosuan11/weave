import type {
  Actor,
  BoardId,
  DiscussionId,
  EntityBase,
  ObjectId,
  Revision,
  Timestamp,
} from "../common/types.js";

export const OPTION_COMPOSITIONS = [
  "alternatives",
  "composable",
  "mixed",
] as const;

export type OptionComposition = (typeof OPTION_COMPOSITIONS)[number];

export type DecisionFrameRole =
  | "question"
  | "option"
  | "criterion"
  | "scenario"
  | "evidence";

export const DECISION_FRAME_LIMITS = {
  minOptions: 2,
  maxOptions: 4,
  minCriteria: 1,
  maxCriteria: 5,
  maxScenarios: 5,
  maxEvidence: 8,
  maxTotalFocus: 23,
} as const;

/**
 * User-confirmed input for a decision analysis. All members are references to
 * existing knowledge objects; the frame never changes their object type.
 */
export interface DecisionFrame {
  questionObjectId: ObjectId;
  optionObjectIds: ObjectId[];
  criterionObjectIds: ObjectId[];
  scenarioObjectIds: ObjectId[];
  evidenceObjectIds: ObjectId[];

  composition: OptionComposition;
  compositionNotes?: string;

  revision: Revision;
}

/**
 * A board-scoped decision problem. Analysis runs and the current decision are
 * added in later slices; V1 only stores the frame.
 */
export interface Decision extends EntityBase {
  boardId: BoardId;
  primaryDiscussionId: DiscussionId;
  title: string;
  frame: DecisionFrame;

  archivedAt?: Timestamp;
  archivedBy?: Actor;
}
