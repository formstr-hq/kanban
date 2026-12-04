import { useCallback, useEffect, useRef, useState } from "react";

/** Coalesce relay bursts and prevent a response from a departed route/session from winning. */
export function useResource<T>(
  load: (onPartial: (data: T) => void) => Promise<T>,
  initial: T,
) {
  const [state, setState] = useState({
    data: initial,
    loading: true,
    error: "",
  });
  const current = useRef<(() => Promise<void>) | null>(null);
  useEffect(() => {
    let alive = true;
    let pending: Promise<void> | null = null;
    let again = false;
    const refresh = (): Promise<void> => {
      if (!alive) return Promise.resolve();
      if (pending) {
        again = true;
        return pending;
      }
      setState((s) => ({ ...s, loading: true, error: "" }));
      pending = (async () => {
        do {
          again = false;
          try {
            const data = await load((data) => {
              if (alive) setState({ data, loading: true, error: "" });
            });
            if (alive) setState({ data, loading: false, error: "" });
          } catch (err) {
            if (alive)
              setState((s) => ({
                ...s,
                loading: false,
                error:
                  err instanceof Error
                    ? err.message
                    : "Unable to load relay data.",
              }));
          }
        } while (alive && again);
      })().finally(() => {
        pending = null;
      });
      return pending;
    };
    current.current = refresh;
    void refresh();
    return () => {
      alive = false;
      current.current = null;
    };
  }, [load]);
  const refresh = useCallback(
    () => current.current?.() ?? Promise.resolve(),
    [],
  );
  return { ...state, refresh };
}
