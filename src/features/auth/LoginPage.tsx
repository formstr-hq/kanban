import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Fingerprint,
  KeyRound,
  Plus,
  Puzzle,
  QrCode,
  Smartphone,
} from "lucide-react";
import { FormstrLogo } from "../../components/FormstrLogo";
import { parseRelayUrl } from "../../utils/preferences";
import { useAuth } from "./context";
import { encryptedImport } from "./keys";
import "./auth.css";

type Method =
  | "extension"
  | "bunker"
  | "qr"
  | "key"
  | "create"
  | "unlock"
  | "android";
const choices = [
  { id: "extension", label: "Browser extension", icon: Puzzle },
  { id: "bunker", label: "Bunker URI", icon: Fingerprint },
  { id: "qr", label: "Pair with QR code", icon: QrCode },
  { id: "key", label: "Import a key", icon: KeyRound },
  { id: "create", label: "Create an account", icon: Plus },
  { id: "android", label: "Android signer", icon: Smartphone },
] as const;
const remotePerms = [
  "get_public_key",
  "nip44_encrypt",
  "nip44_decrypt",
  ...[5, 13, 84, 22242, 30301, 30302, 32301, 32302, 32303, 32304].map(
    (kind) => "sign_event:" + kind,
  ),
];
const short = (key: string) => key.slice(0, 12) + "…" + key.slice(-6);

