import { useRef, useState, type FormEvent } from "react";
import { Check, Pencil, RefreshCw, Trash2, X } from "lucide-react";
import { defaultRelays, normalizeRelay } from "../../utils/preferences";

type TestStatus = "Checking…" | "Read succeeded" | "Read failed";

export function RelaySettings({
  relays,
  hint,
  connections,
  testRelay,
  onSave,
}: {
  relays: string[];
  hint: string;
  connections: ReadonlyMap<string, boolean>;
  testRelay(url: string): Promise<unknown>;
  onSave(relays: string[]): void;
}) {
  const [draft, setDraft] = useState(relays);
  const [url, setUrl] = useState(hint);
  const [edit, setEdit] = useState<{ relay: string; url: string }>();
  const [tests, setTests] = useState(new Map<string, TestStatus>());
  const pending = useRef(new Map<string, Promise<void>>());
  const [testAll, setTestAll] = useState(false);
  const [error, setError] = useState("");
  const changed =
    draft.length !== relays.length ||
    draft.some((relay, i) => relay !== relays[i]);
  const checking = draft.some((relay) => tests.get(relay) === "Checking…");
  const readSucceeded = (relay: string) => tests.get(relay) === "Read succeeded";

  function check(relay: string) {
    if (pending.current.has(relay)) return;
    setTests((prev) => new Map(prev).set(relay, "Checking…"));
    const request: Promise<void> = Promise.resolve()
      .then(() => testRelay(relay))
      .then(
        () => finish("Read succeeded"),
        () => finish("Read failed"),
      );
    function finish(status: TestStatus) {
      if (pending.current.get(relay) !== request) return;
      pending.current.delete(relay);
      setTests((prev) => new Map(prev).set(relay, status));
    }
    pending.current.set(relay, request);
  }

  function changeDraft(next: string[]) {
    const retained = new Set(next);
    for (const relay of pending.current.keys())
      if (!retained.has(relay)) pending.current.delete(relay);
    setTests((prev) =>
      new Map([...prev].filter(([relay]) => retained.has(relay))),
    );
    setDraft(next);
    setTestAll(false);
    setError("");
  }

  function submitRelay(event: FormEvent, value: string, original?: string) {
    event.preventDefault();
    try {
      const relay = normalizeRelay(value);
      if (relay !== original && draft.includes(relay))
        throw new Error("This relay is already configured.");
      changeDraft(
        original
          ? draft.map((entry) => (entry === original ? relay : entry))
          : [...draft, relay],
      );
      if (original) setEdit(undefined);
      else setUrl("");
    } catch (cause) {
      setError(
        cause instanceof Error && !(cause instanceof TypeError)
          ? cause.message
          : "Enter a valid relay URL.",
      );
    }
  }

  return (
    <section className="settings-card relay-settings">
      <h2>Configured relays</h2>
      <p>Your boards are read from and published to these relays.</p>
      <ul className="relay-list">
        {draft.map((relay) => {
          const result = tests.get(relay);
          const connected = connections.get(new URL(relay).href);
          const status = result ?? (
            connected === undefined ? "Idle" : connected ? "Connected" : "Offline"
          );
          const tone = {
            Idle: "attention",
            Connected: "success",
            Offline: "danger",
            "Checking…": "attention",
            "Read succeeded": "success",
            "Read failed": "danger",
          }[status];
          return (
            <li key={relay} className="relay-row">
              <span className={"relay-dot " + tone} aria-hidden="true" />
              <span className="sr-only" role="status">{status}</span>
              {edit?.relay === relay ? (
                <form
                  className="relay-form relay-edit"
                  onSubmit={(event) => submitRelay(event, edit.url, relay)}
                >
                  <input
                    aria-label="Edit relay URL"
                    required
                    value={edit.url}
                    onChange={(event) =>
                      setEdit({ relay, url: event.target.value })
                    }
                  />
                  <button className="icon" type="submit" aria-label="Apply relay edit">
                    <Check size={18} aria-hidden="true" />
                  </button>
                  <button
                    className="icon"
                    type="button"
                    aria-label="Cancel relay edit"
                    onClick={() => {
                      setEdit(undefined);
                      setError("");
                    }}
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                </form>
              ) : (
                <>
                  <span className="relay-address">{relay}</span>
                  <div className="relay-actions">
                    <button
                      className="icon"
                      type="button"
                      disabled={result === "Checking…"}
                      aria-label={"Test " + relay}
                      title="Test connection"
                      onClick={() => check(relay)}
                    >
                      <RefreshCw size={16} aria-hidden="true" />
                    </button>
                    <button
                      className="icon"
                      type="button"
                      aria-label={"Edit " + relay}
                      title="Edit relay"
                      onClick={() => {
                        setEdit({ relay, url: relay });
                        setError("");
                      }}
                    >
                      <Pencil size={16} aria-hidden="true" />
                    </button>
                    <button
                      className="icon relay-remove"
                      type="button"
                      disabled={draft.length === 1}
                      aria-label={"Remove " + relay}
                      title="Remove relay"
                      onClick={() =>
                        changeDraft(draft.filter((entry) => entry !== relay))
                      }
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </div>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <form className="relay-form" onSubmit={(event) => submitRelay(event, url)}>
        <label>
          Relay URL
          <input
            required
            placeholder="wss://relay.example.com"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
        </label>
        <button className="button" type="submit">Add relay</button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="relay-footer">
        <div>
          <button
            className="button"
            type="button"
            disabled={testAll && checking}
            onClick={() => {
              setTestAll(true);
              draft.forEach(check);
            }}
          >
            <RefreshCw size={16} aria-hidden="true" />
            Test all connections
          </button>
          {testAll && (
            <small className="relay-summary" role="status">
              {checking
                ? "Checking relay connections…"
                : draft.length > 0 && draft.every(readSucceeded)
                  ? "All relays completed a read."
                  : draft.some(readSucceeded)
                    ? "Some relays could not complete a read."
                    : "No relays completed a read."}
            </small>
          )}
        </div>
        <div className="relay-actions">
          <button
            className="button"
            type="button"
            onClick={() => {
              setEdit(undefined);
              changeDraft([...defaultRelays]);
            }}
          >
            Reset to defaults
          </button>
          <button
            className="button primary"
            type="button"
            disabled={!changed || !!edit}
            onClick={() => onSave(draft)}
          >
            Save
          </button>
        </div>
      </div>
    </section>
  );
}
