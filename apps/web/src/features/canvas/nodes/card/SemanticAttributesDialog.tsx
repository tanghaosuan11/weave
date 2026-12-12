import type {
  KnowledgeObjectDetails,
  KnowledgeObjectType,
} from "@thinking/core";
import {
  objectTypeIcon,
  objectTypeLabelKey,
} from "../../../knowledge/object-type-meta";
import { useI18n } from "../../../../i18n";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { hasSemanticFields, SemanticFields } from "./SemanticFields";

interface SemanticAttributesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  objectType: KnowledgeObjectType;
  details: KnowledgeObjectDetails | null;
  disabled?: boolean;
  onChange: (details: KnowledgeObjectDetails) => void;
  onDone?: () => void;
}

export function SemanticAttributesDialog({
  open,
  onOpenChange,
  objectType,
  details,
  disabled,
  onChange,
  onDone,
}: SemanticAttributesDialogProps) {
  const { t } = useI18n();

  if (!hasSemanticFields(objectType)) return null;

  const TypeIcon = objectTypeIcon(objectType);

  async function handleOpenChange(next: boolean) {
    if (!next) onDone?.();
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => void handleOpenChange(next)}>
      <DialogContent className="gap-0 p-0 sm:max-w-md" showCloseButton>
        <DialogHeader className="border-b border-border/80 px-4 py-3">
          <div className="flex items-center gap-2 pr-6">
            <span className="grid size-7 place-items-center rounded-md bg-muted text-muted-foreground">
              <TypeIcon className="size-3.5" />
            </span>
            <div className="min-w-0">
              <DialogTitle>{t("card.attrsDialogTitle")}</DialogTitle>
              <DialogDescription>
                {t("card.attrsDialogDesc", {
                  type: t(objectTypeLabelKey(objectType)),
                })}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="grid gap-3 px-4 py-4">
          <SemanticFields
            objectType={objectType}
            details={details}
            disabled={disabled}
            onChange={onChange}
          />
        </div>

        <DialogFooter className="mx-0 mb-0 rounded-none border-border/80 bg-transparent">
          <Button
            type="button"
            size="sm"
            onClick={() => void handleOpenChange(false)}
          >
            {t("card.attrsDialogDone")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
