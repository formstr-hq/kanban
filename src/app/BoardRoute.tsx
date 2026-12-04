import { useEffect, useMemo, useRef } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import type { KanbanBoard, KanbanCard } from "@formstr/kanban-sdk";
import { ProfileContext } from "../features/auth/useProfile";
import { BoardView } from "../features/boards/BoardView";
import { samples } from "../features/dashboard/examples";
import { addressHints, coordinate, readAddress } from "../utils/addresses";
import { useRelayRead } from "./useRelayRead";
import type { Client } from "./types";

type Props = {
  client: Client;
  pubkey: string | null;
  remember(board: KanbanBoard): void;
  refreshList(): Promise<void>;
  boards: KanbanBoard[];
};
export function BoardRoute(props: Props) {
  const { boardId = "" } = useParams();
  const sample = samples.find((s) => "sample-" + s.board.id === boardId);
  if (sample)
    return (
      <ProfileContext.Provider value={null}>
        <BoardView
          board={sample.board}
          cards={sample.cards}
          pubkey={null}
          sdk={props.client.sdk}
          onRefresh={async () => {}}
          revision={0}
        />
      </ProfileContext.Provider>
    );
  return <RelayBoard key={boardId} {...props} address={readAddress(boardId)} />;
}

function RelayBoard({
  client,
  pubkey,
  address,
  boards,
  remember,
  refreshList,
}: Props & { address: string | null }) {
  const { pathname } = useLocation();
  const { boardId = "" } = useParams();
  const hints = addressHints(boardId).filter(
    (hint) =>
      !client.sdk.relays.some(
        (url) => new URL(url).href === new URL(hint).href,
      ),
  );
  const listedBoard = boards.find((board) => coordinate(board) === address);
  const suppliedKey = listedBoard?.viewKey;
  const latestKey = useRef(suppliedKey);
  const revision = useRef(0);
  const seenBoard = useRef(false);
  type BoardData = {
    board: KanbanBoard;
    cards: KanbanCard[];
    revision: number;
  };
  // Show cached columns while the route starts. Editing waits for relay coverage.
  const observe = useMemo(() => {
    let previousBoard: KanbanBoard | null = null;
    return client.observe(async (reader): Promise<BoardData | null> => {
      if (!address) return null;
      const privateMode = address.startsWith("32301:");
      if (privateMode && !pubkey) return null;
      const key = privateMode
        ? latestKey.current || (await reader.lookupBoardViewKey(address))
        : undefined;
      if (privateMode && !key) return null;
      let board = await reader.fetchBoardByCoordinate(address, key);
      if (privateMode && !board) {
        const updatedKey = await reader.lookupBoardViewKey(address);
        if (updatedKey && updatedKey !== key)
          board = await reader.fetchBoardByCoordinate(address, updatedKey);
      }
      if (!board) return null;
      if (
        previousBoard?.eventId === board.eventId &&
        previousBoard.viewKey === board.viewKey
      )
        board = previousBoard;
      previousBoard = board;
      latestKey.current = board.viewKey;
      seenBoard.current = true;
      const cards = await reader.fetchCards(board);
      return { board, cards, revision: ++revision.current };
    });
  }, [address, pubkey, client]);
  const result = useRelayRead(observe, null);
  useEffect(() => {
    if (suppliedKey && !latestKey.current) {
      latestKey.current = suppliedKey;
      result.recompute();
    }
  }, [suppliedKey, result.recompute]);
  const data = result.data ?? (
    listedBoard && !seenBoard.current && result.loading
      ? { board: listedBoard, cards: [], revision: 0 }
      : null
  );
  const board = data?.board;
  useEffect(() => board && remember(board), [board, remember]);
  const refresh = async (nextBoard?: KanbanBoard, refreshLibrary = true) => {
    if (nextBoard) latestKey.current = nextBoard.viewKey;
    await result.refresh();
    if (refreshLibrary) void refreshList();
  };
  if (!data)
    return (
      <div className="page">
        <div className="empty">
          <h2>
            {result.error
              ? "Board could not be loaded"
              : result.loading
                ? "Opening board…"
                : "Board unavailable"}
          </h2>
          <p>
            {result.error ||
              (result.loading
                ? "Reading from your configured relays."
                : "Check the board address, relay settings, and any pending private invitation.")}
          </p>
          {!result.loading && (
            <div className="row">
              <button className="button" onClick={result.refresh}>
                Retry
              </button>
              <Link
                className="button"
                state={{ back: pathname }}
                to={pubkey ? "/shared" : "/login"}
              >
                {pubkey ? "Shared boards" : "Connect identity"}
              </Link>
              <Link
                state={{ hint: hints[0] }}
                className="button"
                to="/settings/relays"
              >
                {hints.length ? "Configure suggested relay" : "Relay settings"}
              </Link>
            </div>
          )}
        </div>
      </div>
    );
  return (
    <BoardView
      {...data}
      pubkey={pubkey}
      sdk={client.sdk}
      observe={client.observe}
      loadingCards={result.loading || !!result.error}
      refreshError={result.error}
      onRefresh={refresh}
    />
  );
}
