import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { CircleUserRound, Copy, Radio, RefreshCw, Trash2 } from "lucide-react";
import { useAuth } from "../auth";
import { normalizeRelay } from "../../utils/preferences";
import type { Client } from "../../app/types";

type Props = {
  relays: string[];
  updateRelays(r: string[]): void;
  theme: string;
  toggleTheme(): void;
  client: Client;
  connections: ReadonlyMap<string, boolean>;
  name: string;
};
export function Settings({
  relays,
  updateRelays,
  theme,
  toggleTheme,
  client,
  connections,
  name,
}: Props) {
  const location = useLocation();
  const relayTab = location.pathname.endsWith("/relays");
  const auth = useAuth();
  const [value, setValue] = useState<string>(
    typeof location.state?.hint === "string" ? location.state.hint : "",
  );
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  async function testConnections() {
    setChecking(true);
    setError("");
    setMessage("");
    const results = await Promise.allSettled(
      relays.map((url) =>
        client.runtime.querySync([url], { kinds: [0], limit: 1 }),
      ),
    );
    setMessage(
      results.filter((r) => r.status === "fulfilled").length +
        " of " +
        relays.length +
        " relays completed a read.",
    );
    setChecking(false);
  }
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <i /> PREFERENCES
          </div>
          <h1>Settings</h1>
          <p>Manage your identity, appearance, and relay connections.</p>
        </div>
      </div>
      <div className="tabs">
        <Link aria-current={!relayTab ? "page" : undefined} to="/settings">
          <CircleUserRound />
          General
        </Link>
        <Link
          aria-current={relayTab ? "page" : undefined}
          to="/settings/relays"
        >
          <Radio />
          Relays
        </Link>
      </div>
      {relayTab ? (
        <section className="settings-card">
          <div className="section-heading">
            <div>
              <h2>Configured relays</h2>
              <p>Your boards are read from and published to these relays.</p>
            </div>
            <button
              className="button"
              disabled={checking}
              onClick={testConnections}
            >
              <RefreshCw size={16} />
              {checking ? "Checking…" : "Test"}
            </button>
          </div>
          {relays.map((relay) => (
            <div key={relay} className="relay-row">
              <Radio size={17} />
              <span>{relay}</span>
              <small>
                {connections.get(new URL(relay).href)
                  ? "Connected"
                  : connections.has(new URL(relay).href)
                    ? "Offline"
                    : "Idle"}
              </small>
              <button
                className="icon"
                disabled={relays.length <= 1}
                aria-label={"Remove " + relay}
                onClick={() => updateRelays(relays.filter((r) => r !== relay))}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <form
            className="relay-form"
            onSubmit={(e) => {
              e.preventDefault();
              try {
                const url = normalizeRelay(value);
                if (relays.includes(url))
                  throw new Error("This relay is already configured.");
                updateRelays([...relays, url]);
                setValue("");
                setError("");
              } catch (err) {
                setError(
                  err instanceof Error && !(err instanceof TypeError)
                    ? err.message
                    : "Enter a valid relay URL.",
                );
              }
            }}
          >
            <label>
              Relay URL
              <input
                placeholder="wss://relay.example.com"
                required
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
            <button className="button primary">Add relay</button>
          </form>
        </section>
      ) : (
        <>
          <section className="settings-card">
            <h2>Profile</h2>
            {auth.account ? (
              <>
                <h3>{name || "Nostr account"}</h3>
                <p className="key-text">{auth.account.npub}</p>
                <div className="row">
                  <button
                    className="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(auth.account!.npub);
                        setMessage("Public key copied.");
                      } catch {
                        setError(
                          "Clipboard unavailable. Select the public key above to copy it.",
                        );
                      }
                    }}
                  >
                    <Copy size={15} />
                    Copy public key
                  </button>
                  <Link className="button" to="/login">
                    Switch account
                  </Link>
                  <button className="button" onClick={() => void auth.logout()}>
                    Sign out
                  </button>
                </div>
              </>
            ) : (
              <Link className="button" to="/login">
                Connect identity
              </Link>
            )}
          </section>
          <section className="settings-card">
            <h2>Appearance</h2>
            <div className="setting-line">
              <div>
                <strong>Color theme</strong>
                <p>Currently using {theme} mode.</p>
              </div>
              <button className="button" onClick={toggleTheme}>
                Use {theme === "dark" ? "light" : "dark"} theme
              </button>
            </div>
          </section>
        </>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="info-row">
          {message}
        </p>
      )}
    </div>
  );
}
