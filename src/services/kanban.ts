import {
  KanbanSDK,
  ViewKeyRequiredError,
  KANBAN_KINDS as kinds,
  boardCoordinate,
  boardPointer,
  canComment,
  parsePublicBoard,
  parsePrivateBoard,
  decryptWithViewKey,
  getInvitationInboxRelays,
  collectDeleted,
  isDeleted,
  newestByDTag,
  type BoardDraft,
  type BoardInvitation,
  type KanbanBoard,
  type KanbanCard,
  type KanbanSigner,
  type NostrRuntime,
} from "@formstr/kanban-sdk";
import {
  SimplePool,
  verifyEvent,
  validateEvent,
  matchFilter,
  type Event,
  type EventTemplate,
  type Filter,
  type VerifiedEvent,
} from "nostr-tools";
import { relayRead, type ObserveRelayRead } from "./relayRead";
import { openEventCache } from "./eventCache";
import { sharedReads } from "./sharedReads";
import { normalizeRelay, parseRelayUrl } from "../utils/preferences";

const deadline = 5000;
const pubkeyPattern = /^[a-f0-9]{64}$/;
type Relay = Awaited<ReturnType<SimplePool["ensureRelay"]>>;
export type DiscoveredBoard = KanbanBoard & { firstKnownAt?: number };
export type AssignedTask = {
  board: KanbanBoard;
  card: KanbanCard & { firstKnownAt?: number };
};

function transportUrls(urls: readonly string[]) {
  const distinct = new Set<string>();
  for (const raw of urls) {
    try {
      distinct.add(parseRelayUrl(raw).href);
    } catch {
      /* Ignore unusable NIP-65 hints from other clients. */
    }
  }
  return [...distinct];
}

export async function probeRelay(url: string) {
  const relay = normalizeRelay(url);
  // A draft relay has not been authorized to request the user's signature.
  const client = createClient([relay]);
  try {
    await client.runtime.querySync([relay], { kinds: [0], limit: 1 });
  } finally {
    client.dispose();
  }
}

function validTimestamp(value: number) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 8.64e12;
}

function isTagArray(value: unknown): value is string[][] {
  return (
    Array.isArray(value) &&
    value.every(
      (row) =>
        Array.isArray(row) &&
        row.length > 0 &&
        row.every((cell) => typeof cell === "string"),
    )
  );
}

