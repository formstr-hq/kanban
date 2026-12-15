# Architecture

This repository builds a static React application with a single package and lockfile. The browser talks directly to Nostr relays and the selected signer. Sharing a board needs an address, a reachable relay and, for private boards, access to the encrypted board key. The browser owns the event cache. The application requires no backend or Super App import.

## Boundaries

| Code | Responsibility |
| --- | --- |
| `src/app` | React Router, workspace lifetime, library discovery, board resolution and snapshot invalidation |
| `src/features/auth` | Formstr signer adapter, provisional sign-ins, encrypted account storage, QR pairing and verified kind-0 profile display |
| `src/services/kanban.ts` | Verified relay transport and SDK integration. Checks signed records, filters and board scopes. Requires relay acknowledgements and reconnects interrupted subscriptions |
| `src/features/dashboard` | Overview, owned/shared boards, invitations, recent history, task aggregation, creation form and isolated read-only examples |
| `src/features/boards` | Board, columns, members, drag/drop, card drawer, encrypted comments and recovery after partial edits |
| `src/features/settings` | Relay list editing and connection tests, public-key display, account controls and appearance |
| `src/utils` | NIP-19 addresses, allowed relay URLs and browser preferences |
| `tests` and colocated board tests | Isolated relay, two-client interoperability, signer integration, permissions, UI flows, ordering and filters |

A workspace instance belongs to one identity and relay configuration. Changing either tears down its subscriptions and in-memory board data. The library merges authored public boards, current public maintainer matches and private references from the owner’s encrypted kind-32303 lists. A direct public address can be opened without signing in. The board route can recover a private view key independently of dashboard loading. A link with a different relay hint can prefill relay settings.

Board discovery, direct board routes, tasks and private card drawers replay signed events from IndexedDB and subscribe to the configured relays in parallel. Discovery and card results stream as they arrive. Membership checks and deletion queries wait for their cached records before exposing content. Remote EOSE controls edit readiness independently. Within a workspace, observers of the same filter share a live relay request until the final observer leaves. Reconnects replay the full filter to recover missed changes.

One worker serves account- and relay-scoped ports using the local-relay client protocol and IndexedDB storage adapter. It retains signed revisions and kind-5 events so the SDK can validate encrypted content, break timestamp ties and apply author-bound deletions. The authenticated transport persists acknowledged writes through the local client. Multi-event membership changes and rotations continue to require relay acknowledgement at each step.

## Dependencies

| Dependency | Pinned version | Use |
| --- | --- | --- |
| @formstr/kanban-sdk | 0.1.1 | Public/private event codecs, lists, membership, cryptography, rank calculations and mutations |
| @formstr/local-relay | 0.7.2 | Worker client protocol and IndexedDB event storage |
| @formstr/signer | 0.3.2 | Browser signers, account creation/unlock and NIP-46 pairing |
| @formstr/common-ui | 0.1.2 | Formstr suite app drawer |
| nostr-tools | 2.25.4 | Verified Nostr events, relay pool and NIP-19 addressing |
| React and React DOM | 19.3.1 | Component and rendering runtime |
| react-router-dom | 7.18.5 | History-based SPA routing |
| @dnd-kit/core, sortable, utilities | 6.3.1, 10.0.0, 3.2.2 | Pointer and keyboard card movement |
| lucide-react, qrcode | 1.8.0, 1.5.4 | UI icons and local generation of pairing QR images |
| TypeScript, Vite, Vitest | 5.9.3, 7.3.7, 5.1.2 | Strict compilation, static build and test runner |
| ESLint, typescript-eslint | 9.39.4, 8.74.0 | Source checks |

The published core package (0.1.1) exports a general-purpose runtime, signers and Blossom utilities. This client uses the Kanban SDK’s injectable runtime contract to enforce completed reads, explicit publish acknowledgement and scoped cleanup. The shared signer owns authentication. Importing a second signer manager or cross-module cache would duplicate that state. The UI uses scoped CSS and theme variables. All direct dependency versions are exact, and the lockfile contains registry packages.

## Release boundary

`pnpm build` generates standalone static assets, including dependency license information. CI runs with read-only repository permissions. Vercel is configured separately from the reference applications. A hosted production smoke test requires control of the Vercel project and domain.
