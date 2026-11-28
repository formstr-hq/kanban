import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Aperture,
  CircleCheck,
  Columns3,
  Fingerprint,
  FolderKanban,
  Globe,
  Layers,
  ListFilter,
  Plus,
  Search,
} from "lucide-react";
import type { KanbanBoard } from "@formstr/kanban-sdk";
import { BoardTile } from "./BoardTile";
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
  boards: KanbanBoard[];
  recent: KanbanBoard[];
  pubkey?: string;
  loading: boolean;
  view: "overview" | "owned" | "recent";
  create(): void;
  connect(): void;
};
export function Dashboard({
  boards,
  recent,
  pubkey,
  loading,
  view,
  create,
  connect,
}: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const visible = (
    view === "recent"
      ? recent
      : view === "owned"
        ? boards.filter((b) => b.pubkey === pubkey)
        : boards
  ).filter(
    (b) =>
      (b.title + " " + b.description)
        .toLowerCase()
        .includes(query.toLowerCase()) &&
      (filter === "all" || b.isPrivate === (filter === "private")),
  );
  const overview = view === "overview";
  const displaySamples = !pubkey && overview;
  return (
    <div className="page dashboard">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <i /> WORKSPACE
          </div>
          <h1>
            {overview
              ? "Workspace overview"
              : view === "recent"
                ? "Recently opened"
                : "My boards"}
          </h1>
          <p>
            {overview
              ? "Your projects, boards, and tasks in one place."
              : view === "recent"
                ? "Boards you’ve visited in this workspace."
                : "Boards created with your Nostr identity."}
          </p>
        </div>
        <button className="button primary" onClick={create}>
          <Plus size={17} />
          Create board
        </button>
      </div>
      {displaySamples && (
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
      {overview && pubkey && (
        <div className="stat-grid">
          {[
            {
              title: "My boards",
              value: boards.filter((b) => b.pubkey === pubkey).length,
              to: "/boards",
              Icon: FolderKanban,
            },
            {
              title: "Shared boards",
              value: boards.filter((b) => b.pubkey !== pubkey).length,
              to: "/shared",
              Icon: Layers,
            },
            {
              title: "Recently opened",
              value: recent.length,
              to: "/recent",
              Icon: Aperture,
            },
          ].map(({ title, value, to, Icon }) => (
            <Link key={to} to={to}>
              <Icon />
              <b>{value}</b>
              <span>{title}</span>
            </Link>
          ))}
        </div>
      )}
      {displaySamples ? (
        <section>
          <div className="section-heading">
            <div>
              <h2>Explore sample boards</h2>
              <p>Open a read-only board to see how a project fits together.</p>
            </div>
          </div>
          <div className="board-grid">
            {samples.map((s) => (
              <BoardTile
                key={s.board.id}
                board={s.board}
                sample={s.index}
                index={s.index}
              />
            ))}
          </div>
        </section>
      ) : (
        <section>
          <div className="section-heading">
            <h2>
              {overview ? "All boards" : "Boards"}{" "}
              <span className="count">{visible.length}</span>
            </h2>
            <div className="toolbar">
              <label className="search-field">
                <Search size={16} />
                <input
                  aria-label="Search boards"
                  placeholder="Find a board…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <label className="filter">
                <ListFilter size={16} />
                <select
                  aria-label="Board visibility"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="all">All visibility</option>
                  <option value="public">Public</option>
                  <option value="private">Private</option>
                </select>
              </label>
            </div>
          </div>
          {visible.length ? (
            <div className="board-grid">
              {visible.map((board, index) => (
                <BoardTile
                  key={board.pubkey + board.id + board.isPrivate}
                  board={board}
                  index={index}
                />
              ))}
            </div>
          ) : (
            <div className="empty">
              <FolderKanban />
              <h3>
                {loading
                  ? "Checking relays…"
                  : query
                    ? "No matching boards"
                    : pubkey
                      ? view === "recent"
                        ? "No recently opened boards"
                        : "No boards to show"
                      : "Sign in to see your boards"}
              </h3>
              {!loading && !query && (
                <button className="button" onClick={pubkey ? create : connect}>
                  {pubkey ? <Plus /> : <Globe />}
                  {pubkey ? "Create board" : "Connect identity"}
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
