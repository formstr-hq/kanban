import {
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import { nip19 } from "nostr-tools";
import type { KanbanBoard, KanbanCard, KanbanSDK } from "@formstr/kanban-sdk";
import type { Client } from "../../app/types";

export interface BoardViewProps {
  board: KanbanBoard;
  cards: KanbanCard[];
  pubkey: string | null;
  sdk: KanbanSDK;
  observe?: Client["observe"];
  onRefresh: (
    nextBoard?: KanbanBoard,
    refreshLibrary?: boolean,
  ) => Promise<void>;
  loadingCards?: boolean;
  refreshError?: string;
  revision: number;
}

export function roster(board: KanbanBoard) {
  return [...new Set([board.pubkey, ...board.maintainers, ...board.members])];
}

export function publicKey(value: string): string {
  const key = value.trim();
  if (/^[a-fA-F0-9]{64}$/.test(key)) return key.toLowerCase();
  try {
    const decoded = nip19.decode(key);
    if (decoded.type === "npub") return decoded.data;
  } catch {
    /* The field reports a single validation error for malformed keys. */
  }
  throw new Error("Enter an npub or a 64-character hexadecimal public key.");
}

export function shortKey(key: string) {
  try {
    const npub = nip19.npubEncode(key);
    return npub.slice(0, 9) + "…" + npub.slice(-5);
  } catch {
    return key.slice(0, 12);
  }
}

export function webLink(input: string) {
  try {
    const url = new URL(input);
    if (
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    )
      return url.href;
  } catch {
    /* Opaque references from other clients remain text. */
  }
  return undefined;
}

export function useAction() {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message
          : "The operation failed. Check your relay connections.";
      setError(
        message
          .replace(
            /nsec1[023456789acdefghjklmnpqrstuvwxyz]+/gi,
            "[private key]",
          )
          .slice(0, 400),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, run, error };
}

export function BoardDialog({
  title,
  onClose,
  busy,
  drawer,
  className,
  dismissOnBackdrop,
  children,
}: {
  title: string;
  onClose: () => void;
  busy?: boolean;
  drawer?: boolean;
  className?: string;
  dismissOnBackdrop?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  function isBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return false;
    const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
    const { clientX, clientY } = event;
    return clientX < left || clientX > right || clientY < top || clientY > bottom;
  }
  return (
    <dialog
      className={["kb-dialog", drawer && "kb-drawer", className].filter(Boolean).join(" ")}
      ref={ref}
      aria-labelledby={titleId}
      onPointerDown={(event) => {
        pressedBackdrop.current = !!dismissOnBackdrop && isBackdrop(event);
      }}
      onPointerCancel={() => {
        pressedBackdrop.current = false;
      }}
      onClick={(event) => {
        const shouldClose = pressedBackdrop.current && isBackdrop(event);
        pressedBackdrop.current = false;
        if (shouldClose && !busy) onClose();
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="kb-dialog-head">
        <h2 id={titleId}>{title}</h2>
        <button
          className="kb-icon"
          type="button"
          aria-label="Close dialog"
          disabled={busy}
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function Fault({ children }: { children?: string }) {
  return children ? (
    <p className="kb-fault" role="alert">
      {children}
    </p>
  ) : null;
}
