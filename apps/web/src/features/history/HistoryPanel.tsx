import { useState } from "react";
import type { Board } from "@thinking/core";
import { useI18n } from "../../i18n";
import { useCanvasUI } from "../../state/canvas-ui";
import {
  auditActorLabel,
  auditAffectedCount,
  formatHistoryBytes,
  historyChangeSummary,
  historyCommandLabel,
} from "./history-description";
import { useAuditEvents } from "./use-audit-events";
import { useHistoryList } from "./use-history-list";
import { UtilityDrawer } from "@/components/workspace/UtilityDrawer";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

export function HistoryPanel({ boards }: { boards: Board[] }) {
  const { t, locale } = useI18n();
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const open = useCanvasUI((s) => s.historyOpen);
  const setOpen = useCanvasUI((s) => s.setHistoryOpen);
  const [view, setView] = useState<"history" | "audit">("history");
  const page = useHistoryList(workspaceId);
  const auditEvents = useAuditEvents(workspaceId);
  const formatter = new Intl.DateTimeFormat(
    locale === "zh" ? "zh-CN" : "en-US",
    { dateStyle: "medium", timeStyle: "short" },
  );
  const boardTitle = (boardId: string | null) =>
    boardId ? boards.find((board) => board.id === boardId)?.title : null;

  return (
    <UtilityDrawer
      open={open}
      onOpenChange={setOpen}
      title={t("history.title")}
      description={t("history.subtitle")}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="shrink-0 px-4 pt-3 pb-2">
          <div
            className="flex gap-0.5 rounded-[7px] bg-muted p-0.5"
            role="tablist"
          >
            <button
              type="button"
              role="tab"
              aria-selected={view === "history"}
              className={cn(
                "h-[26px] flex-1 rounded-[5px] px-2 text-[11px] font-medium transition-colors",
                view === "history"
                  ? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.045)]"
                  : "text-muted-foreground hover:text-foreground",
              )}
              onClick={() => setView("history")}
            >
              {t("history.tab.history")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "audit"}
              className={cn(
                "h-[26px] flex-1 rounded-[5px] px-2 text-[11px] font-medium transition-colors",
                view === "audit"
                  ? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.045)]"
                  : "text-muted-foreground hover:text-foreground",
              )}
              onClick={() => setView("audit")}
            >
              {t("history.tab.audit")}
            </button>
          </div>
          <p className="mt-2 text-[10.5px] leading-relaxed text-muted-foreground">
            {view === "history"
              ? t("history.stats", {
                  entries: page.totalEntries,
                  size: formatHistoryBytes(page.totalBytes),
                })
              : t("history.audit.description")}
          </p>
        </div>

        <ScrollArea className="min-h-0 flex-1">
          {view === "audit" ? (
            auditEvents.length === 0 ? (
              <p className="px-4 py-10 text-center text-[11.5px] text-muted-foreground">
                {t("history.audit.empty")}
              </p>
            ) : (
              <ul className="mx-4 mb-6 border-t border-[color:var(--panel-border)]/70">
                {auditEvents.map((event) => {
                  const title = boardTitle(event.boardId);
                  const affected = auditAffectedCount(event.details);
                  return (
                    <li
                      key={event.id}
                      className="border-b border-[color:var(--panel-border)]/70 py-3 text-xs"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span className="min-w-0 text-[12.5px] leading-[1.4] font-medium text-foreground">
                          {historyCommandLabel(event.commandType, t)}
                        </span>
                        <span className="shrink-0 text-[10.5px] text-muted-foreground">
                          {t(
                            event.kind === "command"
                              ? "history.audit.kind.command"
                              : event.kind === "undo"
                                ? "history.audit.kind.undo"
                                : "history.audit.kind.redo",
                          )}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] text-muted-foreground">
                        <span>{formatter.format(new Date(event.createdAt))}</span>
                        <span aria-hidden>·</span>
                        <span>{auditActorLabel(event.actor, t)}</span>
                        {title ? (
                          <>
                            <span aria-hidden>·</span>
                            <span>{title}</span>
                          </>
                        ) : null}
                        {affected !== null && affected > 0 ? (
                          <>
                            <span aria-hidden>·</span>
                            <span>
                              {t("history.audit.changed", { count: affected })}
                            </span>
                          </>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )
          ) : page.entries.length === 0 ? (
            <p className="px-4 py-10 text-center text-[11.5px] text-muted-foreground">
              {t("history.empty")}
            </p>
          ) : (
            <ul className="mx-4 mb-6 border-t border-[color:var(--panel-border)]/70">
              {page.entries.map((entry) => {
                const title = boardTitle(entry.boardId);
                const changes = historyChangeSummary(entry.changeCounts, t);
                return (
                  <li
                    key={entry.id}
                    className="border-b border-[color:var(--panel-border)]/70 py-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0 text-[12.5px] leading-[1.4] font-medium text-foreground">
                        {historyCommandLabel(entry.commandType, t)}
                      </span>
                      <span
                        className={cn(
                          "shrink-0 text-[10.5px]",
                          entry.status === "applied"
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-muted-foreground",
                        )}
                      >
                        {t(
                          entry.status === "applied"
                            ? "history.status.applied"
                            : "history.status.undone",
                        )}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] text-muted-foreground">
                      <span>{formatter.format(new Date(entry.createdAt))}</span>
                      {title ? (
                        <>
                          <span aria-hidden>·</span>
                          <span>{title}</span>
                        </>
                      ) : null}
                      {changes ? (
                        <>
                          <span aria-hidden>·</span>
                          <span>{changes}</span>
                        </>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </ScrollArea>
      </div>
    </UtilityDrawer>
  );
}
