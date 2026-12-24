import {
  useLayoutEffect,
  useRef,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { useI18n } from "../../../../i18n";
import { cn } from "@/lib/utils";

interface CardTitleProps {
  /** Persisted/display title (read mode). */
  displayTitle: string;
  /** Local edit value (focused editing). */
  value: string;
  focused: boolean;
  /** Direct title entry when the user double-clicks the title itself. */
  focusOnEdit?: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
  onBlur: () => void;
  className?: string;
}

function stop(event: ReactMouseEvent) {
  event.stopPropagation();
}

/**
 * Editorial card title: 16px, relaxed line height, wraps up to two lines.
 * Focused editing uses the same heading geometry as the reading state —
 * no separate form skin, while title and Markdown body stay separate fields.
 */
export function CardTitle({
  displayTitle,
  value,
  focused,
  focusOnEdit = false,
  disabled,
  onChange,
  onBlur,
  className,
}: CardTitleProps) {
  const { t } = useI18n();
  const editorRef = useRef<HTMLHeadingElement | null>(null);

  // Keep the inline title editor visually identical to the display heading.
  // ContentEditable owns the text while focused; React only seeds/syncs it when
  // the editor is not focused, avoiding caret jumps during IME input.
  useLayoutEffect(() => {
    const element = editorRef.current;
    if (!element) return;
    const isActive = document.activeElement === element;
    if (!isActive && element.textContent !== value) {
      element.textContent = value;
    }
    if (focused && focusOnEdit && !isActive) {
      element.focus();
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  }, [focused, focusOnEdit, value]);

  if (!focused && !displayTitle.trim()) return null;

  if (focused) {
    return (
      <h3
        key="editable-title"
        ref={editorRef}
        data-card-title
        contentEditable={!disabled}
        suppressContentEditableWarning
        role="textbox"
        aria-label={t("card.titleInput")}
        data-placeholder={t("card.titlePlaceholder")}
        className={cn(
          "nodrag nopan min-h-[1.2em] max-w-full cursor-text rounded-sm whitespace-pre-wrap break-words text-[1rem] leading-[1.45] font-semibold tracking-[-0.01em] text-[color:var(--card-title)] outline-none empty:before:pointer-events-none empty:before:font-normal empty:before:text-[color:var(--card-meta)] empty:before:content-[attr(data-placeholder)] focus-visible:ring-2 focus-visible:ring-[color:var(--canvas-selection-ring)] [overflow-wrap:anywhere]",
          disabled && "opacity-60",
          className,
        )}
        onInput={(event) => {
          const next = event.currentTarget.textContent ?? "";
          onChange(next.replace(/[\r\n]+/g, " "));
        }}
        onBlur={onBlur}
        onDoubleClick={stop}
        onMouseDown={stop}
        onPointerDown={stop}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === "Escape") {
            event.currentTarget.blur();
          }
        }}
      />
    );
  }

  return (
    <h3
      data-card-title
      className={cn(
        "line-clamp-2 min-w-0 text-[1rem] leading-[1.45] font-semibold tracking-[-0.01em] break-words text-[color:var(--card-title)] [overflow-wrap:anywhere]",
        className,
      )}
      title={displayTitle}
    >
      {displayTitle}
    </h3>
  );
}
