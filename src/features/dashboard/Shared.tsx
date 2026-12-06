import { useCallback, useEffect, useState } from "react";
import { Inbox, RefreshCw, Search } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import type { BoardInvitation } from "@formstr/kanban-sdk";
import { accountFilters, type DiscoveredBoard } from "../../services/kanban";
import { useResource } from "../../app/useResource";
import type { Client } from "../../app/types";
import { PersonAvatar, PersonName } from "../../components/NostrProfile";
import { BoardTile } from "./BoardTile";
import { BoardSortMenu } from "./BoardSortMenu";
import { compareWorkspaceItems, type WorkspaceSort } from "./workspaceSort";

export function Shared({
  pubkey,
  client,
  boards,
  boardsLoading,
  refresh,
}: {
  pubkey: string | null;
  client: Client;
  boards: DiscoveredBoard[];
  boardsLoading: boolean;
  refresh(): Promise<void>;
}) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState("");
  const [fault, setFault] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<WorkspaceSort>("edited");
  const load = useCallback(async () => {
    if (!pubkey) return { invites: [], notices: [] };
    const [invites, notices] = await Promise.all([
      client.sdk.fetchInvitations(),
      client.sdk.fetchRemovalNotices(),
    ]);
    return { invites, notices };
  }, [pubkey, client]);
  const inbox = useResource(load, { invites: [], notices: [] });
  useEffect(
    () =>
      pubkey ? client.watch(accountFilters(pubkey), inbox.refresh) : undefined,
    [client, pubkey, inbox.refresh],
  );
  async function handle(invite: BoardInvitation, accept: boolean) {
    setBusy(invite.wrapId);
    setFault("");
    try {
      if (accept) await client.sdk.acceptInvitation(invite);
      else await client.sdk.dismissInvitation(invite);
      await Promise.all([refresh(), inbox.refresh()]);
      if (accept) navigate("/boards/" + encodeURIComponent(invite.coordinate));
    } catch (err) {
      setFault(
        err instanceof Error ? err.message : "Could not update invitation.",
      );
    } finally {
      setBusy("");
    }
  }
  const shared = boards.filter((b) => b.pubkey !== pubkey);
  const term = query.trim().toLowerCase();
  const visible = shared
    .filter((board) =>
      [board.title, board.description].some((value) =>
        value.toLowerCase().includes(term),
      ),
    )
    .sort((a, b) => compareWorkspaceItems(sort, a, b));
  return (
    <div className="page shared-page">
      <div className="page-heading">
        <div>
          <h1 className="workspace-title">Shared boards</h1>
          <p className="workspace-description">Projects you collaborate on and invitations from board owners.</p>
        </div>
      </div>
      <div className="dashboard-controls">
        <label className="search-field workspace-control workspace-search-field">
          <Search size={19} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search shared boards"
            placeholder="Search shared boards..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <BoardSortMenu value={sort} onChange={setSort} />
        {pubkey && (
          <button
            type="button"
            className="workspace-control workspace-refresh"
            onClick={() => void Promise.all([refresh(), inbox.refresh()])}
          >
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </button>
        )}
      </div>
      <div className="section-heading">
        <h2>Shared with me</h2>
      </div>
      {visible.length > 0 && (
        <div className="board-grid">
          {visible.map((board) => (
            <BoardTile key={board.pubkey + board.id + board.isPrivate} board={board} />
          ))}
        </div>
      )}
      {pubkey && boardsLoading ? (
        <p className="shared-status muted" role="status">Loading shared boards…</p>
      ) : visible.length === 0 && (
        <p className="muted">
          {term ? "No shared boards match your search." : "Boards shared with you will appear here."}
        </p>
      )}
      <div className="section-heading">
        <h2>Invitations</h2>
      </div>
      {inbox.error || fault ? (
        <p role="alert" className="error">
          {fault || inbox.error}
        </p>
      ) : null}
      {inbox.data.invites.map((invite) => (
        <article key={invite.wrapId} className="list-row shared-invite">
          <PersonAvatar pubkey={invite.inviterPubkey} />
          <div className="shared-invite-copy">
            <strong>
              Board {invite.coordinate.split(":").slice(2).join(":")}
            </strong>
            {invite.message && <p>{invite.message}</p>}
            <p>
              From <PersonName pubkey={invite.inviterPubkey} /> ·{" "}
              {invite.role === "maintainer" ? "Editor" : "Viewer"}
            </p>
          </div>
          <div className="row">
            <button
              className="button"
              disabled={!!busy}
              onClick={() => void handle(invite, false)}
            >
              Dismiss
            </button>
            <button
              className="button primary"
              disabled={!!busy}
              onClick={() => void handle(invite, true)}
            >
              Accept
            </button>
          </div>
        </article>
      ))}
      {(inbox.loading || !inbox.data.invites.length) && (
        <div className="info-row shared-inbox-state" role="status">
          <Inbox size={18} aria-hidden="true" />
          {inbox.loading ? (
            "Checking invitations…"
          ) : pubkey ? (
            "No pending invitations"
          ) : (
            <Link to="/login">Connect your identity to view invitations</Link>
          )}
        </div>
      )}
      {inbox.data.notices.length > 0 && (
        <p className="info-row">
          Board owners have removed you from shared boards.
        </p>
      )}
    </div>
  );
}
