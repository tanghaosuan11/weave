import type { Board } from "@thinking/core";
import { History as HistoryIcon } from "lucide-react";
import { useI18n } from "../../i18n";
import { useCanvasUI } from "../../state/canvas-ui";
import {
  formatHistoryBytes,
  historyChangeSummary,
  historyCommandLabel,
} from "./history-description";
import { useHistoryList } from "./use-history-list";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

export function HistoryPanel({ boards }: { boards: Board[] }) {
  const { t, locale } = useI18n();
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const open = useCanvasUI((s) => s.historyOpen);
  const setOpen = useCanvasUI((s) => s.setHistoryOpen);
  const page = useHistoryList(workspaceId);
  const formatter = new Intl.DateTimeFormat(
    locale === "zh" ? "zh-CN" : "en-US",
    { dateStyle: "medium", timeStyle: "short" },
  );
  const boardTitle = (boardId: string | null) =>
    boardId ? boards.find((board) => board.id === boardId)?.title : null;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent
        side="right"
        className="w-full gap-0 p-0 sm:max-w-md"
        showCloseButton
      >
        <div className="flex h-full min-h-0 flex-col">
          <SheetHeader className="border-b border-border/80">
            <Badge variant="secondary" className="w-fit gap-1 font-medium">
              <HistoryIcon className="size-3" />
              {t("history.title")}
            </Badge>
            <SheetTitle>{t("history.title")}</SheetTitle>
            <SheetDescription>
              {t("history.stats", {
                entries: page.totalEntries,
                size: formatHistoryBytes(page.totalBytes),
              })}
            </SheetDescription>
          </SheetHeader>
          <ScrollArea className="min-h-0 flex-1">
            {page.entries.length === 0 ? (
              <p className="p-6 text-center text-xs text-muted-foreground">
                {t("history.empty")}
              </p>
            ) : (
              <ul className="divide-y divide-border/70">
                {page.entries.map((entry) => {
                  const title = boardTitle(entry.boardId);
                  const changes = historyChangeSummary(entry.changeCounts, t);
                  return (
                    <li
                      key={entry.id}
                      className="flex flex-col gap-1.5 px-4 py-3 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 font-medium text-foreground">
                          {historyCommandLabel(entry.commandType, t)}
                        </span>
                        <Badge
                          variant={
                            entry.status === "applied"
                              ? "secondary"
                              : "outline"
                          }
                          className="shrink-0 text-[0.6rem]"
                        >
                          {t(
                            entry.status === "applied"
                              ? "history.status.applied"
                              : "history.status.undone",
                          )}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[0.68rem] text-muted-foreground">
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
      </SheetContent>
    </Sheet>
  );
}