function validEvent(event: Event) {
  try {
    if (
      !validateEvent(event) ||
      !validTimestamp(event.created_at) ||
      !isTagArray(event.tags) ||
      !verifyEvent(event)
    )
      return false;
    if (event.kind === kinds.publicBoard) {
      const board = parsePublicBoard(event);
      if (!board || !validBoard(board)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function inBoard(board: KanbanBoard, pubkey: string) {
  return (
    board.pubkey === pubkey ||
    board.maintainers.includes(pubkey) ||
    board.members.includes(pubkey)
  );
}

function validBoard(board: KanbanBoard) {
  return (
    typeof board.title === "string" &&
    typeof board.description === "string" &&
    typeof board.id === "string" &&
    Array.isArray(board.columns) &&
    board.columns.every(
      (column) =>
        column &&
        typeof column.name === "string" &&
        typeof column.id === "string" &&
        Number.isFinite(column.order),
    ) &&
    new Set(board.columns.map((column) => column.id)).size ===
      board.columns.length &&
    isTagArray(board.rawTags) &&
    [...board.maintainers, ...board.members].every(
      (key) => typeof key === "string" && pubkeyPattern.test(key),
    )
  );
}

export function boardFilters(board: KanbanBoard): Filter[] {
  const writers = [...new Set([board.pubkey, ...board.maintainers])];
  const filters: Filter[] = [
    {
      kinds: [board.isPrivate ? kinds.privateBoard : kinds.publicBoard],
      authors: [board.pubkey],
      "#d": [board.id],
    },
    {
      kinds: [kinds.deletion],
      authors: [...new Set([...writers, ...board.members])],
    },
  ];
  if (!board.isPrivate)
    return [
      ...filters,
      {
        kinds: [kinds.publicCard],
        authors: writers,
        "#a": [boardCoordinate(board)],
      },
    ];
  if (board.viewKey) {
    const pointer = boardPointer(board, board.viewKey);
    filters.push({
      kinds: [kinds.membershipRemoval],
      authors: [board.pubkey],
      "#b": [pointer],
    });
    filters.push({
      kinds: [kinds.privateCard],
      authors: writers,
      "#b": [pointer],
    });
    filters.push({
      kinds: [kinds.privateComment],
      authors: [...new Set([...writers, ...board.members])],
      "#b": [pointer],
    });
  }
  return filters;
}

export function accountFilters(pubkey: string): Filter[] {
  return [
    {
      kinds: [
        kinds.publicBoard,
        kinds.privateBoard,
        kinds.boardList,
        kinds.deletion,
      ],
      authors: [pubkey],
    },
    {
      kinds: [kinds.publicBoard, kinds.inviteWrapType, kinds.membershipRemoval],
      "#p": [pubkey],
    },
    {
      kinds: [kinds.inviteGiftWrap],
      "#p": [pubkey],
      "#k": [String(kinds.inviteWrapType)],
    },
  ];
}

function matchesBoardScope(event: Event, filter: Filter) {
  return event.kind !== kinds.publicCard || !filter["#a"] ||
    filter["#a"].includes(event.tags.find(([name]) => name === "a")?.[1] ?? "");
}

function readSnapshot(
  relay: Relay,
  filter: Filter,
  timeout: number,
): Promise<Event[]> {
  // The library also synthesizes EOSE on timeout. Our earlier deadline rejects an
  // incomplete snapshot, particularly important for membership and deletions.
  return new Promise((resolve, reject) => {
    const events: Event[] = [];
    const subscription = relay.subscribe([filter], {
      onevent: (event) => {
        if (matchesBoardScope(event, filter)) events.push(event);
      },
      eoseTimeout: timeout + 1000,
      oneose: () => {
        clearTimeout(timer);
        resolve(events);
        if (!subscription.closed) subscription.close();
      },
      onclose: (reason) => {
        clearTimeout(timer);
        reject(new Error(reason));
      },
    });
    const timer = setTimeout(
      () => subscription.close("Relay read timed out"),
      timeout,
    );
  });
}

class WorkspaceSDK extends KanbanSDK {
  constructor(
    private readonly transport: NostrRuntime,
    relays: string[],
    private readonly identity?: KanbanSigner,
  ) {
    super({ runtime: transport, relays, signer: identity });
  }

  override async fetchBoardByCoordinate(coordinate: string, viewKey?: string) {
    const address = /^(30301|32301):([a-f0-9]{64}):(.+)$/s.exec(coordinate);
    if (!address) return null;
    const kind = Number(address[1]);
    if (kind === kinds.privateBoard && !viewKey)
      throw new ViewKeyRequiredError(coordinate);
    const board = await this.readBoard(
      kind,
      address[2],
      address[3],
      coordinate,
      viewKey,
    );
    if (!board || !validBoard(board) || boardCoordinate(board) !== coordinate)
      return null;
    if (
      board.isPrivate &&
      (!this.identity || !inBoard(board, await this.identity.getPublicKey()))
    )
      return null;
    return board;
  }

  private async readBoard(
    kind: number,
    author: string,
    id: string,
    coordinate: string,
    key?: string,
  ) {
    const urls = [...this.relays];
    const [records, tombstones] = await Promise.all([
      this.transport.querySync(urls, {
        kinds: [kind],
        authors: [author],
        "#d": [id],
      }),
      this.transport.querySync(urls, {
        kinds: [kinds.deletion],
        authors: [author],
      }),
    ]);
    const deleted = collectDeleted(tombstones);
    const event = newestByDTag(
      records.filter((row) => !isDeleted(row, deleted, () => coordinate)),
    ).get(id);
    if (!event) return null;
    if (kind === kinds.publicBoard) return parsePublicBoard(event);
    if (!key) return null;
    try {
      const inner: unknown = JSON.parse(
        await decryptWithViewKey(key, event.content),
      );
      const parsed = isTagArray(inner) && parsePrivateBoard(event, inner);
      return parsed ? { ...parsed, viewKey: key } : null;
    } catch {
      return null;
    }
  }

  override async fetchPrivateBoards() {
    const lists = await this.fetchBoardLists();
    const boards = new Map<string, KanbanBoard>();
    for (const list of lists.sort((a, b) => b.createdAt - a.createdAt)) {
      for (const ref of list.boards) {
        if (
          typeof ref.coordinate !== "string" ||
          !ref.coordinate.startsWith("32301:") ||
          typeof ref.viewKey !== "string" ||
          !ref.viewKey ||
          boards.has(ref.coordinate)
        )
          continue;
        const board = await this.fetchBoardByCoordinate(
          ref.coordinate,
          ref.viewKey,
        );
        if (board)
          boards.set(ref.coordinate, {
            ...board,
            relayHint:
              typeof ref.relayHint === "string" ? ref.relayHint : undefined,
          });
      }
    }
    return [...boards.values()];
  }

  private async current(board: KanbanBoard) {
    const current = await this.fetchBoardByCoordinate(
      boardCoordinate(board),
      board.viewKey,
    );
    if (!current || current.eventId !== board.eventId) {
      throw new Error(
        "The board changed or access was revoked. Refresh before saving.",
      );
    }
    return current;
  }

  private contentReader(board: KanbanBoard, prefetchDeletions = false) {
    // Encrypted tags do not pass through NIP-01's normal tag-shape validation.
    // Check their shape before passing them into the SDK's parsers/winner fold.
    // This short-lived SDK shares our pool and never retains the view key.
    const key = board.viewKey;
    const coordinate = boardCoordinate(board);
    const writers = new Set([board.pubkey, ...board.maintainers]);
    // The SDK requests tombstones after fetching cards. Start both reads together.
    const deletions = prefetchDeletions
      ? this.transport.querySync([...this.relays], {
          kinds: [kinds.deletion],
          authors: [...writers],
        })
      : undefined;
    // The SDK can skip this query entirely when a board has no cards.
    void deletions?.catch(() => {});
    const runtime: NostrRuntime = {
      ...this.transport,
      querySync: async (urls, filter, timeout) => {
        if (
          deletions &&
          filter.kinds?.length === 1 &&
          filter.kinds[0] === kinds.deletion
        )
          return deletions;
        const events = await this.transport.querySync(urls, filter, timeout);
        if (!key || !filter["#b"]) return events;
        const commenters = new Set([...writers, ...board.members]);
        const valid: Event[] = [];
        for (const event of events) {
          if (
            !(event.kind === kinds.privateComment ? commenters : writers).has(
              event.pubkey,
            )
          )
            continue;
          try {
            const inner: unknown = JSON.parse(
              await decryptWithViewKey(key, event.content),
            );
            if (
              !isTagArray(inner) ||
              inner.find((row) => row[0] === "a")?.[1] !== coordinate
            )
              continue;
            const id = inner.find((row) => row[0] === "d")?.[1];
            if (id && event.tags.find((row) => row[0] === "d")?.[1] === id)
              valid.push(event);
          } catch {
            /* Malformed ciphertext cannot supersede a valid task. */
          }
        }
        return valid;
      },
    };
    return new KanbanSDK({
      runtime,
      relays: [...this.relays],
      signer: this.identity,
    });
  }

  override async createBoard(draft: BoardDraft) {
    if (!draft.private) return super.createBoard(draft);
    return (await this.createPrivateBoard(draft)).board;
  }

  override async createPrivateBoard(draft: BoardDraft) {
    // Confirm self-encryption works before publishing a board whose key the
    // signer cannot save in the user's encrypted list.
    if (!this.identity) throw new Error("Sign in to create a private board.");
    const self = await this.identity.getPublicKey();
    const challenge = crypto.randomUUID();
    const sealed = await this.identity.nip44Encrypt(self, challenge);
    if ((await this.identity.nip44Decrypt(self, sealed)) !== challenge)
      throw new Error("Private boards require NIP-44.");
    return super.createPrivateBoard(draft);
  }

  override async updateBoard(board: KanbanBoard, changes: Partial<BoardDraft>) {
    return super.updateBoard(await this.current(board), changes);
  }

  override async createCard(
    ...[board, draft]: Parameters<KanbanSDK["createCard"]>
  ) {
    const current = await this.current(board);
    return this.contentReader(current).createCard(current, draft);
  }

  override async updateCard(
    ...[board, card, draft]: Parameters<KanbanSDK["updateCard"]>
  ) {
    if (card.boardCoordinate !== boardCoordinate(board))
      throw new Error("Card belongs to another board.");
    return super.updateCard(await this.current(board), card, draft);
  }

  override async moveCard(
    ...[board, cards, id, status, index]: Parameters<KanbanSDK["moveCard"]>
  ) {
    if (cards.some((card) => card.boardCoordinate !== boardCoordinate(board)))
      throw new Error("Card belongs to another board.");
    return super.moveCard(await this.current(board), cards, id, status, index);
  }

  override async binCard(
    ...[board, card, binned]: Parameters<KanbanSDK["binCard"]>
  ) {
    return super.binCard(await this.current(board), card, binned);
  }

  override async createComment(
    ...[board, id, draft]: Parameters<KanbanSDK["createComment"]>
  ) {
    if (!board.isPrivate)
      throw new Error("The SDK supports comments on private boards.");
    return super.createComment(await this.current(board), id, draft);
  }

  override async invite(
    ...[board, invitees, message]: Parameters<KanbanSDK["invite"]>
  ) {
    return super.invite(await this.current(board), invitees, message);
  }

  override async removeMember(
    ...[board, pubkey]: Parameters<KanbanSDK["removeMember"]>
  ) {
    const current = await this.current(board);
    return this.contentReader(current).removeMember(current, pubkey, {
      rotate: true,
    });
  }

  override async fetchInvitations() {
    return (await super.fetchInvitations()).filter(
      (invitation) =>
        invitation.coordinate.split(":")[1] === invitation.inviterPubkey &&
        validTimestamp(invitation.createdAt) &&
        typeof invitation.message === "string" &&
        typeof invitation.viewKey === "string" &&
        typeof invitation.relayHint === "string",
    );
  }

  override async acceptInvitation(
    invitation: BoardInvitation,
    opts?: { listId?: string },
  ) {
    const board = await this.fetchBoardByCoordinate(
      invitation.coordinate,
      invitation.viewKey,
    );
    if (!board || board.pubkey !== invitation.inviterPubkey)
      throw new Error("The board owner has not granted this invitation.");
    return super.acceptInvitation(invitation, opts);
  }

  override async fetchCards(board: KanbanBoard) {
    return (await this.contentReader(board, true).fetchCards(board)).filter(
      (card) =>
        card.boardCoordinate === boardCoordinate(board) &&
        Number.isFinite(card.rank) &&
        typeof card.title === "string" &&
        typeof card.description === "string" &&
        pubkeyPattern.test(card.authorPubkey) &&
        card.links.every((link) =>
          Object.values(link).every((item) => typeof item === "string"),
        ) &&
        (card.status === undefined || typeof card.status === "string") &&
        [...card.labels, ...card.attachments, ...card.assignees].every(
          (value) => typeof value === "string",
        ),
    );
  }

  override async fetchComments(board: KanbanBoard, cardId?: string) {
    if (!board.isPrivate) return [];
    return (
      await this.contentReader(board).fetchComments(board, cardId)
    ).filter(
      (comment) =>
        comment.boardCoordinate === boardCoordinate(board) &&
        canComment(board, comment.pubkey) &&
        typeof comment.content === "string" &&
        pubkeyPattern.test(comment.authorPubkey) &&
        comment.mentions.every((key) => pubkeyPattern.test(key)),
    );
  }
}

export function createClient(
  relays: string[],
  signer?: KanbanSigner,
  cacheAccount?: string,
) {
  const urls = transportUrls(relays);
  if (!urls.length) throw new Error("Configure at least one WebSocket relay.");
  const pool = new SimplePool({ enableReconnect: false });
  pool.verifyEvent = validEvent;
  const cache = cacheAccount === undefined
    ? undefined
    : openEventCache(cacheAccount, urls);
  const watches = new Set<() => void>();
  let disposed = false;

  async function connection(url: string, timeout?: number) {
    if (disposed) throw new Error("The account session has closed.");
    const relay = await pool.ensureRelay(url, { connectionTimeout: timeout });
    if (disposed) {
      relay.close();
      throw new Error("The account session has closed.");
    }
    return relay;
  }

  async function signAuth(template: EventTemplate): Promise<VerifiedEvent> {
    if (disposed || !signer || template.kind !== 22242)
      throw new Error("Relay authentication is unavailable.");
    const event = await signer.signEvent(template);
    if (!verifyEvent(event) || event.pubkey !== (await signer.getPublicKey()))
      throw new Error("Invalid relay authentication signature.");
    return event;
  }

  async function authenticated<T>(relay: Relay, operation: () => Promise<T>) {
    try {
      return await operation();
    } catch (error) {
      if (
        !signer ||
        !(error instanceof Error) ||
        !error.message.startsWith("auth-required:")
      )
        throw error;
      await relay.auth(signAuth);
      return operation();
    }
  }

  function subscribe(
    targets: string[],
    filters: Filter[],
    options: { onEvent?: (event: Event) => void; onEose?: () => void } = {},
  ) {
    let stopped = false;
    const cleanup: (() => void)[] = [];
    for (const url of transportUrls(targets)) {
      let retry: ReturnType<typeof setTimeout> | undefined;
      let sub: ReturnType<Relay["subscribe"]> | undefined;
      let delay = 1000;
      let authenticating = false;
      const again = () => {
        if (stopped || disposed || retry) return;
        retry = setTimeout(() => {
          retry = undefined;
          void open();
        }, delay);
        delay = Math.min(30000, delay * 2);
      };
      async function open() {
        try {
          const relay = await connection(url, deadline);
          if (stopped || disposed) return;
          sub = relay.subscribe(filters, {
            onevent: options.onEvent,
            oneose: () => {
              if (!stopped) {
                delay = 1000;
                options.onEose?.();
              }
            },
            onclose: (reason) => {
              if (stopped || disposed) return;
              if (
                signer &&
                !authenticating &&
                reason.startsWith("auth-required:")
              ) {
                authenticating = true;
                void relay.auth(signAuth).then(open, again);
              } else {
                authenticating = false;
                again();
              }
            },
          });
        } catch {
          again();
        }
      }
      if (filters.length) void open();
      cleanup.push(() => {
        clearTimeout(retry);
        sub?.close();
      });
    }
    const unsub = () => {
      if (stopped) return;
      stopped = true;
      cleanup.forEach((close) => close());
      watches.delete(unsub);
    };
    watches.add(unsub);
    return { unsub };
  }

  const pendingReads = new Map<string, Promise<Event[]>>();
  function querySync(
    targets: string[],
    filter: Filter,
    timeout = deadline,
  ) {
    const urls = transportUrls(targets);
    const key = JSON.stringify([urls, filter, timeout]);
    const existing = pendingReads.get(key);
    if (existing) return existing;

    const query = new Promise<Event[]>((resolve, reject) => {
      const events = new Map<string, Event>();
      let successful = false;
      const finish = () => {
        if (successful) resolve([...events.values()]);
        else
          reject(
            new Error(
              "No relay completed the request. Check your relay connections and retry.",
            ),
          );
      };
      void Promise.allSettled(
        urls.map(async (url) => {
          const relay = await connection(url, timeout);
          const response = await authenticated(relay, () =>
            readSnapshot(relay, filter, timeout),
          );
          for (const event of response)
            if (matchFilter(filter, event)) events.set(event.id, event);
          successful = true;
        }),
      ).then(finish);
    }).finally(() => pendingReads.delete(key));
    pendingReads.set(key, query);
    return query;
  }

  const runtime: NostrRuntime = {
    querySync,
    async publish(targets, event, timeout = deadline) {
      if (!validEvent(event)) throw new Error("Invalid signed event.");
      try {
        await Promise.any(
          transportUrls(targets).map(async (url) => {
            const relay = await connection(url, timeout);
            relay.publishTimeout = timeout;
            return authenticated(relay, () => relay.publish(event));
          }),
        );
      } catch {
        throw new Error(
          "No relay acknowledged the change. Check your relay connections and retry.",
        );
      }
      // publishEvent queues unacknowledged writes in the package outbox. Our SDK
      // requires a remote OK before dependent writes (including rekeys) proceed.
      if (!disposed && cache) await cache.commit(event);
    },
    subscribe,
  };
  const sdk = new WorkspaceSDK(runtime, urls, signer);
  async function discover(pubkey: string, reader = sdk, includePrivate = true) {
    if (!pubkeyPattern.test(pubkey))
      throw new Error("Invalid account public key.");
    const [owned, sharedCandidates, privateBoards] = await Promise.all([
      reader.fetchBoards({ authors: [pubkey] }),
      reader.fetchBoards({ maintainedBy: pubkey }),
      signer && includePrivate ? reader.fetchPrivateBoards() : Promise.resolve([]),
    ]);
    // Membership changes can stop matching #p, so track the current coordinate.
    const shared = await Promise.all(
      sharedCandidates
        .filter((b) => b.pubkey !== pubkey)
        .map((board) => reader.fetchBoardByCoordinate(boardCoordinate(board))),
    );
    const found = new Map<string, KanbanBoard>();
    for (const board of [...owned, ...shared, ...privateBoards]) {
      if (board && validBoard(board) && inBoard(board, pubkey))
        found.set(boardCoordinate(board), board);
    }
    return [...found.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  const listenRemote: Parameters<typeof relayRead>[0] = (targets, filter, handlers) => {
    let stopped = false;
    const channels = targets.map((url) => {
      let sub: ReturnType<Relay["prepareSubscription"]> | undefined;
      let opening = false;
      let snapshotDeadline: ReturnType<typeof setTimeout> | undefined;
      let retry: ReturnType<typeof setTimeout> | undefined;
      let backoff = 1000;
      function failed() {
        if (stopped || disposed) return;
        handlers.failed(url);
        clearTimeout(retry);
        retry = setTimeout(() => void open(), backoff);
        backoff = Math.min(backoff * 2, 30000);
      }
      async function open(tryAuth = true) {
        if (opening || sub || stopped || disposed) return;
        opening = true;
        handlers.reconnecting(url);
        try {
          const relay = await connection(url, deadline);
          if (stopped || disposed) return;
          // Send REQ directly so nostr-tools does not synthesize EOSE via a timer.
          relay.idleSince = undefined;
          relay.ongoingOperations++;
          const subscription = relay.prepareSubscription([filter], {
            onevent: (event) => {
              if (stopped || sub !== subscription) return;
              if (matchesBoardScope(event, filter)) handlers.event(event);
            },
            oneose: () => {
              if (!stopped && sub === subscription) {
                clearTimeout(snapshotDeadline);
                backoff = 1000;
                handlers.complete(url);
              }
            },
            onclose: (reason) => {
              if (sub !== subscription) return;
              clearTimeout(snapshotDeadline);
              sub = undefined;
              if (stopped || disposed) return;
              if (signer && tryAuth && reason.startsWith("auth-required:")) {
                opening = true;
                void relay.auth(signAuth).then(
                  () => {
                    opening = false;
                    void open(false);
                  },
                  () => {
                    opening = false;
                    failed();
                  },
                );
              } else failed();
            },
          });
          sub = subscription;
          // Keep listening for late EOSE, but expose an incomplete snapshot
          // and keep editing disabled when a connected relay stays silent.
          snapshotDeadline = setTimeout(() => handlers.failed(url), deadline);
          opening = false;
          try {
            await relay.send(JSON.stringify(["REQ", subscription.id, filter]));
          } catch {
            if (sub === subscription) subscription.close();
          }
        } catch {
          opening = false;
          failed();
        }
      }
      void open();
      function close() {
        clearTimeout(snapshotDeadline);
        clearTimeout(retry);
        const previous = sub;
        sub = undefined;
        previous?.close();
      }
      return {
        restart() {
          close();
          void open();
        },
        stop: close,
      };
    });
    return {
      restart: () => channels.forEach((channel) => channel.restart()),
      stop() {
        stopped = true;
        channels.forEach((channel) => channel.stop());
      },
    };
  };

  const listen = sharedReads(listenRemote, cache, (event, filter) =>
    validEvent(event) && matchesBoardScope(event, filter),
  );

  function observe<T>(
    read: (reader: WorkspaceSDK) => Promise<T>,
    onEvent?: (event: Event) => void,
  ): ObserveRelayRead<T> {
    return (update, reportError) => {
      const decryptions = new Map<string, Promise<string>>();
      const readerSigner = signer && {
        getPublicKey: signer.getPublicKey.bind(signer),
        signEvent: signer.signEvent.bind(signer),
        nip44Encrypt: signer.nip44Encrypt.bind(signer),
        nip44Decrypt(pubkey: string, ciphertext: string) {
          const key = JSON.stringify([pubkey, ciphertext]);
          let result = decryptions.get(key);
          if (!result) {
            result = signer.nip44Decrypt(pubkey, ciphertext).catch((error) => {
              decryptions.delete(key);
              throw error;
            });
            decryptions.set(key, result);
          }
          return result;
        },
      };
      const stream = relayRead(
        listen,
        (querySync) =>
          read(new WorkspaceSDK({ ...runtime, querySync }, urls, readerSigner)),
        update,
        reportError,
        onEvent,
      );
      const stop = () => {
        watches.delete(stop);
        stream.stop();
        decryptions.clear();
      };
      watches.add(stop);
      return { ...stream, stop };
    };
  }

  return {
    sdk,
    runtime,
    discover: (pubkey: string) => discover(pubkey),
    observe,
    observeTasks(pubkey: string, boards: () => readonly KanbanBoard[]): ObserveRelayRead<AssignedTask[]> {
      return (update, reportError) => {
        const earliest = new Map<string, number>();
        const rememberDate = (event: Event) => {
          if (event.kind !== kinds.publicCard && event.kind !== kinds.privateCard)
            return;
          const id = event.tags.find(([key]) => key === "d")?.[1];
          if (!id) return;
          const address = `${event.kind}:${event.pubkey}:${id}`;
          earliest.set(
            address,
            Math.min(earliest.get(address) ?? event.created_at, event.created_at),
          );
        };
        return observe(async (reader): Promise<AssignedTask[]> => {
          // These reads use the live event cache, so an unfinished relay does
          // not delay cards from another board.
          const rows = await Promise.all(
            boards().map(async (board) =>
              (await reader.fetchCards(board))
                .filter((card) => !card.binned && card.assignees.includes(pubkey))
                .map((card) => {
                  const kind = card.isPrivate ? kinds.privateCard : kinds.publicCard;
                  const firstKnownAt = earliest.get(`${kind}:${card.pubkey}:${card.id}`);
                  return { board, card: { ...card, firstKnownAt } };
                }),
            ),
          );
          return rows.flat().sort((a, b) => b.card.createdAt - a.card.createdAt);
        }, rememberDate)(update, reportError);
      };
    },
    observeBoards(pubkey: string): ObserveRelayRead<DiscoveredBoard[]> {
      return (update) => {
        const earliest = new Map<string, number>();
        const rememberDate = (event: Event) => {
          if (event.kind !== kinds.publicBoard && event.kind !== kinds.privateBoard)
            return;
          const id = event.tags.find(([key]) => key === "d")?.[1];
          if (!id) return;
          const coordinate = `${event.kind}:${event.pubkey}:${id}`;
          earliest.set(
            coordinate,
            Math.min(earliest.get(coordinate) ?? event.created_at, event.created_at),
          );
        };
        const snapshots = [
          { data: [] as KanbanBoard[], loading: true, error: "" },
          { data: [] as KanbanBoard[], loading: !!signer, error: "" },
        ];
        const reads = [observe((reader) => discover(pubkey, reader, false), rememberDate)];
        if (signer)
          reads.push(
            observe(
              async (reader) =>
                (await reader.fetchPrivateBoards()).filter((board) => inBoard(board, pubkey)),
              rememberDate,
            ),
          );
        const streams = reads.map((read, index) => {
          const receive: Parameters<typeof read>[0] = (snapshot) => {
            snapshots[index] = snapshot;
            update({
              data: snapshots
                .flatMap(({ data }) => data)
                .map((board) => ({
                  ...board,
                  firstKnownAt: earliest.get(boardCoordinate(board)),
                }))
                .sort((a, b) => b.createdAt - a.createdAt),
              loading: snapshots.some(({ loading }) => loading),
              error: snapshots.find(({ error }) => error)?.error ?? "",
            });
          };
          return read(receive, (error) =>
            receive({ ...snapshots[index], loading: false, error }),
          );
        });
        return {
          stop: () => streams.forEach((stream) => stream.stop()),
          refresh: (restart) => streams.forEach((stream) => stream.refresh(restart)),
        };
      };
    },
    watch(filters: Filter[], onChange: () => void) {
      // Refetch authoritative state at EOSE (also on reconnect), then coalesce
      // bursts such as a private rekey. Never insert a socket payload into UI state.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const invalidate = () => {
        if (!timer && !disposed)
          timer = setTimeout(() => {
            timer = undefined;
            if (!disposed) onChange();
          }, 100);
      };
      const options = { onEvent: invalidate, onEose: invalidate };
      const sub = subscribe(urls, filters, options);
      const inboxFilters = filters.filter((filter) =>
        filter.kinds?.some(
          (kind) =>
            kind === kinds.inviteGiftWrap || kind === kinds.inviteWrapType,
        ),
      );
      const recipient = inboxFilters[0]?.["#p"]?.[0];
      let stopped = false;
      let inbox: ReturnType<typeof subscribe> | undefined;
      if (signer && recipient) {
        void getInvitationInboxRelays(runtime, urls, recipient).then((all) => {
          const extra = transportUrls(all).filter((url) => !urls.includes(url));
          if (!stopped && !disposed && extra.length)
            inbox = subscribe(extra, inboxFilters, options);
        });
      }
      return () => {
        stopped = true;
        clearTimeout(timer);
        sub.unsub();
        inbox?.unsub();
      };
    },
    status(): ReadonlyMap<string, boolean> {
      return pool.listConnectionStatus();
    },
    dispose() {
      disposed = true;
      for (const stop of watches) stop();
      cache?.close();
      pool.destroy();
    },
  };
}