export function LoginPage({
  relays,
  onSuccess,
}: {
  relays: readonly string[];
  onSuccess: () => void;
}) {
  const { account, accounts, signer, session, switchAccount } = useAuth();
  const [method, setMethod] = useState<Method>(() => {
    if (!signer && session.encryptedKey) return "unlock";
    return !signer && account?.method === "nip46" ? "bunker" : "extension";
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [backup, setBackup] = useState("");
  const [uri, setUri] = useState("");
  const [qr, setQr] = useState("");
  const [approval, setApproval] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const choose = (next: Method) => {
    controller.current?.abort();
    setMethod(next);
    setError("");
    setUri("");
    setQr("");
    setApproval("");
  };

  const run = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const field = (name: string) => String(fields.get(name) ?? "");
    const abort = new AbortController();
    controller.current = abort;
    setError("");
    setPending(true);
    setApproval("");
    const timeout = window.setTimeout(() => abort.abort("timeout"), 180_000);
    const onAuth = (url: string) => {
      try {
        const parsed = new URL(url);
        if (
          !abort.signal.aborted &&
          parsed.protocol === "https:" &&
          !parsed.username &&
          !parsed.password
        )
          setApproval(parsed.href);
      } catch {
        /* The signer supplied an invalid challenge URL. */
      }
    };
    try {
      let created = "";
      if (method === "qr") {
        await session.pair({
          relays: [...relays],
          perms: remotePerms,
          signal: abort.signal,
          onAuth,
          onUri(value) {
            setUri(value);
            void import("qrcode")
              .then((qrcode) =>
                qrcode.toDataURL(value, { width: 300, margin: 2 }),
              )
              .then((url) => {
                if (!abort.signal.aborted) setQr(url);
              })
              .catch(() => {
                /* The pairing URI is also available as text. */
              });
          },
        });
      } else if (method === "key" || method === "unlock" || method === "create") {
        const passphrase = field("password");
        if (method === "create" && passphrase !== field("confirm"))
          throw new Error("Passphrases must match.");
        const ncryptsec =
          method === "key"
            ? encryptedImport(field("key"), passphrase)
            : method === "unlock"
              ? session.encryptedKey
              : undefined;
        if (method === "unlock" && !ncryptsec)
          throw new Error("Select an encrypted key first.");
        const recoveryKey = await session.loginWithLocalKey(passphrase, {
          ncryptsec,
          expectedPubkey: method === "unlock" ? account?.pubkey : undefined,
          signal: abort.signal,
        });
        if (method === "create") created = recoveryKey;
      } else
        await session.change(async (manager, pool) => {
          switch (method) {
            case "extension":
              await manager.loginWithExtension();
              break;
            case "android":
              await manager.loginWithNip55Web({ signal: abort.signal });
              break;
            case "bunker": {
              const bunker = field("bunker").trim();
              if (!/^bunker:\/\/[a-f0-9]{64}\?/i.test(bunker))
                throw new Error("Enter a valid bunker URI.");
              const relayUrls = new URL(bunker).searchParams.getAll("relay");
              if (
                !relayUrls.length ||
                relayUrls.some((url) => parseRelayUrl(url).protocol !== "wss:")
              )
                throw new Error(
                  "Bunker URIs must include secure WebSocket relays.",
                );
              await manager.loginWithBunkerUri(bunker, {
                pool,
                onAuth,
                perms: remotePerms,
              });
              break;
            }
          }
        }, abort.signal);
      form.reset();
      if (created) setBackup(created);
      else onSuccess();
    } catch (cause) {
      if (abort.signal.aborted) {
        if (abort.signal.reason === "timeout")
          setError("The signer timed out. Check your signer and try again.");
      } else {
        // Remote errors and decoding errors may echo user input. Never render their text.
        const message: Record<Method, string> = {
          extension:
            "Enable a NIP-07 extension for this site and approve the request.",
          android:
            "The signer app did not connect. Check clipboard access and try again.",
          bunker:
            "Check the bunker URI, its secure relays and your remote signer.",
          qr: "Pairing failed. Check your configured relays and retry.",
          unlock: "Could not unlock this account. Check your passphrase.",
          key: "Check your key and passphrase. New key encryption requires at least 12 characters.",
          create: "Check that your passphrases match and try again.",
        };
        if (!(cause instanceof DOMException && cause.name === "AbortError"))
          setError(message[method]);
      }
    } finally {
      clearTimeout(timeout);
      setPending(false);
      setUri("");
      setQr("");
      setApproval("");
    }
  };

  if (backup)
    return (
      <section className="auth-area">
        <div className="auth-card">
          <KeyRound className="auth-mark" aria-hidden="true" />
          <h1 className="workspace-title">Save your recovery key</h1>
          <p className="workspace-description">
            Keep this encrypted key and your passphrase somewhere safe. You’ll
            need both to use this account on another device.
          </p>
          <label>
            Encrypted recovery key
            <textarea
              readOnly
              value={backup}
              rows={4}
              onFocus={(event) => event.currentTarget.select()}
            />
          </label>
          <button
            className="auth-submit"
            onClick={() => {
              setBackup("");
              onSuccess();
            }}
          >
            I’ve saved my key
          </button>
        </div>
      </section>
    );

  const unlocking = method === "unlock" && !!session.encryptedKey;
  const android = session.androidSupport;
  return (
    <section className="auth-area">
      <div className="auth-card">
        <div className="auth-brand">
          <FormstrLogo compact />
        </div>
        <h1 className="workspace-title">{unlocking ? "Unlock your workspace" : "Connect your identity"}</h1>
        <p className="workspace-description">
          {unlocking && account
            ? short(account.npub)
            : "Use your Nostr account to open your boards and collaborate."}
        </p>
        {accounts.length > 0 && (
          <label>
            Saved accounts
            <select
              aria-label="Saved accounts"
              disabled={pending}
              value={account?.pubkey ?? ""}
              onChange={async (event) => {
                try {
                  await switchAccount(event.currentTarget.value);
                  if (session.snapshot().signer) onSuccess();
                  else if (session.encryptedKey) choose("unlock");
                  else
                    choose(
                      session.snapshot().account?.method === "nip46"
                        ? "bunker"
                        : "extension",
                    );
                } catch {
                  setError("Unable to switch accounts.");
                }
              }}
            >
              {!account && <option value="">Choose an account</option>}
              {accounts.map((a) => (
                <option key={a.pubkey} value={a.pubkey}>
                  {short(a.npub)} · {a.method}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="auth-methods" aria-label="Sign-in methods">
          {choices
            .filter((item) => item.id !== "android" || android.visible)
            .map(({ id, icon: Icon, label }) => (
              <button
                type="button"
                key={id}
                aria-pressed={id === method}
                disabled={pending}
                onClick={() => choose(id)}
              >
                <Icon size={17} aria-hidden="true" />
                {label}
              </button>
            ))}
          {session.encryptedKey && !signer && (
            <button
              type="button"
              aria-pressed={unlocking}
              disabled={pending}
              onClick={() => choose("unlock")}
            >
              <KeyRound size={17} />
              Unlock saved key
            </button>
          )}
        </div>
        <form key={method} onSubmit={run} autoComplete="off">
          {method === "extension" && (
            <p>Approve the connection in your Nostr browser extension.</p>
          )}
          {method === "android" && (
            <p>
              {android.warning ||
                "Open your installed Nostr signer and allow clipboard access to return the response."}
            </p>
          )}
          {method === "bunker" && (
            <label>
              Bunker URI
              <input
                type="password"
                name="bunker"
                placeholder="bunker://…"
                autoComplete="off"
                required
              />
            </label>
          )}
          {method === "qr" && !pending && (
            <p>Scan a pairing code with your remote signer.</p>
          )}
          {method === "key" && (
            <label>
              Secret or encrypted key
              <input
                type="password"
                name="key"
                autoComplete="off"
                placeholder="ncryptsec, nsec or hex"
                required
              />
            </label>
          )}
          {(method === "key" || method === "create" || unlocking) && (
            <label>
              Passphrase
              <input
                type="password"
                name="password"
                autoComplete={
                  method === "create" ? "new-password" : "current-password"
                }
                minLength={method === "create" ? 12 : 1}
                required
              />
            </label>
          )}
          {method === "create" && (
            <>
              <p>
                Choose a passphrase of at least 12 characters for your encrypted
                recovery key.
              </p>
              <label>
                Confirm passphrase
                <input
                  type="password"
                  name="confirm"
                  autoComplete="new-password"
                  minLength={12}
                  required
                />
              </label>
            </>
          )}
          {uri && (
            <div className="auth-qr">
              {qr && (
                <img
                  src={qr}
                  width="240"
                  height="240"
                  alt="Remote signer pairing code"
                />
              )}
              <label>
                Pairing URI
                <textarea
                  readOnly
                  value={uri}
                  rows={3}
                  onFocus={(event) => event.currentTarget.select()}
                />
              </label>
            </div>
          )}
          {approval && (
            <a href={approval} target="_blank" rel="noopener noreferrer">
              Approve at {new URL(approval).hostname}
            </a>
          )}
          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}
          <button className="auth-submit" type="submit" disabled={pending}>
            {pending
              ? "Waiting for signer…"
              : method === "qr"
                ? "Generate pairing code"
                : method === "create"
                  ? "Create account"
                  : unlocking
                    ? "Unlock account"
                    : "Connect account"}
          </button>
          {pending && (
            <button
              className="auth-cancel"
              type="button"
              onClick={() => controller.current?.abort()}
            >
              Cancel
            </button>
          )}
        </form>
      </div>
    </section>
  );
}
