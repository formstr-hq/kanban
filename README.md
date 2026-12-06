# Kanban by Formstr

A standalone Nostr project workspace for public and encrypted Kanban boards. Sign in with the identity you use in Formstr Super App and select overlapping relays to open existing boards. Board and card addresses, membership, ranks and view keys travel through the published Formstr Kanban SDK.

## Run locally

Use Node 22.12 or newer in the Node 22 LTS line, and pnpm 10.15.1. From the repository root:

```sh
npm install --global pnpm@10.15.1
pnpm install --frozen-lockfile
pnpm dev
```

Open the local address printed by Vite. The guest dashboard includes three explicitly labeled, read-only example boards. **Connect identity** opens extension, bunker, QR, encrypted-key, and supported Android sign-in methods. **Create board** starts with Backlog, To Do, In Progress and Done.

The defaults work without an environment file. To change the initial relay set, copy `.env.example` to `.env.local`, edit `VITE_KANBAN_RELAYS`, then restart Vite or rebuild. Saved browser relay preferences take precedence. Every `VITE_` value is public. Use **Settings → Relays** to configure or test connections. Production requires secure WebSocket relays. Development also accepts loopback WebSockets.

Profile names and images are looked up on your configured relays and on dedicated public metadata relays. Set `VITE_KANBAN_PROFILE_RELAYS` to customize the additional relays, or set it to an empty value to use only configured relays. This does not affect board discovery or publishing.

## Workspace

| Route | Work available |
| --- | --- |
| `/` | Workspace overview, board search, board creation and account menu |
| `/login` | Connect, unlock or switch a Nostr identity |
| `/boards` | Search and filter boards you own |
| `/boards/:boardId` | Columns, ranked cards, sharing, board settings and roster |
| `/boards/:boardId/cards/:cardId` | Direct card drawer, attachments, assignments and private comments |
| `/shared` | Shared boards, encrypted invitations, acceptance, dismissal and removal notices |
| `/my-tasks` | Assigned cards across discovered boards |
| `/recent` | Recently opened boards for the selected identity |
| `/settings`, `/settings/relays` | Profile, six color themes and system appearance, relay status and configuration |

The owner manages columns and membership. Editors create and move cards, add labels and assignees, and attach URLs. Private viewers can comment. An editor can bin another writer’s card. Only its signing identity can issue its deletion. Public column renames update card statuses. The board surfaces unplaced cards for recovery if a multi-event rename is interrupted.

## Checks

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm preview
pnpm audit
```

To run the production-browser cache checks, install Chromium with `pnpm exec playwright install chromium`, then run `pnpm test:cache`. This exercises a restored session against a loopback relay while keeping the static app available during relay outages.

Tests start ephemeral WebSocket relays on loopback and generate disposable identities. CI runs the frozen install, lint, type check, tests and production build on Node 22.

## Deploy to Vercel

The repository root is the Vite project. Vercel installs the frozen lockfile, builds to `dist/`, and serves client routes through `index.html`. Production headers and rewrites are in `vercel.json`. With release authorization, use the following from the root:

```sh
pnpm dlx vercel@68.0.0 login
pnpm dlx vercel@68.0.0 link
pnpm dlx vercel@68.0.0 deploy --prod
pnpm dlx vercel@68.0.0 domains add kanban.formstr.app nostr-kanban
pnpm dlx vercel@68.0.0 domains inspect kanban.formstr.app
```

Select the intended team and the project named `nostr-kanban` during linking. Apply the DNS or ownership verification records reported for that project. The repository includes no deployment credentials. [Vercel deployment commands](https://vercel.com/docs/cli/deploy) · [Domain commands](https://vercel.com/docs/cli/domains)

## Compatibility and documentation

Interoperability checks cover public and private boards with the SDK pinned by Super App at `079560a`. The private comment and key-rotation tests run on a real local relay. A separate verification used the unmodified upstream Kanban store with an injected local signer and relay.

The pinned protocol has no fields for priorities, due dates or structured checklists. Comments are private-board only. Attachments are user-supplied links, including existing Blossom URLs. Uploading or encrypting blobs requires a separate interoperable file format.

- [Extraction plan and source inventory](docs/EXTRACTION_PLAN.md)
- [Architecture and pinned dependencies](docs/ARCHITECTURE.md)
- [Wire protocol and interoperability results](docs/NOSTR_PROTOCOL.md)
- [Security, key handling and revocation limits](docs/SECURITY.md)
- [Attribution](docs/ATTRIBUTION.md)
