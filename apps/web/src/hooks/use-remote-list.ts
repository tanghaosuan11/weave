import { useEffect, useState } from "react";
import { useCanvasUI } from "../state/canvas-ui";

export function useRemoteQuery<T>(
  key: string | null,
  loader: () => Promise<T>,
  fallback: T,
): T {
  const dataVersion = useCanvasUI((s) => s.dataVersion);
  const [value, setValue] = useState<T>(fallback);

  useEffect(() => {
    let cancelled = false;
    if (!key) {
      setValue(fallback);
      return;
    }
    void loader()
      .then((data) => {
        if (!cancelled) setValue(data);
      })
      .catch(() => {
        if (!cancelled) setValue(fallback);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, dataVersion]);

  return value;
}
