import { useEffect, useState } from "react";
import { SimplePool, verifyEvent, type Event } from "nostr-tools";

export type Profile = { name: string; about?: string };

export function readProfile(event: Event, pubkey: string): Profile | null {
  try {
    if (
      event.kind !== 0 ||
      event.pubkey !== pubkey ||
      !verifyEvent(structuredClone(event))
    )
      return null;
    const content = JSON.parse(event.content);
    const text = (field: unknown, limit: number) =>
      typeof field === "string" ? field.trim().slice(0, limit) : "";
    return {
      name: text(content.display_name, 100) || text(content.name, 100),
      about: text(content.about, 600),
    };
  } catch {
    return null;
  }
}

export function useProfile(
  pubkey: string | null | undefined,
  relays: readonly string[],
): Profile {
  const [loaded, setLoaded] = useState<{
    pubkey: string;
    profile: Profile;
  } | null>(null);
  const relayKey = JSON.stringify(relays);
  useEffect(() => {
    if (!pubkey || !/^[a-f0-9]{64}$/.test(pubkey)) return;
    const pool = new SimplePool();
    let active = true;
    let newest: Event | undefined;
    const subscription = pool.subscribeMany(
      JSON.parse(relayKey),
      { kinds: [0], authors: [pubkey], limit: 1 },
      {
        onevent(event) {
          if (
            !active ||
            (newest &&
              (newest.created_at > event.created_at ||
                (newest.created_at === event.created_at &&
                  newest.id <= event.id)))
          )
            return;
          const profile = readProfile(event, pubkey);
          if (profile) {
            newest = event;
            setLoaded({ pubkey, profile });
          }
        },
      },
    );
    return () => {
      active = false;
      subscription.close();
      pool.destroy();
    };
  }, [pubkey, relayKey]);
  return loaded && loaded.pubkey === pubkey ? loaded.profile : { name: "" };
}
