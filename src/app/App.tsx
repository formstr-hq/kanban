import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BrowserRouter,
  Link,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { SuiteDesk, type SuiteDeskHandle } from "@formstr/common-ui";
import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Columns3,
  Fingerprint,
  Grid2X2,
  Grid3X3,
  Menu,
  Palette as PaletteIcon,
  Settings as SettingsIcon,
  Users,
  X,
} from "lucide-react";
import type { KanbanBoard } from "@formstr/kanban-sdk";
import { createClient } from "../services/kanban";
import { useRelayRead } from "./useRelayRead";
const BoardRoute = lazy(() =>
  import("./BoardRoute").then((module) => ({ default: module.BoardRoute })),
);
import { AuthProvider, LoginPage, useAuth, useProfile } from "../features/auth";
import {
  ProfileContext,
  createProfileDirectory,
} from "../features/auth/useProfile";
import { ProfileAvatar, profileName } from "../components/NostrProfile";
import type { Client } from "./types";
import { Dashboard } from "../features/dashboard/Dashboard";
import { CreateBoard } from "../features/dashboard/CreateBoard";
import { Shared } from "../features/dashboard/Shared";
import { Tasks } from "../features/dashboard/Tasks";
import { Settings } from "../features/settings/Settings";
import { Search } from "../components/Search";
import { Modal } from "../components/Modal";
import { FormstrLogo } from "../components/FormstrLogo";
import { ThemePicker } from "../features/settings/ThemePicker";
import { useTheme } from "../utils/theme";
import { boardPath, coordinate } from "../utils/addresses";
import {
  initialRelays,
  readPreference,
  savePreference,
} from "../utils/preferences";

const navigation = [
  { path: "/", label: "Overview", Icon: Grid2X2 },
  { path: "/boards", label: "My boards", Icon: Columns3 },
  { path: "/shared", label: "Shared boards", Icon: Users },
  { path: "/my-tasks", label: "My tasks", Icon: CheckSquare },
  { path: "/recent", label: "Recently opened", Icon: Clock3 },
];
function Brand() {
  return (
    <Link to="/" className="brand" aria-label="Kanban by Formstr">
      <FormstrLogo />
      <FormstrLogo compact />
      <span>Kanban</span>
    </Link>
  );
}

type WorkspaceProps = {
  relays: string[];
  setRelays(relays: string[]): void;
  appearance: ReturnType<typeof useTheme>;
};

function Workspace(props: WorkspaceProps) {
  const { signer, account } = useAuth();
  const cacheAccount = signer && account ? account.pubkey : "guest";
  const client = useMemo(
    () => createClient(props.relays, signer ?? undefined, cacheAccount),
    [props.relays, signer, cacheAccount],
  );
  const profileKey = signer ? account?.pubkey : undefined;
  const profiles = useMemo(
    () => createProfileDirectory(props.relays, undefined, profileKey),
    [props.relays, profileKey],
  );
  useEffect(() => () => client.dispose(), [client]);
  useEffect(() => () => profiles.dispose(), [profiles]);
  return (
    <ProfileContext.Provider value={profiles}>
      <WorkspaceLayout {...props} client={client} />
    </ProfileContext.Provider>
  );
}

