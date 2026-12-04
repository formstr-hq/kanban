import {
  PersonAvatar,
  PersonName,
  PersonProfile,
} from "../../components/NostrProfile";
import { useState } from "react";
import { UserPlus, UserRoundMinus } from "lucide-react";
import {
  BoardDialog,
  Fault,
  publicKey,
  roster,
  shortKey,
  useAction,
  type BoardViewProps,
} from "./shared";

export function Members({
  board,
  pubkey,
  sdk,
  onRefresh,
  onClose,
}: BoardViewProps & { onClose: () => void }) {
  const [person, setPerson] = useState("");
  const [role, setRole] = useState<"maintainer" | "member">("maintainer");
  const [note, setNote] = useState("");
  const [removeKey, setRemoveKey] = useState("");
  const { busy, error, run } = useAction();
  const owner = pubkey === board.pubkey;
  const people = roster(board);
  const [selected, setSelected] = useState("");
  async function invite(key: string, newRole: typeof role, message?: string) {
    if (!owner) return;
    try {
      const updated = board.isPrivate
        ? await sdk.invite(board, [{ pubkey: key, role: newRole }], message)
        : await sdk.updateBoard(board, {
            maintainers: [...new Set([...board.maintainers, key])],
          });
      await onRefresh(updated);
    } catch {
      await onRefresh();
      throw new Error(
        "Could not finish the membership update. Check the refreshed roster and relay connections before retrying.",
      );
    }
  }
  async function add() {
    const key = publicKey(person);
    if (people.includes(key))
      throw new Error("This person already belongs to the board.");
    await invite(key, role, note.trim());
    setPerson("");
    setNote("");
  }
  async function remove() {
    if (!owner || !removeKey || removeKey === board.pubkey) return;
    try {
      const updated = board.isPrivate
        ? await sdk.removeMember(board, removeKey, { rotate: true })
        : await sdk.updateBoard(board, {
            maintainers: board.maintainers.filter((key) => key !== removeKey),
          });
      await onRefresh(updated);
      setRemoveKey("");
    } catch {
      await onRefresh();
      throw new Error(
        "Removal could not finish. Check the refreshed roster. A partial key rotation may require the owner to recover access.",
      );
    }
  }
  return (
    <BoardDialog title="Board members" busy={busy} onClose={onClose}>
      <div className="kb-dialog-body">
        <ul className="kb-roster">
          {people.map((key) => {
            const isOwner = key === board.pubkey;
            const editor = board.maintainers.includes(key);
            return (
              <li key={key}>
                <PersonAvatar pubkey={key} />
                <button
                  type="button"
                  className="kb-roster-name"
                  title={key}
                  aria-expanded={selected === key}
                  onClick={() =>
                    setSelected((current) => (current === key ? "" : key))
                  }
                >
                  <PersonName pubkey={key} />
                  {key === pubkey && <small>You</small>}
                </button>
                {owner && board.isPrivate && !isOwner ? (
                  <select
                    aria-label={"Role for " + shortKey(key)}
                    disabled={busy}
                    value={editor ? "maintainer" : "member"}
                    onChange={(e) =>
                      void run(() => invite(key, e.target.value as typeof role))
                    }
                  >
                    <option value="maintainer">Editor</option>
                    <option value="member">Viewer</option>
                  </select>
                ) : (
                  <span className="kb-muted">
                    {isOwner ? "Owner" : editor ? "Editor" : "Viewer"}
                  </span>
                )}
                {owner && !isOwner && (
                  <button
                    className="kb-icon"
                    aria-label={"Remove " + shortKey(key)}
                    onClick={() => setRemoveKey(key)}
                    disabled={busy}
                  >
                    <UserRoundMinus size={16} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {selected && people.includes(selected) && (
          <PersonProfile pubkey={selected} />
        )}
        {owner && !removeKey && (
          <form
            className="kb-form kb-invite"
            onSubmit={(e) => {
              e.preventDefault();
              void run(add);
            }}
          >
            <h3>{board.isPrivate ? "Invite a member" : "Add an editor"}</h3>
            <fieldset disabled={busy}>
              <label>
                Public key
                <input
                  required
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="npub or hex public key"
                  value={person}
                  onChange={(e) => setPerson(e.target.value)}
                />
              </label>
              {board.isPrivate && (
                <>
                  <label>
                    Role
                    <select
                      value={role}
                      onChange={(e) => setRole(e.target.value as typeof role)}
                    >
                      <option value="maintainer">Editor</option>
                      <option value="member">Viewer</option>
                    </select>
                  </label>
                  <label>
                    Invitation message <small>(optional)</small>
                    <input
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </label>
                </>
              )}
            </fieldset>
            <button
              className="kb-btn kb-primary"
              disabled={busy || !person.trim()}
            >
              <UserPlus size={16} />
              {busy
                ? "Updating…"
                : board.isPrivate
                  ? "Send invitation"
                  : "Add editor"}
            </button>
          </form>
        )}
        {removeKey && (
          <div className="kb-confirm">
            <p>
              Remove <PersonName pubkey={removeKey} /> from the board?
            </p>
            {board.isPrivate && (
              <p>
                Revocation rotates the key and republishes cards and comments.
                Previous copies remain readable with the old key. Relay failures
                can interrupt rotation.
              </p>
            )}
            <div className="kb-actions">
              <button
                className="kb-btn"
                onClick={() => setRemoveKey("")}
                disabled={busy}
              >
                Cancel
              </button>
              <button
                className="kb-btn kb-danger"
                onClick={() => void run(remove)}
                disabled={busy}
              >
                {busy
                  ? "Removing…"
                  : board.isPrivate
                    ? "Revoke and rotate key"
                    : "Remove editor"}
              </button>
            </div>
          </div>
        )}
        <Fault>{error}</Fault>
      </div>
    </BoardDialog>
  );
}
