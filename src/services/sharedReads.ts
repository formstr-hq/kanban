import type { Event, Filter } from "nostr-tools";
import type { openEventCache } from "./eventCache";
import type { Listen } from "./relayRead";

type Handlers = Parameters<Listen>[2];
type Status = "complete" | "failed" | "reconnecting";

/** One live REQ and one local replay per filter in this signer/relay session. */
export function sharedReads(
  upstream: Listen,
  cache: ReturnType<typeof openEventCache>,
  valid: (event: Event, filter: Filter) => boolean,
): Listen {
  const interests = new Map<string, ReturnType<typeof open>>();
  function open(urls: string[], filter: Filter) {
    const listeners = new Set<Handlers>();
    const events = new Map<string, Event>();
    const status = new Map<string, Status>();
    function deliver(event: Event) {
      if (events.has(event.id)) return;
      events.set(event.id, event);
      for (const listener of listeners) listener.event(event);
    }
    function notify(url: string, state: Status) {
      if (state === "reconnecting" && status.get(url) === "failed") return;
      status.set(url, state);
      for (const listener of listeners) listener[state](url);
    }
    let finishReplay!: () => void;
    const replay = new Promise<void>((resolve) => {
      finishReplay = resolve;
    });
    const local = cache?.observe(
      filter,
      (event) => {
        if (valid(event, filter)) deliver(event);
      },
      finishReplay,
    );
    if (!local) finishReplay();
    const remote = upstream(urls, filter, {
      event(event) {
        if (events.has(event.id)) return;
        cache?.ingest([event]);
        // A fast remote replay cannot get ahead of this filter's cached revisions.
        void replay.then(() => deliver(event));
      },
      complete: (url) => notify(url, "complete"),
      failed: (url) => notify(url, "failed"),
      reconnecting: (url) => notify(url, "reconnecting"),
    });
    return {
      listeners,
      replay,
      events,
      status,
      restart: remote.restart,
      stop() {
        local?.unobserve();
        finishReplay();
        remote.stop();
      },
    };
  }
  return (urls, filter, listener) => {
    const key = JSON.stringify([urls, filter]);
    let interest = interests.get(key);
    if (!interest) {
      interest = open(urls, filter);
      interests.set(key, interest);
    }
    const current = interest;
    current.listeners.add(listener);
    for (const event of current.events.values()) listener.event(event);
    for (const [url, state] of current.status) listener[state](url);
    return {
      replay: current.replay,
      restart: current.restart,
      stop() {
        if (current.listeners.delete(listener) && !current.listeners.size) {
          current.stop();
          interests.delete(key);
        }
      },
    };
  };
}
