import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CheckSquare, ChevronRight, RefreshCw, Search } from "lucide-react";
import type { KanbanBoard } from "@formstr/kanban-sdk";
import { useRelayRead } from "../../app/useRelayRead";
import type { Client } from "../../app/types";
import { boardPath, coordinate } from "../../utils/addresses";
import { columnForCard } from "../boards/columns";
import { BoardSortMenu } from "./BoardSortMenu";
import { compareWorkspaceItems, type WorkspaceSort } from "./workspaceSort";

export function Tasks({
  boards,
  boardsLoading,
  refreshBoards,
  client,
  pubkey,
}: {
  boards: KanbanBoard[];
  boardsLoading: boolean;
  refreshBoards(): Promise<void>;
  client: Client;
  pubkey: string | null;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<WorkspaceSort>("edited");
  const currentBoards = useRef(boards);
  const observe = useMemo(
    () =>
      pubkey ? client.observeTasks(pubkey, () => currentBoards.current) : null,
    [client, pubkey],
  );
  const result = useRelayRead(observe, []);
  const { refresh, recompute } = result;
  useEffect(() => {
    if (boards === currentBoards.current) return;
    currentBoards.current = boards;
    recompute();
  }, [boards, recompute]);

  const byCoordinate = new Map(
    boards.map((board) => [coordinate(board), board]),
  );
  const keyword = query.trim().toLowerCase();
  const rows = result.data
    .filter(({ board, card }) => {
      const current = byCoordinate.get(coordinate(board));
      return (
        current &&
        current.eventId === board.eventId &&
        current.viewKey === board.viewKey &&
        (card.title + " " + board.title).toLowerCase().includes(keyword)
      );
    })
    .sort(({ card: a }, { card: b }) => compareWorkspaceItems(sort, a, b));
  const loading = boardsLoading || result.loading;

  return (
    <div className="page my-tasks">
      <div className="page-heading">
        <div>
          <h1 className="workspace-title">My tasks</h1>
          <p className="workspace-description">Cards assigned to you across your boards.</p>
        </div>
      </div>
      <div className="dashboard-controls">
        <label className="search-field workspace-control workspace-search-field">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search tasks"
            placeholder="Search tasks…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <BoardSortMenu value={sort} onChange={setSort} items="tasks" />
        {pubkey && (
          <button
            type="button"
            className="workspace-control workspace-refresh"
            onClick={() => void Promise.all([refreshBoards(), refresh()])}
          >
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </button>
        )}
      </div>
      {result.error && (
        <p className="error" role="alert">
          {result.error}
        </p>
      )}
      {rows.length > 0 ? (
        <ul className="task-list">
          {rows.map(({ board, card }) => {
            const path = boardPath(board) + "/cards/" + encodeURIComponent(card.id);
            return (
              <li key={path}>
                <Link className="task-row" to={path}>
                  <span className="task-row-icon">
                    <CheckSquare size={19} aria-hidden="true" />
                  </span>
                  <span className="task-row-title">
                    <strong>{card.title || "Untitled card"}</strong>
                    <span>{board.title || "Untitled board"}</span>
                  </span>
                  <span className="task-row-column">
                    {columnForCard(board, card)?.name ?? "Unplaced"}
                  </span>
                  <ChevronRight
                    className="task-row-arrow"
                    size={16}
                    aria-hidden="true"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="empty">
          <h3>
            {loading
              ? "Finding assignments…"
              : keyword
                ? "No matching tasks"
                : "No assigned cards"}
          </h3>
          {!pubkey && (
            <Link to="/login" className="button">
              Connect identity
            </Link>
          )}
        </div>
      )}
      {loading && rows.length > 0 && (
        <p className="task-stream-status" role="status">
          Finding more assignments…
        </p>
      )}
    </div>
  );
}