function WorkspaceLayout({
  relays,
  setRelays,
  appearance,
  client,
}: WorkspaceProps & { client: Client }) {
  const auth = useAuth();
  const pubkey = auth.signer ? (auth.account?.pubkey ?? null) : null;
  const { theme, setTheme, dark } = appearance;
  const [chooseTheme, setChooseTheme] = useState(false);
  const [search, setSearch] = useState(false);
  const [creating, setCreating] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [connections, setConnections] = useState(client.status());
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  const desk = useRef<SuiteDeskHandle>(null);
  const profileMenu = useRef<HTMLDivElement>(null);
  const profile = useProfile(auth.account?.pubkey);
  const name = auth.account
    ? profileName(auth.account.pubkey, profile)
    : "Connect identity";
  const observeLibrary = useMemo(
    () => (pubkey ? client.observeBoards(pubkey) : null),
    [pubkey, client],
  );
  const library = useRelayRead(observeLibrary, []);
  const [deletedEvents, setDeletedEvents] = useState(new Set<string>());
  const workspaceBoards = useMemo(
    () => library.data.filter(({ eventId }) => !deletedEvents.has(eventId)),
    [library.data, deletedEvents],
  );
  const [recentIds, setRecentIds] = useState<string[]>(() => {
    const saved = pubkey ? readPreference<unknown>("recent:" + pubkey, []) : [];
    return Array.isArray(saved)
      ? saved
          .filter(
            (id): id is string =>
              typeof id === "string" && id.startsWith("30301:"),
          )
          .slice(0, 16)
      : [];
  });
  const [visited, setVisited] = useState<Record<string, KanbanBoard>>({});
  const remember = useCallback(
    (board: KanbanBoard) => {
      if (!pubkey) return;
      const id = coordinate(board);
      if (
        !board.isPrivate &&
        board.pubkey !== pubkey &&
        !board.maintainers.includes(pubkey)
      )
        setVisited((prev) => ({ ...prev, [id]: board }));
      setRecentIds((prev) => {
        if (prev[0] === id) return prev;
        const ids = [id, ...prev.filter((k) => k !== id)].slice(0, 16);
        savePreference(
          "recent:" + pubkey,
          ids.filter((value) => value.startsWith("30301:")),
        );
        return ids;
      });
    },
    [pubkey],
  );
  const byId = new Map(
    Object.values(visited)
      .filter((b) => !b.isPrivate)
      .concat(workspaceBoards)
      .map((b) => [coordinate(b), b]),
  );
  const missingPublic = JSON.stringify(
    recentIds.filter(
      (id) =>
        id.startsWith("30301:") &&
        !workspaceBoards.some((b) => coordinate(b) === id),
    ),
  );
  const observeRecent = useMemo(() => {
    if (pathname !== "/recent") return null;
    const addresses: string[] = JSON.parse(missingPublic);
    return client.observe(async (reader) => {
      const records = await Promise.all(
        addresses.map((id) => reader.fetchBoardByCoordinate(id)),
      );
      return records.filter((board): board is KanbanBoard => !!board);
    });
  }, [client, pathname, missingPublic]);
  const history = useRelayRead(observeRecent, []);
  const recentById =
    pathname === "/recent"
      ? new Map(
          [...history.data, ...workspaceBoards].map((b) => [coordinate(b), b]),
        )
      : byId;
  const recent = recentIds.flatMap((id) => recentById.get(id) || []);
  async function deleteBoard(board: KanbanBoard) {
    if (!pubkey || board.pubkey !== pubkey)
      throw new Error("Only the board owner can delete it.");
    await client.sdk.deleteBoard(board);
    setDeletedEvents((previous) => new Set(previous).add(board.eventId));
    const id = coordinate(board);
    setRecentIds((previous) => {
      const next = previous.filter((item) => item !== id);
      savePreference("recent:" + pubkey, next.filter((item) => item.startsWith("30301:")));
      return next;
    });
    void library.refresh();
  }
  useEffect(() => {
    const timer = setInterval(
      () => setConnections(new Map(client.status())),
      1500,
    );
    return () => clearInterval(timer);
  }, [client]);
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearch((open) => !open && !document.querySelector("dialog[open]"));
      }
      if (e.key === "Escape") {
        setMobile(false);
        setProfileOpen(false);
      }
    }
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!profileMenu.current?.contains(target))
        setProfileOpen(false);
    };
    window.addEventListener("keydown", keys);
    window.addEventListener("pointerdown", outside);
    return () => {
      window.removeEventListener("keydown", keys);
      window.removeEventListener("pointerdown", outside);
    };
  }, []);
  useEffect(() => {
    setMobile(false);
    setProfileOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (pubkey && state?.create && pathname === "/boards") {
      setCreating(true);
      navigate("/boards", { replace: true, state: null });
    }
  }, [pubkey, state, pathname, navigate]);
  const connect = () => navigate("/login", { state: { back: pathname } });
  const create = () =>
    pubkey
      ? setCreating(true)
      : navigate("/login", { state: { create: true, back: "/boards" } });
  const current =
    navigation.find((item) => item.path === pathname)?.label ??
    (pathname.startsWith("/settings")
      ? "Settings"
      : pathname.startsWith("/boards/")
        ? "Board"
        : "Workspace");
  const relayConnections = relays.map((url) => ({
    url,
    online: connections.get(new URL(url).href) === true,
  }));
  const connected = relayConnections.filter(({ online }) => online).length;
  return (
    <div
      className={
        "app-shell" +
        (collapsed ? " compact" : "") +
        (mobile ? " mobile-open" : "")
      }
    >
      {mobile && (
        <button
          className="scrim"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        />
      )}
      <aside className="sidebar">
        <button
          type="button"
          className="icon sidebar-toggle desktop-only"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-controls="workspace-sidebar-navigation"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((value) => !value)}
        >
          {collapsed ? (
            <ChevronRight size={14} aria-hidden="true" />
          ) : (
            <ChevronLeft size={14} aria-hidden="true" />
          )}
        </button>
        <div className="brand-row">
          <Brand />
          <button
            className="icon mobile-only"
            aria-label="Close navigation"
            onClick={() => setMobile(false)}
          >
            <X />
          </button>
        </div>
        <div className="side-inner" id="workspace-sidebar-navigation">
          <div className="nav-label">Workspace</div>
          <nav aria-label="Workspace">
            {navigation.map(({ path, label, Icon }) => (
              <NavLink
                end={path === "/"}
                className="nav-item"
                key={path}
                title={label}
                to={path}
              >
                <Icon size={18} />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="nav-label">Preferences</div>
          <NavLink className="nav-item" title="Settings" to="/settings">
            <SettingsIcon size={18} aria-hidden="true" />
            <span>Settings</span>
          </NavLink>
          <button
            className="nav-item"
            type="button"
            title="Change theme"
            aria-label="Change theme"
            aria-haspopup="dialog"
            onClick={() => setChooseTheme(true)}
          >
            <PaletteIcon size={18} aria-hidden="true" />
            <span>Theme</span>
          </button>
          <button
            className="nav-item"
            title="Formstr apps"
            onClick={(e) => desk.current?.open(e.currentTarget)}
          >
            <Grid3X3 size={18} />
            <span>Formstr apps</span>
          </button>
        </div>
      </aside>
      <div className="main-pane">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon mobile-only"
              aria-label="Open navigation"
              onClick={() => setMobile(true)}
            >
              <Menu size={19} />
            </button>
            <span className="desktop-only">Workspace</span>
            <ChevronRight className="desktop-only" size={13} aria-hidden="true" />
            <strong>{current}</strong>
          </div>
          <div className="header-actions">
            <Link
              className="status-pill"
              to="/settings/relays"
              aria-label={`Relay connections, ${connected} of ${relays.length} online`}
            >
              {relayConnections.map(({ url, online }) => (
                <span
                  key={url}
                  className={online ? "relay-dot success" : "relay-dot attention"}
                  aria-hidden="true"
                />
              ))}
            </Link>
            <div className="profile-wrap" ref={profileMenu}>
              <button
                type="button"
                className="profile"
                onClick={() =>
                  auth.account ? setProfileOpen((open) => !open) : connect()
                }
                aria-expanded={auth.account ? profileOpen : undefined}
                aria-label={
                  auth.account ? `Account menu for ${name}` : "Connect identity"
                }
              >
                {auth.account ? (
                  <ProfileAvatar
                    pubkey={auth.account.pubkey}
                    profile={profile}
                    className="avatar"
                  />
                ) : (
                  <span className="avatar" aria-hidden="true">
                    <Fingerprint />
                  </span>
                )}
              </button>
              {profileOpen && (
                <div className="profile-menu" onClick={() => setProfileOpen(false)}>
                  <Link to="/settings">View profile</Link>
                  <Link to="/login">Switch account</Link>
                  <button type="button" onClick={() => void auth.logout()}>
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
        {library.error && (
          <div className="library-error" role="alert">
            {library.error} <button onClick={library.refresh}>Retry</button>
          </div>
        )}
        {pathname === "/recent" && history.error && (
          <div className="library-error" role="alert">
            {history.error} <button onClick={history.refresh}>Retry</button>
          </div>
        )}
        <Suspense
          fallback={
            <p className="info-row" role="status">
              Opening board…
            </p>
          }
        >
          <Routes>
            {(["/", "/boards", "/recent"] as const).map((path, i) => (
              <Route
                key={path}
                path={path}
                element={
                  <Dashboard
                    key={path}
                    boards={workspaceBoards}
                    recent={recent}
                    pubkey={pubkey ?? undefined}
                    loading={
                      library.loading || (path === "/recent" && history.loading)
                    }
                    view={i === 0 ? "overview" : i === 1 ? "owned" : "recent"}
                    create={create}
                    connect={connect}
                    deleteBoard={deleteBoard}
                  />
                }
              />
            ))}
            {["/boards/:boardId", "/boards/:boardId/cards/:cardId"].map(
              (path) => (
                <Route
                  key={path}
                  path={path}
                  element={
                    <BoardRoute
                      client={client}
                      pubkey={pubkey}
                      remember={remember}
                      refreshList={library.refresh}
                      boards={workspaceBoards}
                    />
                  }
                />
              ),
            )}
            <Route
              path="/shared"
              element={
                <Shared
                  client={client}
                  pubkey={pubkey}
                  boards={workspaceBoards}
                  boardsLoading={library.loading}
                  refresh={library.refresh}
                />
              }
            />
            <Route
              path="/my-tasks"
              element={
                <Tasks
                  client={client}
                  pubkey={pubkey}
                  boards={workspaceBoards}
                  boardsLoading={library.loading}
                  refreshBoards={library.refresh}
                />
              }
            />
            <Route
              path="/settings/*"
              element={
                <Settings
                  relays={relays}
                  updateRelays={setRelays}
                  connections={connections}
                  appearance={appearance}
                />
              }
            />
            <Route
              path="*"
              element={
                <div className="empty">
                  <h1>Page unavailable</h1>
                  <Link to="/" className="button">
                    Workspace overview
                  </Link>
                </div>
              }
            />
          </Routes>
        </Suspense>
      </div>
      <SuiteDesk
        ref={desk}
        theme={dark ? "dark" : "light"}
        title="Formstr apps"
      />
      {chooseTheme && (
        <Modal title="Choose a theme" close={() => setChooseTheme(false)}>
          <ThemePicker
            theme={theme}
            onSelect={setTheme}
          />
        </Modal>
      )}
      {search && (
        <Search boards={[...byId.values()]} close={() => setSearch(false)} />
      )}
      {creating && (
        <CreateBoard
          close={() => setCreating(false)}
          create={async (draft) => {
            const board = await client.sdk.createBoard(draft);
            setCreating(false);
            remember(board);
            void library.refresh();
            navigate(boardPath(board));
          }}
        />
      )}
    </div>
  );
}
function Root() {
  const auth = useAuth();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [relays, setRelays] = useState(initialRelays);
  const appearance = useTheme();
  if (auth.restoring)
    return (
      <div className="login-shell">
        <header>
          <Brand />
        </header>
        <p className="info-row" role="status">
          Reconnecting your account…
        </p>
      </div>
    );
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <div className="login-shell">
            <header>
              <Brand />
              <Link className="button" to="/">
                Workspace
              </Link>
            </header>
            <LoginPage
              relays={relays}
              onSuccess={() => {
                const back =
                  typeof state?.back === "string" &&
                  /^\/(?!\/)/.test(state.back)
                    ? state.back
                    : "/";
                navigate(back, {
                  replace: true,
                  state: state?.create ? { create: true } : null,
                });
              }}
            />
          </div>
        }
      />
      <Route
        path="*"
        element={
          <Workspace
            key={
              (auth.account?.pubkey || "guest") +
              Boolean(auth.signer) +
              JSON.stringify(relays)
            }
            relays={relays}
            setRelays={(next) => {
              savePreference("relays", next);
              setRelays(next);
            }}
            appearance={appearance}
          />
        }
      />
    </Routes>
  );
}
export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Root />
      </AuthProvider>
    </BrowserRouter>
  );
}
