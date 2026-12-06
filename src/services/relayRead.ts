import { matchFilter, type Event, type Filter } from "nostr-tools";

export type RelaySnapshot<T> = { data: T; loading: boolean; error: string };
export type ObserveRelayRead<T> = (
  update: (snapshot: RelaySnapshot<T>) => void,
  reportError: (error: string) => void,
) => { stop(): void; refresh(restart?: boolean): void };

type Listen = (
  urls: string[],
  filter: Filter,
  handlers: {
    event(event: Event): void;
    complete(url: string): void;
    failed(url: string): void;
    reconnecting(url: string): void;
  },
) => { stop(): void; restart(): void };

/** Replay SDK reads against the verified events received so far. EOSE only
 * controls loading status. The subscriptions keep receiving live updates. */
export function relayRead<T>(
  listen: Listen,
  read: (query: (urls: string[], filter: Filter) => Promise<Event[]>) => Promise<T>,
  update: (snapshot: RelaySnapshot<T>) => void,
  reportError: (error: string) => void,
  onEvent?: (event: Event) => void,
) {
  const queries = new Map<
    string,
    { events: Map<string, Event>; completed: Set<string>; failures: Set<string> } &
      ReturnType<Listen>
  >();
  let stopped = false;
  let running = false;
  let dirty = false;

  async function fold() {
    if (running || stopped) return;
    running = true;
    try {
      while (dirty && !stopped) {
        dirty = false;
        const used = new Set<string>();
        let loading = false;
        let failed = false;
        const data = await read(async (urls, filter) => {
          // SDK deletion queries can grow as boards from more owners arrive.
          // Share one tombstone subscription per owner across those queries.
          const filters =
            filter.kinds?.length === 1 &&
            filter.kinds[0] === 5 &&
            filter.authors &&
            filter.authors.length > 1
              ? filter.authors.map((author) => ({ ...filter, authors: [author] }))
              : [filter];
          return filters.flatMap((scope) => {
            const key = JSON.stringify([urls, scope]);
            used.add(key);
            let entry = queries.get(key);
            if (!entry) {
              const record = {
                events: new Map<string, Event>(),
                completed: new Set<string>(),
                failures: new Set<string>(),
              };
              entry = Object.assign(
                record,
                listen(urls, scope, {
                  event(event) {
                    if (!record.events.has(event.id) && matchFilter(scope, event)) {
                      record.events.set(event.id, event);
                      onEvent?.(event);
                      refresh();
                    }
                  },
                  complete(url) {
                    record.completed.add(url);
                    refresh();
                  },
                  failed(url) {
                    record.completed.delete(url);
                    record.failures.add(url);
                    refresh();
                  },
                  reconnecting(url) {
                    if (record.failures.delete(url)) refresh();
                  },
                }),
              );
              queries.set(key, entry);
            }
            loading ||= !entry.completed.size && entry.failures.size < urls.length;
            failed ||= entry.failures.size === urls.length;
            return [...entry.events.values()];
          });
        });
        if (stopped) return;
        for (const [key, entry] of queries) {
          if (!used.has(key)) {
            entry.stop();
            queries.delete(key);
          }
        }
        update({
          data,
          loading,
          error: failed
            ? "A relay request failed. Check your relay connections and retry."
            : "",
        });
      }
    } finally {
      running = false;
    }
  }

  function refresh() {
    if (stopped || dirty) return;
    dirty = true;
    queueMicrotask(() => {
      void fold().catch(() => {
        if (!stopped) reportError("Unable to load relay data.");
      });
    });
  }

  refresh();
  return {
    stop() {
      stopped = true;
      for (const entry of queries.values()) entry.stop();
      queries.clear();
    },
    refresh(restart = true) {
      if (restart) {
        for (const entry of queries.values()) {
          entry.completed.clear();
          entry.restart();
        }
      }
      refresh();
    },
  };
}
