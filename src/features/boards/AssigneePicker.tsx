import { useState, type FormEvent } from "react";
import type { KanbanBoard } from "@formstr/kanban-sdk";
import { PersonAvatar, PersonName } from "../../components/NostrProfile";
import { BoardDialog, Fault, publicKey, roster } from "./shared";

export function AssigneePicker({
  board,
  pubkey,
  assignees,
  onApply,
  onClose,
}: {
  board: KanbanBoard;
  pubkey: string | null;
  assignees: string[];
  onApply(keys: string[]): void;
  onClose(): void;
}) {
  const [selected, setSelected] = useState(() => new Set(assignees));
  const [keyInput, setKeyInput] = useState("");
  const [error, setError] = useState("");
  const members = roster(board);
  const others = [...new Set([...assignees, ...selected])].filter(
    (key) => !members.includes(key),
  );

  function toggle(key: string, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  function addByKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const keys = keyInput.trim().split(/[\s,]+/).map(publicKey);
      setSelected((current) => new Set([...current, ...keys]));
      setKeyInput("");
      setError("");
    } catch {
      setError("Enter an npub or a 64-character hexadecimal public key.");
    }
  }

  function people(keys: string[]) {
    return (
      <ul className="kb-assignee-options">
        {keys.map((key) => (
          <li key={key}>
            <label>
              <PersonAvatar pubkey={key} />
              <span className="kb-assignee-option-name">
                <PersonName pubkey={key} you={key === pubkey} />
              </span>
              <input
                type="checkbox"
                checked={selected.has(key)}
                onChange={(event) => toggle(key, event.currentTarget.checked)}
              />
            </label>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <BoardDialog drawer title="Select assignees" onClose={onClose}>
      <div className="kb-drawer-content">
        <h3>Board members</h3>
        {people(members)}
        {others.length > 0 && (
          <>
            <h3>Other assignees</h3>
            {people(others)}
          </>
        )}
        <details className="kb-assignee-manual">
          <summary>Add by public key</summary>
          <form className="kb-form" onSubmit={addByKey}>
            <label>
              Public keys
              <textarea
                rows={2}
                value={keyInput}
                placeholder="One npub or hex public key per line"
                required
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setKeyInput(event.target.value)}
              />
            </label>
            <Fault>{error}</Fault>
            <button type="submit" className="kb-btn" disabled={!keyInput.trim()}>
              Add
            </button>
          </form>
        </details>
        <div className="kb-dialog-foot kb-assignee-picker-foot">
          <button type="button" className="kb-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="kb-btn kb-primary"
            onClick={() => onApply([...selected])}
          >
            Done
          </button>
        </div>
      </div>
    </BoardDialog>
  );
}
