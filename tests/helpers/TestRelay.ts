import { type AddressInfo } from "node:net";
import { WebSocket, WebSocketServer } from "ws";
import {
  matchFilters,
  verifyEvent,
  type Event,
  type Filter,
} from "nostr-tools";

// A listening loopback relay. Deliberately retains superseded events and ignores
// NIP-09 so the client's winner selection and tombstone checks do real work.
export class TestRelay {
  server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  events: Event[] = [];
  rejectWrites = false;
  rejectReads = false;
  holdSnapshot?: (send: () => void) => void;
  subscriptions = new Map<WebSocket, Map<string, Filter[]>>();
  get url() {
    return "ws://127.0.0.1:" + (this.server.address() as AddressInfo).port;
  }

  constructor() {
    this.server.on("connection", (socket) => {
      const subscriptions = new Map<string, Filter[]>();
      this.subscriptions.set(socket, subscriptions);
      socket.on("close", () => this.subscriptions.delete(socket));
      socket.on("message", (raw) => {
        const [op, value, ...rest] = JSON.parse(raw.toString());
        if (op === "CLOSE") subscriptions.delete(value);
        if (op === "REQ") {
          if (this.rejectReads)
            return socket.send(JSON.stringify(["CLOSED", value, "restricted"]));
          subscriptions.set(value, rest);
          const snapshot = () => {
            if (
              socket.readyState !== WebSocket.OPEN ||
              !subscriptions.has(value)
            )
              return;
            for (const event of this.events.filter((item) =>
              matchFilters(rest, item),
            ))
              socket.send(JSON.stringify(["EVENT", value, event]));
            socket.send(JSON.stringify(["EOSE", value]));
          };
          if (this.holdSnapshot) this.holdSnapshot(snapshot);
          else snapshot();
        }
        if (op === "EVENT") {
          const event = value as Event;
          const accepted = !this.rejectWrites && verifyEvent(event);
          socket.send(
            JSON.stringify([
              "OK",
              event.id,
              accepted,
              accepted ? "" : "restricted",
            ]),
          );
          if (accepted) this.insert(event);
        }
      });
    });
  }

  insert(event: Event) {
    this.events.push(event);
    for (const [socket, subs] of this.subscriptions) {
      for (const [id, filters] of subs) {
        if (matchFilters(filters, event))
          socket.send(JSON.stringify(["EVENT", id, event]));
      }
    }
  }

  async close() {
    for (const socket of this.server.clients) socket.terminate();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}
