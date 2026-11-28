import { useCallback, useEffect, useState } from "react";
import { Inbox, RefreshCw } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import type { BoardInvitation, KanbanBoard } from "@formstr/kanban-sdk";
import { accountFilters } from "../../services/kanban";
import { useResource } from "../../app/useResource";
import type { Client } from "../../app/types";
import { shortKey } from "../../utils/addresses";
import { BoardTile } from "./BoardTile";

export function Shared({
  pubkey,
  client,
  boards,
  refresh,
}: {
  pubkey: string | null;
  client: Client;
  boards: KanbanBoard[];
  refresh(): Promise<void>;
}) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState("");
  const [fault, setFault] = useState("");
  const load = useCallback(
    async () =>
      pubkey
        ? {
            invites: await client.sdk.fetchInvitations(),
            notices: await client.sdk.fetchRemovalNotices(),
          }
        : { invites: [], notices: [] },
    [pubkey, client],
  );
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
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <i /> WORKSPACE
          </div>
          <h1>Shared boards</h1>
          <p>Projects you collaborate on and invitations from board owners.</p>
        </div>
      </div>
      <div className="section-heading">
        <h2>Invitations</h2>
        {pubkey && (
          <button
            className="icon"
            aria-label="Refresh invitations"
            onClick={inbox.refresh}
          >
            <RefreshCw size={17} />
          </button>
        )}
      </div>
      {inbox.error || fault ? (
        <p role="alert" className="error">
          {fault || inbox.error}
        </p>
      ) : null}
      {inbox.data.invites.map((invite) => (
        <article key={invite.wrapId} className="list-row">
          <Inbox />
          <div>
            <strong>
              Board {invite.coordinate.split(":").slice(2).join(":")}
            </strong>
            {invite.message && <p>{invite.message}</p>}
            <p>
              From {shortKey(invite.inviterPubkey)} ·{" "}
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
      {!inbox.data.invites.length && (
        <div className="info-row">
          <Inbox size={18} />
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
          Owners have issued {inbox.data.notices.length} membership removal
          notice(s) for your account.
        </p>
      )}
      <div className="section-heading">
        <h2>
          Shared with me <span className="count">{shared.length}</span>
        </h2>
      </div>
      {shared.length ? (
        <div className="board-grid">
          {shared.map((b, i) => (
            <BoardTile
              key={b.pubkey + b.id + b.isPrivate}
              board={b}
              index={i}
            />
          ))}
        </div>
      ) : (
        <p className="muted">
          Shared boards appear here when a board owner adds you.
        </p>
      )}
    </div>
  );
}
