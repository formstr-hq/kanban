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
  ChevronDown,
  ChevronRight,
  Clock3,
  Columns3,
  Fingerprint,
  Grid2X2,
  Grid3X3,
  Menu,
  Moon,
  PanelLeft,
  Radio,
  Search as SearchIcon,
  Settings2,
  Sun,
  Users,
  X,
} from "lucide-react";
import type { KanbanBoard } from "@formstr/kanban-sdk";
import { accountFilters, createClient } from "../services/kanban";
import { useResource } from "./useResource";
const BoardRoute = lazy(() =>
  import("./BoardRoute").then((module) => ({ default: module.BoardRoute })),
);
import { AuthProvider, LoginPage, useAuth, useProfile } from "../features/auth";
import { Dashboard } from "../features/dashboard/Dashboard";
import { CreateBoard } from "../features/dashboard/CreateBoard";
import { Shared } from "../features/dashboard/Shared";
import { Tasks } from "../features/dashboard/Tasks";
import { Settings } from "../features/settings/Settings";
import { Search } from "../components/Search";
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
    <Link to="/" className="brand">
      <img src="/mark.svg" alt="" />
      <span>
        Kanban <small>by Formstr</small>
      </span>
    </Link>
  );
}

function Workspace({
  relays,
  setRelays,
  theme,
  toggleTheme,
}: {
  relays: string[];
  setRelays(r: string[]): void;
  theme: string;
  toggleTheme(): void;
}) {
  const auth = useAuth();
  const pubkey = auth.signer ? (auth.account?.pubkey ?? null) : null;
  const client = useMemo(
    () => createClient(relays, auth.signer ?? undefined),
    [relays, auth.signer],
  );
  useEffect(() => () => client.dispose(), [client]);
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
  const profile = useProfile(auth.account?.pubkey, relays);
  const name =
    profile.name ||
    (auth.account ? auth.account.npub.slice(0, 12) + "…" : "Connect identity");
  const load = useCallback(
    () => (pubkey ? client.discover(pubkey) : Promise.resolve([])),
    [pubkey, client],
  );
  const library = useResource(load, []);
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
      .concat(library.data)
      .map((b) => [coordinate(b), b]),
  );
  const missingPublic = JSON.stringify(
    recentIds.filter(
      (id) =>
        id.startsWith("30301:") &&
        !library.data.some((b) => coordinate(b) === id),
    ),
  );
  const resolveRecent = useCallback(async () => {
    if (pathname !== "/recent") return [];
    const addresses: string[] = JSON.parse(missingPublic);
    const records = await Promise.all(
      addresses.map((id) => client.sdk.fetchBoardByCoordinate(id)),
    );
    return records.filter((board): board is KanbanBoard => !!board);
  }, [client, pathname, missingPublic]);
  const history = useResource(resolveRecent, []);
  const recentById =
    pathname === "/recent"
      ? new Map(
          [...history.data, ...library.data].map((b) => [coordinate(b), b]),
        )
      : byId;
  const recent = recentIds.flatMap((id) => recentById.get(id) || []);
  // A removal no longer matches a #p query. Watch known shared boards by owner
  // and identifier so revocations, deletions and encrypted rotations trigger discovery.
  const sharedFilters = JSON.stringify(
    library.data
      .filter((board) => board.pubkey !== pubkey)
      .flatMap((board) => [
        {
          kinds: [board.isPrivate ? 32301 : 30301],
          authors: [board.pubkey],
          "#d": [board.id],
        },
        { kinds: [5], authors: [board.pubkey] },
      ]),
  );
  useEffect(
    () => client.watch(JSON.parse(sharedFilters), library.refresh),
    [client, sharedFilters, library.refresh],
  );
  useEffect(
    () =>
      pubkey
        ? client.watch(accountFilters(pubkey), library.refresh)
        : undefined,
    [client, pubkey, library.refresh],
  );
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
        setSearch((v) => !v);
      }
      if (e.key === "Escape") {
        setMobile(false);
        setProfileOpen(false);
      }
    }
    const outside = (event: PointerEvent) => {
      if (!profileMenu.current?.contains(event.target as Node))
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
  const connected = relays.filter((url) =>
    connections.get(new URL(url).href),
  ).length;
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
        <div className="side-inner">
          <button className="side-search" onClick={() => setSearch(true)}>
            <SearchIcon size={17} />
            <span>Search</span>
            <kbd>⌘ K</kbd>
          </button>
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
            <Settings2 size={18} />
            <span>Settings</span>
          </NavLink>
          <button
            className="nav-item"
            title="Formstr apps"
            onClick={(e) => desk.current?.open(e.currentTarget)}
          >
            <Grid3X3 size={18} />
            <span>Formstr apps</span>
          </button>
        </div>
        <div className="side-bottom">
          <Link className="relay-link" to="/settings/relays">
            <Radio size={16} />
            <span>Relay connections</span>
            <i className={connected ? "online" : ""} />
          </Link>
          <div className="profile-wrap" ref={profileMenu}>
            <button
              className="profile"
              onClick={() =>
                auth.account ? setProfileOpen((v) => !v) : connect()
              }
              aria-expanded={auth.account ? profileOpen : undefined}
            >
              <span className="avatar">
                {auth.account ? (
                  name.slice(0, 1).toUpperCase()
                ) : (
                  <Fingerprint />
                )}
              </span>
              <span>
                <strong>{name}</strong>
                <small>
                  {auth.signer
                    ? "Nostr identity"
                    : auth.account
                      ? "Account locked"
                      : "Nostr account"}
                </small>
              </span>
              <ChevronDown size={15} />
            </button>
            {profileOpen && (
              <div className="profile-menu">
                <Link to="/settings">View profile</Link>
                <Link to="/login">Switch account</Link>
                <button onClick={() => void auth.logout()}>Sign out</button>
              </div>
            )}
          </div>
        </div>
      </aside>
      <div className="main-pane">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon desktop-only"
              aria-label="Toggle sidebar"
              onClick={() => setCollapsed((v) => !v)}
            >
              <PanelLeft size={18} />
            </button>
            <button
              className="icon mobile-only"
              aria-label="Open navigation"
              onClick={() => setMobile(true)}
            >
              <Menu size={19} />
            </button>
            <i />
            <span>Workspace</span>
            <ChevronRight size={13} />
            <strong>{current}</strong>
          </div>
          <div className="row">
            <Link className="status-pill" to="/settings/relays">
              <i className={connected ? "online" : ""} />
              {connected
                ? connected + " online"
                : connections.size
                  ? "Offline"
                  : "Relays idle"}
            </Link>
            <button
              className="icon"
              onClick={toggleTheme}
              aria-label={
                "Use " + (theme === "dark" ? "light" : "dark") + " theme"
              }
            >
              {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            </button>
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
                    boards={library.data}
                    recent={recent}
                    pubkey={pubkey ?? undefined}
                    loading={
                      library.loading || (path === "/recent" && history.loading)
                    }
                    view={i === 0 ? "overview" : i === 1 ? "owned" : "recent"}
                    create={create}
                    connect={connect}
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
                      boards={library.data}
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
                  boards={library.data}
                  refresh={library.refresh}
                />
              }
            />
            <Route
              path="/my-tasks"
              element={
                <Tasks client={client} pubkey={pubkey} boards={library.data} />
              }
            />
            <Route
              path="/settings/*"
              element={
                <Settings
                  client={client}
                  relays={relays}
                  updateRelays={setRelays}
                  connections={connections}
                  theme={theme}
                  toggleTheme={toggleTheme}
                  name={name}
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
        theme={theme === "dark" ? "dark" : "light"}
        title="Formstr apps"
      />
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
  const [theme, setTheme] = useState(() =>
    readPreference<string>(
      "theme",
      window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light",
    ) === "dark"
      ? "dark"
      : "light",
  );
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    savePreference("theme", theme);
  }, [theme]);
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
            theme={theme}
            toggleTheme={() =>
              setTheme((v) => (v === "dark" ? "light" : "dark"))
            }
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
