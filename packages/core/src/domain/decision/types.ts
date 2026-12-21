import type {
  Actor,
  BoardId,
  DiscussionId,
  EntityBase,
  MessageId,
  ObjectId,
  OutcomeId,
  Revision,
  Timestamp,
} from "../common/types.js";
import type { DecisionAnalysis } from "../../contracts/schemas/decision-analysis.js";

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

export interface DecisionAnalysisInputSnapshotMember {
  objectId: ObjectId;
  role: DecisionFrameRole;
  revision: Revision;
  title: string;
  excerpt: string;
  tags: string[];
}

export interface DecisionAnalysisInputSnapshot {
  frameRevision: Revision;
  members: DecisionAnalysisInputSnapshotMember[];
  sourceUserMessageIds: MessageId[];
  contextBuilderVersion?: string;
  promptVersion?: string;
}

export interface DecisionAnalysisRun {
  id: string;
  decisionId: string;
  frameRevision: Revision;
  inputHash: string;
  inputSnapshot: DecisionAnalysisInputSnapshot;

  generatedAnalysis: DecisionAnalysis;
  acceptedAnalysis: DecisionAnalysis;

  model: {
    providerId: string;
    modelId: string;
  };

  sourceUserMessageIds: MessageId[];
  createdAt: Timestamp;
  savedAt: Timestamp;
  savedBy: Actor;
}

export interface DecisionCurrent {
  discussionId: DiscussionId;
  outcomeId: OutcomeId;
  analysisRunId: string;
  ruleId?: string;
  decidedAt: Timestamp;
  decidedBy: Actor;
}

/**
 * A board-scoped decision problem. Analysis runs are append-only; the current
 * decision is a pointer to the latest user-confirmed Outcome.
 */
export interface Decision extends EntityBase {
  boardId: BoardId;
  primaryDiscussionId: DiscussionId;
  title: string;
  frame: DecisionFrame;

  /**
   * Read-model projection assembled by queries from the independent
   * decisionAnalysisRuns table. Domain writes do not persist this field on
   * the decision payload.
   */
  analysisRuns?: DecisionAnalysisRun[];
  currentDecision?: DecisionCurrent;

  archivedAt?: Timestamp;
  archivedBy?: Actor;
}
