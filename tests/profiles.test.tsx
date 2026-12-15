import { once } from "node:events";
import { TestRelay } from "./helpers/TestRelay";
import { finalizeEvent, generateSecretKey } from "nostr-tools";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import type { NostrRuntime } from "@formstr/kanban-sdk";
import { ProfileDetails } from "../src/components/NostrProfile";
import {
  createProfileDirectory,
  ProfileDirectory,
  readProfile,
} from "../src/features/auth/useProfile";

function metadata(secret: Uint8Array, content: unknown, created_at = 1) {
  return finalizeEvent(
    { kind: 0, created_at, tags: [], content: JSON.stringify(content) },
    secret,
  );
}

afterEach(() => vi.useRealTimers());

it("keeps valid profile URLs and rejects unsafe or malformed metadata", () => {
  const secret = generateSecretKey();
  const event = metadata(secret, {
    name: " jan ",
    picture: "data:image/svg+xml,invalid",
    banner: "https://example.org/cover.png",
    website: "https://alice:secret@example.org",
    nip05: "jan@example.org",
  });
  expect(readProfile(event, event.pubkey)).toMatchObject({
    name: "jan",
    banner: "https://example.org/cover.png",
    picture: undefined,
    website: undefined,
    nip05: "jan@example.org",
  });
  const invalid = metadata(secret, []);
  expect(readProfile(invalid, invalid.pubkey)).toBeNull();
});

it("batches profile subscriptions, keeps the newest valid replacement and stops watching released keys", () => {
  vi.useFakeTimers();
  const key = generateSecretKey();
  const old = metadata(key, { name: "Old name" });
  const current = metadata(key, { name: "Current name" }, 3);
  const other = metadata(generateSecretKey(), { name: "Other user" });
  const unsubscribe = vi.fn();
  const subscribe = vi.fn<NostrRuntime["subscribe"]>(() => ({
    unsub: unsubscribe,
  }));
  const directory = new ProfileDirectory({ subscribe }, [
    "wss://relay.example",
  ]);
  const listener = vi.fn();
  const stop = directory.observe(old.pubkey, listener);
  const stopDuplicate = directory.observe(old.pubkey, vi.fn());
  const stopOther = directory.observe(other.pubkey, vi.fn());
  vi.runOnlyPendingTimers();
  expect(subscribe).toHaveBeenCalledTimes(1);
  expect(subscribe.mock.calls[0][1]).toEqual([
    { kinds: [0], authors: [old.pubkey, other.pubkey] },
  ]);
  const ingest = subscribe.mock.calls[0][2]?.onEvent;
  ingest?.(current);
  ingest?.(old);
  ingest?.({ ...current, created_at: 4 });
  expect(directory.get(old.pubkey).name).toBe("Current name");
  expect(listener).toHaveBeenCalledTimes(1);
  stop();
  stopDuplicate();
  stopOther();
  vi.runOnlyPendingTimers();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  expect(subscribe).toHaveBeenCalledTimes(1);
  directory.dispose();
});

it("renders the avatar and banner by default without a referrer", () => {
  const event = metadata(generateSecretKey(), {
    display_name: "Avery Chen",
    name: "avery",
    about: "<b>Board designer</b>",
    picture: "https://example.org/face.png",
    banner: "https://example.org/cover.png",
  });
  const profile = readProfile(event, event.pubkey)!;
  const markup = renderToStaticMarkup(
    <ProfileDetails pubkey={event.pubkey} profile={profile} />,
  );
  expect(markup).toContain('src="https://example.org/face.png"');
  expect(markup).toContain('src="https://example.org/cover.png"');
  expect(markup).toContain('referrerPolicy="no-referrer"');
  expect(markup).toContain("&lt;b&gt;Board designer&lt;/b&gt;");
});

it("shows profiles available only on the separate metadata relay and accepts live updates", async () => {
  const boardRelay = new TestRelay();
  const metadataRelay = new TestRelay();
  await Promise.all([
    once(boardRelay.server, "listening"),
    once(metadataRelay.server, "listening"),
  ]);
  const directory = createProfileDirectory([boardRelay.url], metadataRelay.url);
  try {
    const secret = generateSecretKey();
    const first = metadata(secret, {
      displayName: "Avery Chen",
      username: "avery",
      picture: "https://example.org/avery.png",
    });
    metadataRelay.insert(first);
    directory.observe(first.pubkey, () => {});
    await vi.waitFor(() =>
      expect(directory.get(first.pubkey)).toMatchObject({
        name: "Avery Chen",
        username: "avery",
        picture: "https://example.org/avery.png",
      }),
    );
    metadataRelay.insert(
      metadata(
        secret,
        {
          display_name: "Avery C.",
          picture: "https://example.org/avery-new.png",
        },
        2,
      ),
    );
    await vi.waitFor(() =>
      expect(directory.get(first.pubkey)).toMatchObject({
        name: "Avery C.",
        picture: "https://example.org/avery-new.png",
      }),
    );
    expect(boardRelay.events).toEqual([]);
    expect(metadataRelay.events.every((event) => event.kind === 0)).toBe(true);
  } finally {
    directory.dispose();
    await Promise.all([boardRelay.close(), metadataRelay.close()]);
  }
});

it("keeps the account profile request running while the visible roster changes", () => {
  vi.useFakeTimers();
  const me = metadata(generateSecretKey(), {
    name: "Owner",
    picture: "https://example.org/me.png",
  });
  const member = metadata(generateSecretKey(), { name: "Editor" });
  const unsub = vi.fn();
  const subscribe = vi.fn<NostrRuntime["subscribe"]>(() => ({
    unsub: vi.fn(),
  }));
  subscribe.mockReturnValueOnce({ unsub });
  const directory = new ProfileDirectory(
    { subscribe },
    ["wss://relay.example"],
    me.pubkey,
  );
  directory.observe(me.pubkey, vi.fn());
  expect(subscribe.mock.calls[0][1]).toEqual([
    { kinds: [0], authors: [me.pubkey], limit: 1 },
  ]);
  const stop = directory.observe(member.pubkey, vi.fn());
  vi.runOnlyPendingTimers();
  expect(subscribe.mock.calls[1][1]).toEqual([
    { kinds: [0], authors: [member.pubkey] },
  ]);
  stop();
  vi.runOnlyPendingTimers();
  expect(unsub).not.toHaveBeenCalled();
  subscribe.mock.calls[0][2]?.onEvent?.(me);
  expect(directory.get(me.pubkey).picture).toBe("https://example.org/me.png");
  directory.dispose();
  expect(unsub).toHaveBeenCalledOnce();
});
