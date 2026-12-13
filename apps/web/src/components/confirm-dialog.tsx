import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertTriangle } from "lucide-react";
import { useI18n } from "../i18n";
import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

interface ConfirmRequest {
  options: ConfirmOptions;
  resolve: (value: boolean) => void;
}

const ConfirmContext = createContext<ConfirmFn | null>(null);

/**
 * Promise-based shadcn confirmation dialog for imperative flows such as
 * command handlers. Replaces browser `window.confirm` without pulling dialog
 * markup into every feature component.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const [open, setOpen] = useState(false);
  const activeRef = useRef<ConfirmRequest | null>(null);

  const confirm = useCallback<ConfirmFn>((options) => {
    activeRef.current?.resolve(false);
    return new Promise<boolean>((resolve) => {
      const next = { options, resolve };
      activeRef.current = next;
      setRequest(next);
      setOpen(true);
    });
  }, []);

  const settle = useCallback((value: boolean) => {
    const current = activeRef.current;
    if (!current) return;
    activeRef.current = null;
    current.resolve(value);
    setOpen(false);
  }, []);

  const destructive = request?.options.destructive ?? false;
  const confirmLabel = request?.options.confirmLabel ?? t("common.confirm");
  const cancelLabel = request?.options.cancelLabel ?? t("common.cancel");

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!next) settle(false);
        }}
      >
        <AlertDialogContent>
          <div className="flex items-start gap-3">
            <span
              className={cn(
                "mt-0.5 grid size-8 shrink-0 place-items-center rounded-full",
                destructive
                  ? "bg-destructive/10 text-destructive"
                  : "bg-primary/10 text-primary",
              )}
              aria-hidden
            >
              <AlertTriangle className="size-4" />
            </span>
            <AlertDialogHeader className="min-w-0 flex-1">
              <AlertDialogTitle>{request?.options.title ?? ""}</AlertDialogTitle>
              {request?.options.description ? (
                <AlertDialogDescription>
                  {request.options.description}
                </AlertDialogDescription>
              ) : null}
            </AlertDialogHeader>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => settle(false)}>
              {cancelLabel}
            </AlertDialogCancel>
            <AlertDialogAction
              variant={destructive ? "destructive" : "default"}
              className={
                destructive
                  ? "bg-destructive text-white hover:bg-destructive/90"
                  : undefined
              }
              onClick={() => settle(true)}
            >
              {confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const confirm = useContext(ConfirmContext);
  if (!confirm) {
    throw new Error("useConfirm must be used within ConfirmProvider");
  }
  return confirm;
}
