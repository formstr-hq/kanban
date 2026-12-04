import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { CircleUserRound, Copy, Radio } from "lucide-react";
import { useAuth } from "../auth";
import { RelaySettings } from "./RelaySettings";
import { PersonProfile } from "../../components/NostrProfile";
import { ThemePicker } from "./ThemePicker";
import { probeRelay } from "../../services/kanban";
import type { useTheme } from "../../utils/theme";

type Props = {
  relays: string[];
  updateRelays(r: string[]): void;
  appearance: ReturnType<typeof useTheme>;
  connections: ReadonlyMap<string, boolean>;
};
export function Settings({
  relays,
  updateRelays,
  appearance,
  connections,
}: Props) {
  const location = useLocation();
  const relayTab = location.pathname.endsWith("/relays");
  const auth = useAuth();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <h1 className="workspace-title">Settings</h1>
          <p className="workspace-description">Manage your identity, appearance, and relay connections.</p>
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
        <RelaySettings
          relays={relays}
          hint={typeof location.state?.hint === "string" ? location.state.hint : ""}
          connections={connections}
          testRelay={probeRelay}
          onSave={updateRelays}
        />
      ) : (
        <>
          <section className="settings-card">
            <h2>Profile</h2>
            {auth.account ? (
              <>
                <PersonProfile pubkey={auth.account.pubkey} />
                <div className="nostr-public-key">
                  <strong>Public key</strong>
                  <p className="key-text">{auth.account.npub}</p>
                </div>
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
            <ThemePicker
              theme={appearance.theme}
              onSelect={appearance.setTheme}
            />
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
