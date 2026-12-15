import {
  createContext,
  useCallback,
  useContext,
  useSyncExternalStore,
} from "react";
import type { NostrRuntime, SubscriptionHandle } from "@formstr/kanban-sdk";
import { verifyEvent, type Event } from "nostr-tools";
import { openEventCache } from "../../services/eventCache";
import { createClient } from "../../services/kanban";
import { normalizeRelay } from "../../utils/preferences";

export type Profile = {
  name: string;
  username?: string;
  about?: string;
  picture?: string;
  banner?: string;
  website?: string;
  nip05?: string;
};

const emptyProfile: Profile = { name: "" };
const publicKey = /^[a-f0-9]{64}$/;
const text = (field: unknown, limit: number) =>
  typeof field === "string" ? field.trim().slice(0, limit) : "";

function httpsUrl(value: unknown) {
  const input = text(value, 2049);
  if (!input || input.length > 2048) return;
  try {
    const url = new URL(input);
    if (url.protocol === "https:" && !url.username && !url.password)
      return url.href;
  } catch {
    // Metadata can contain arbitrary strings.
  }
}

export function readProfile(event: Event, pubkey: string): Profile | null {
  try {
    if (
      event.kind !== 0 ||
      event.pubkey !== pubkey ||
      !Number.isSafeInteger(event.created_at) ||
      event.created_at < 0 ||
      !verifyEvent(structuredClone(event))
    )
      return null;
    if (event.content.length > 65_536) return null;
    const content = JSON.parse(event.content);
    if (!content || typeof content !== "object" || Array.isArray(content))
      return null;
    const username = text(content.name, 100) || text(content.username, 100);
    return {
      name:
        text(content.display_name, 100) ||
        text(content.displayName, 100) ||
        username,
      username,
      about: text(content.about, 1200),
      picture: httpsUrl(content.picture),
      banner: httpsUrl(content.banner),
      website: httpsUrl(content.website),
      nip05: text(content.nip05, 254),
    };
  } catch {
    return null;
  }
}

/** One relay subscription per batch of visible identities, shared across the workspace. */
export class ProfileDirectory {
  private readonly records = new Map<
    string,
    { profile: Profile; timestamp: number; id: string }
  >();
  private readonly listeners = new Map<string, Set<() => void>>();
  private subscriptions: SubscriptionHandle[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;

  private accountRead?: SubscriptionHandle;
  private profileCache?: ReturnType<typeof openEventCache>;

  constructor(
    private readonly runtime: Pick<NostrRuntime, "subscribe" | "dispose">,
    private readonly relays: string[],
    private readonly accountKey?: string,
  ) {}

  get(pubkey: string) {
    return this.records.get(pubkey)?.profile ?? emptyProfile;
  }

  observe(pubkey: string, listener: () => void) {
    if (!publicKey.test(pubkey)) return () => {};
    let group = this.listeners.get(pubkey);
    if (!group) {
      group = new Set();
      this.listeners.set(pubkey, group);
    }
    const first = group.size === 0;
    group.add(listener);
    if (first) {
      if (pubkey === this.accountKey) this.watchAccount(pubkey);
      else this.schedule();
    }
    return () => {
      group.delete(listener);
      if (!group.size) {
        this.listeners.delete(pubkey);
        if (pubkey === this.accountKey) {
          this.accountRead?.unsub();
          this.accountRead = undefined;
        } else this.schedule();
      }
    };
  }

  private watchAccount(pubkey: string) {
    this.profileCache ??= openEventCache("profile:" + pubkey, this.relays);
    const filter = { kinds: [0], authors: [pubkey], limit: 1 };
    const replay = this.profileCache?.observe(
      filter,
      (event) => this.ingest(event),
      () => {},
    );
    const remote = this.runtime.subscribe(this.relays, [filter], {
      onEvent: (event) => {
        if (event.pubkey === pubkey && this.ingest(event))
          this.profileCache?.ingest([event]);
      },
    });
    this.accountRead = {
      unsub() {
        replay?.unobserve();
        remote.unsub();
      },
    };
  }

  private schedule() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.subscriptions.forEach((subscription) => subscription.unsub());
      this.subscriptions = [];
      const authors = [...this.listeners.keys()].filter(
        (key) => key !== this.accountKey,
      );
      for (let offset = 0; offset < authors.length; offset += 64) {
        this.subscriptions.push(
          this.runtime.subscribe(
            this.relays,
            [{ kinds: [0], authors: authors.slice(offset, offset + 64) }],
            { onEvent: (event) => this.ingest(event) },
          ),
        );
      }
    }, 60);
  }

  private ingest(event: Event) {
    const listeners = this.listeners.get(event.pubkey);
    if (!listeners) return;
    const record = this.records.get(event.pubkey);
    if (
      record &&
      (record.timestamp > event.created_at ||
        (record.timestamp === event.created_at && record.id <= event.id))
    )
      return;
    const profile = readProfile(event, event.pubkey);
    if (!profile) return;
    this.records.delete(event.pubkey);
    this.records.set(event.pubkey, {
      profile,
      timestamp: event.created_at,
      id: event.id,
    });
    if (this.records.size > this.listeners.size + 256) {
      for (const key of this.records.keys()) {
        if (!this.listeners.has(key)) {
          this.records.delete(key);
          break;
        }
      }
    }
    listeners.forEach((notify) => notify());
    return true;
  }

  dispose() {
    this.accountRead?.unsub();
    this.accountRead = undefined;
    this.profileCache?.close();
    clearTimeout(this.timer);
    this.timer = undefined;
    this.subscriptions.forEach((subscription) => subscription.unsub());
    this.subscriptions = [];
    this.listeners.clear();
    this.records.clear();
    this.runtime.dispose?.();
  }
}

const defaultProfileRelays = ["wss://purplepag.es", "wss://relay.primal.net"];

export function createProfileDirectory(
  boardRelays: readonly string[],
  profileRelays = import.meta.env.VITE_KANBAN_PROFILE_RELAYS,
  accountKey?: string,
) {
  const extra =
    profileRelays === undefined
      ? defaultProfileRelays
      : profileRelays.split(",");
  const relays = [
    ...new Set(
      [...boardRelays, ...extra].flatMap((value) => {
        try {
          return [normalizeRelay(value)];
        } catch {
          return [];
        }
      }),
    ),
  ];
  // Profile lookups use only public metadata and never request a signature.
  const client = createClient(relays);
  return new ProfileDirectory(
    { subscribe: client.runtime.subscribe, dispose: client.dispose },
    [...client.sdk.relays],
    accountKey,
  );
}

export const ProfileContext = createContext<ProfileDirectory | null>(null);

export function useProfile(pubkey?: string | null) {
  const directory = useContext(ProfileContext);
  const key = pubkey ?? "";
  const subscribe = useCallback(
    (listener: () => void) => directory?.observe(key, listener) ?? (() => {}),
    [directory, key],
  );
  const snapshot = () => directory?.get(key) ?? emptyProfile;
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
