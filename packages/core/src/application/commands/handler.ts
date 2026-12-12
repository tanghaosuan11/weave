import type { AppCommand } from "./types.js";
import type { TableName, TransactionContext } from "../ports/transaction.js";

export interface CommandHandler<C extends AppCommand = AppCommand> {
  readonly type: C["type"];
  readonly tables: readonly TableName[];
  readonly undoable: boolean;
  handle(command: C, tx: TransactionContext): Promise<{
    boardId?: string | null;
    result?: import("../../domain/common/types.js").JsonValue;
  } | void>;
}
