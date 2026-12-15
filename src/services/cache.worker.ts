import {
  IndexedDBStorage,
  type FromWorker,
  type ToWorker,
} from "@formstr/local-relay";
import {
  matchFilter,
  matchFilters,
  type Event,
  type Filter,
} from "nostr-tools";

type Session = { namespace: string; port: MessagePort };
type CacheRequest = ToWorker | { kind: "close" | "flush" };

// Serve the local-relay client's cache-only interests from the original wire
// events. The SDK needs kind-5 tombstones and competing revisions, including
// equal-timestamp candidates and encrypted events it can validate only after decryption.
self.onmessage = ({ data: { namespace, port } }: MessageEvent<Session>) => {
  const storage = new IndexedDBStorage(namespace);
  const subscriptions = new Map<string, Filter[]>();
  const byKind = new Map<number, Map<string, Event>>();
  function index(event: Event) {
    let rows = byKind.get(event.kind);
    if (!rows) {
      rows = new Map();
      byKind.set(event.kind, rows);
    }
    rows.set(event.id, event);
  }
  const ready = storage.loadAll().then((events) => events.forEach(index));
  const send = (message: FromWorker) => port.postMessage(message);
  let writing = Promise.resolve();

  function replay(filter: Filter) {
    const matches: Event[] = [];
    for (const kind of filter.kinds ?? byKind.keys()) {
      for (const event of byKind.get(kind)?.values() ?? []) {
        if (matchFilter(filter, event)) matches.push(event);
      }
    }
    matches.sort(
      (a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id),
    );
    return filter.limit === undefined
      ? matches
      : matches.slice(0, filter.limit);
  }

  port.onmessage = async ({ data, ports }: MessageEvent<CacheRequest>) => {
    await ready;
    switch (data.kind) {
      case "observe": {
        subscriptions.set(data.subId, data.filters);
        const seen = new Set<string>();
        for (const filter of data.filters) {
          for (const event of replay(filter)) {
            if (seen.has(event.id)) continue;
            seen.add(event.id);
            send({ kind: "nostr", msg: ["EVENT", data.subId, event] });
          }
        }
        send({ kind: "nostr", msg: ["EOSE", data.subId] });
        break;
      }
      case "unobserve":
        subscriptions.delete(data.subId);
        break;
      case "ingest": {
        const fresh: Event[] = [];
        for (const {
          id,
          pubkey,
          created_at,
          kind,
          tags,
          content,
          sig,
        } of data.events) {
          if (byKind.get(kind)?.has(id)) continue;
          const event = { id, pubkey, created_at, kind, tags, content, sig };
          index(event);
          fresh.push(event);
          for (const [subId, filters] of subscriptions) {
            if (matchFilters(filters, event))
              send({ kind: "nostr", msg: ["EVENT", subId, event] });
          }
        }
        // IndexedDB serializes write transactions on the events store. Awaiting
        // the most recent one below also covers preceding live echoes of a write.
        if (fresh.length) writing = storage.batchPut(fresh);
        break;
      }
      case "flush":
        await writing;
        ports[0].postMessage(null);
        ports[0].close();
        break;
      case "close":
        subscriptions.clear();
        port.close();
        break;
    }
  };
};
