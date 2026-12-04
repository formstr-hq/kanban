import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowUpRight,
  CircleCheck,
  Columns3,
  Fingerprint,
  FolderKanban,
  Globe,
  Plus,
  Search,
} from "lucide-react";
import type { KanbanBoard } from "@formstr/kanban-sdk";
import type { DiscoveredBoard } from "../../services/kanban";
import { searchBoardPath } from "../../utils/addresses";
import { BoardDeleteDialog } from "../boards/BoardDeletionPrompt";
import { BoardTile } from "./BoardTile";
import { BoardSortMenu } from "./BoardSortMenu";
import { compareWorkspaceItems, type WorkspaceSort } from "./workspaceSort";
import { samples } from "./examples";

function BoardIllustration() {
  return (
    <div aria-hidden="true" className="hero-art">
      <div className="orbit o1" />
      <div className="orbit o2" />
      <div className="art-window">
        <div className="art-title">
          <Columns3 size={14} /> <b>Launch board</b>
          <i />
          <i />
          <i />
        </div>
        <div className="art-lanes">
          {["Backlog", "In progress", "Done"].map((col, i) => (
            <div key={col}>
              <strong>
                <em />
                {col}
              </strong>
              <div className="art-task">
                <small />
                {["Define scope", "Build prototype", "Team kickoff"][i]}
                <b />
              </div>
              {i < 2 && (
                <div className="art-task lines">
                  <small />
                  <b />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="art-sticker">
        <CircleCheck size={15} /> Task complete
      </div>
    </div>
  );
}

type Props = {
  boards: DiscoveredBoard[];
  recent: KanbanBoard[];
  pubkey?: string;
  loading: boolean;
  view: "overview" | "owned" | "recent";
  create(): void;
  connect(): void;
  deleteBoard(board: KanbanBoard): Promise<void>;
};
export function Dashboard({
  boards,
  recent,
  pubkey,
  loading,
  view,
  create,
  connect,
  deleteBoard,
}: Props) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<WorkspaceSort>("edited");
  const [deleting, setDeleting] = useState<KanbanBoard | null>(null);
  const navigate = useNavigate();
  const overview = view === "overview";
  const displaySamples = !pubkey && overview;
  const keyword = query.trim().toLowerCase();
  const address = searchBoardPath(query);
  const listed: DiscoveredBoard[] = view === "recent"
    ? recent
    : view === "owned"
      ? boards.filter((board) => board.pubkey === pubkey)
      : boards;
  const source: { board: DiscoveredBoard; index?: number }[] = displaySamples
    ? samples
    : listed.map((board) => ({ board, index: undefined }));
  const visible = source
    .filter(({ board }) =>
      (board.title + " " + board.description).toLowerCase().includes(keyword),
    )
    .sort(({ board: a }, { board: b }) => compareWorkspaceItems(sort, a, b));
  return (
    <div className={"page dashboard" + (overview ? " dashboard-overview" : "")}>
      <div className="page-heading">
        <div>
          <h1 className="workspace-title">
            {overview
              ? "Workspace overview"
              : view === "recent"
                ? "Recently opened"
                : "My boards"}
          </h1>
          <p className="workspace-description">
            {overview
              ? "Your projects, boards, and tasks in one place."
              : view === "recent"
                ? "Boards you’ve visited in this workspace."
                : "Boards created with your Nostr identity."}
          </p>
        </div>
      </div>
      <div className="dashboard-controls">
        <form
          className="dashboard-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            if (address) navigate(address);
          }}
        >
          <div className="search-field workspace-control workspace-search-field">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search boards"
              placeholder="Search boards…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </form>
        <BoardSortMenu value={sort} onChange={setSort} />
        {address && (
          <Link className="dashboard-search-address" to={address}>
            Open board address <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        )}
      </div>
      {displaySamples && !keyword && (
        <section className="hero">
          <div className="hero-copy">
            <div className="hero-kicker">
              <span className="pulse-ring" /> Nostr workspace
            </div>
            <h2>
              Bring your boards
              <br />
              together.
            </h2>
            <p>
              Connect your Nostr identity to open existing boards and
              collaborate with your team.
            </p>
            <button className="button hero-button" onClick={connect}>
              <Fingerprint size={17} />
              Connect identity
            </button>
          </div>
          <BoardIllustration />
        </section>
      )}
      <section className="dashboard-boards">
        <div className="section-heading">
          <div>
            <h2>
              {displaySamples
                ? "Explore sample boards"
                : overview
                  ? "All boards"
                  : "Boards"}
            </h2>
            {displaySamples && !keyword && (
              <p>Open a read-only board to see how a project fits together.</p>
            )}
          </div>
        </div>
        {visible.length ? (
          <div className="board-grid">
            {visible.map(({ board, index }) => (
              <BoardTile
                key={board.pubkey + board.id + board.isPrivate}
                board={board}
                sample={index}
                onDelete={
                  index === undefined && pubkey === board.pubkey
                    ? () => setDeleting(board)
                    : undefined
                }
              />
            ))}
          </div>
        ) : !address && (
          <div className="empty">
            <FolderKanban />
            <h3>
              {loading && !displaySamples
                ? "Checking relays…"
                : keyword
                  ? displaySamples
                    ? "No matching sample boards"
                    : "No matching boards"
                  : pubkey
                    ? view === "recent"
                      ? "No recently opened boards"
                      : "No boards to show"
                    : "Sign in to see your boards"}
            </h3>
            {!loading && !keyword && !pubkey && !displaySamples && (
              <button className="button" onClick={connect}>
                <Globe />
                Connect identity
              </button>
            )}
          </div>
        )}
      </section>
      {deleting && (
        <BoardDeleteDialog
          title={deleting.title || "Untitled board"}
          onDelete={() => deleteBoard(deleting)}
          onClose={() => setDeleting(null)}
        />
      )}
      <button
        className="button primary create-board-fab"
        type="button"
        aria-label="Create board"
        title="Create board"
        onClick={create}
      >
        <Plus size={24} aria-hidden="true" />
      </button>
    </div>
  );
}
