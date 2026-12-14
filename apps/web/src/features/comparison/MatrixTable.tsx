import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface MatrixColumn {
  key: string;
  label: ReactNode;
}

export interface MatrixRow {
  key: string;
  header: ReactNode;
  cells: Record<string, ReactNode>;
}

export interface MatrixTableProps {
  rowHeader: ReactNode;
  columns: MatrixColumn[];
  rows: MatrixRow[];
  className?: string;
  minWidthClassName?: string;
}

/**
 * Shared matrix shell used by Compare and the Decision Lens. It only owns
 * layout, borders and horizontal scrolling; callers render their own cells.
 */
export function MatrixTable({
  rowHeader,
  columns,
  rows,
  className,
  minWidthClassName = "min-w-[42rem]",
}: MatrixTableProps) {
  return (
    <div
      className={cn(
        "overflow-x-auto rounded-lg border border-border/70",
        className,
      )}
    >
      <table
        className={cn(
          "w-full border-collapse text-left text-xs",
          minWidthClassName,
        )}
      >
        <thead>
          <tr className="bg-muted/40">
            <th className="w-40 border-b border-border/70 px-2.5 py-2 font-medium">
              {rowHeader}
            </th>
            {columns.map((column) => (
              <th
                key={column.key}
                className="min-w-36 border-b border-l border-border/70 px-2.5 py-2 font-medium"
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="align-top">
              <th className="border-b border-border/60 px-2.5 py-2 font-medium">
                {row.header}
              </th>
              {columns.map((column) => (
                <td
                  key={column.key}
                  className="border-b border-l border-border/60 px-2.5 py-2"
                >
                  {row.cells[column.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
