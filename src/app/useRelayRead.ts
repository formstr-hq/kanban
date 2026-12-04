import { useCallback, useEffect, useRef, useState } from "react";
import type { ObserveRelayRead, RelaySnapshot } from "../services/relayRead";

export function useRelayRead<T>(observe: ObserveRelayRead<T> | null, initial: T) {
  const [snapshot, setSnapshot] = useState<RelaySnapshot<T>>({
    data: initial,
    loading: !!observe,
    error: "",
  });
  const current = useRef<ReturnType<ObserveRelayRead<T>> | null>(null);
  useEffect(() => {
    if (!observe) return;
    const stream = observe(setSnapshot, (error) =>
      setSnapshot((previous) => ({ ...previous, loading: false, error })),
    );
    current.current = stream;
    return () => {
      stream.stop();
      current.current = null;
    };
  }, [observe]);
  const refresh = useCallback(async () => current.current?.refresh(), []);
  const recompute = useCallback(() => current.current?.refresh(false), []);
  return { ...snapshot, refresh, recompute };
}
