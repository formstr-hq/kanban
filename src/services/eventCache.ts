import { LocalRelayClient, type Channel } from "@formstr/local-relay";
import type { Event, Filter } from "nostr-tools";

let worker: Worker | undefined;

/** The app shares a worker. Each identity and relay configuration gets its own
 * port and IndexedDB namespace. Signing and decryption stay in the SDK. */
export function openEventCache(account: string, urls: string[]) {
  if (typeof Worker === "undefined") return;
  try {
    worker ??= new Worker(new URL("./cache.worker.ts", import.meta.url), {
      type: "module",
    });
  } catch {
    return; // Worker creation can be disabled by the embedding browser.
  }

  const host = worker;
  const { port1, port2 } = new MessageChannel();
  const namespace = "kanban:" + JSON.stringify([account, [...urls].sort()]);
  host.postMessage({ namespace, port: port2 }, [port2]);
  const channel: Channel = {
    post: (message) => port1.postMessage(message),
    onMessage(receive) {
      port1.onmessage = ({ data }) => receive(data);
    },
    close: () => port1.close(),
  };
  const local = new LocalRelayClient(channel, { unobserveGraceMs: 0 });
  const pending = new Set<() => void>();
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    host.removeEventListener("error", unavailable);
    channel.post({ kind: "close" });
    channel.close();
    for (const finish of pending) finish();
    pending.clear();
  }
  function unavailable() {
    // A missing worker asset must still allow remote reads and acknowledged writes.
    if (worker === host) worker = undefined;
    close();
  }
  host.addEventListener("error", unavailable);

  return {
    observe(
      filter: Filter,
      event: (event: Event) => void,
      complete: () => void,
    ) {
      if (closed) {
        complete();
        return;
      }
      pending.add(complete);
      const handle = local.observe(
        [filter],
        {
          onEvent: event,
          onEose() {
            pending.delete(complete);
            complete();
          },
        },
        { localOnly: true },
      );
      return {
        unobserve() {
          pending.delete(complete);
          if (!closed) handle.unobserve();
        },
      };
    },
    ingest(events: Event[]) {
      if (!closed) local.ingest(events);
    },
    commit(event: Event) {
      if (closed) return;
      local.ingest([event]);
      return new Promise<void>((resolve) => {
        const receipt = new MessageChannel();
        const finish = () => {
          pending.delete(finish);
          receipt.port1.close();
          resolve();
        };
        pending.add(finish);
        receipt.port1.onmessage = finish;
        port1.postMessage({ kind: "flush" }, [receipt.port2]);
      });
    },
    close,
  };
}
