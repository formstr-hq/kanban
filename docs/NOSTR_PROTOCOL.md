# Nostr interoperability

The wire baseline is the published `@formstr/kanban-sdk@0.1.1`, the release pinned by Super App commit `079560acafdf8844d66d4159003ce9c66dfcb1b9`. The standalone client imports its codecs and services. Super App and the standalone application can use different signers and still read the same signed records on overlapping relays. NIP-100 and NIP-100E refer here to the Nostr Kanban proposal and Formstr's encrypted extension. Deployment of a newer common-packages implementation requires a compatibility review.

| Kind | Meaning | Lookup and payload |
| --- | --- | --- |
| 30301 | Public board | Addressed by author and `d`. `col` encodes ID, name and order. `p` lists maintainers. |
| 30302 | Public card | `d` identifies the task and `a` references the board. `s` contains the **column name**. Numeric `rank` orders the column. |
| 32301 | Private board | Clear `d` and encrypted inner tags under a random board view key. The owner's inner `maintainer` and `member` tags determine roles. |
| 32302 | Private card | Clear `d` and blinded `b` pointer. After decryption, check author, matching inner `d` and board `a`. Inner `s` holds the **column ID**. |
| 32303 | Personal board list | Identity self-encryption with NIP-44. Inner board refs hold a coordinate, relay hint, view key and advisory role. |
| 32304 | Private comment | Encrypted content and references. Readers filter by board pointer, check the roster and inner address, then select the card's thread. |
| 1059, 1053 | Invitation | Current wraps use 1059 with recipient `p` and `k=1053`. The reader also accepts legacy kind 1053. The NIP-59 kind 13 seal authenticates the kind 53 rumor. |
| 84 | Removal or legacy invitation decline | Current removal notices reference the retiring blinded pointer. A legacy decline can disclose a board coordinate. |
| 5 | Deletion request | Author-scoped event IDs and coordinates. Readers check tombstones because relay retention varies. |
| 0, 10002 | Profile and relay selection | Public profile metadata and NIP-65 inbox delivery. Only a relay requesting authentication triggers a NIP-42 challenge signature. |

## Identity, ordering and ownership

A board address is `kind:owner:d`. The application accepts direct board/card routes. Share links contain a board address and never require a board key in the URL. Within a board, versions of a card resolve by `d`. Renaming a public column changes its status string. A private column keeps its ID when renamed. Card moves use the SDK's midpoint rank and target insertion index. A newer publication wins. Equal timestamps resolve to the lexicographically lowest event ID. The SDK preserves unrecognized tags on normal edits, including tracker references.

Only the board author may publish a revision or administer membership. Owners and maintainers may edit, move and bin cards. A member may read a private board and comment. A kind 5 retraction can remove only the signing author's version. An editor can use the shared bin for another author's card. The signed event author supplies authority. Display attribution such as `original-author` is metadata.

The dashboard queries authored public boards, public board `#p` references, and private boards linked from the identity's encrypted lists. A public membership match is re-read by coordinate because relays can retain an older revision with an obsolete `p` tag. The client checks the current roster before surfacing privately listed boards and requires an invitation from the owner before accepting its key.

## Synchronization

The SDK's `NostrRuntime` uses a shared nostr-tools pool scoped to the current account and relay set. Events pass signature, field-shape and subscription filter checks before reaching the SDK. The SDK resolves author-bound deletions, newest versions, private encryption, original attribution after rotation and roster authorization. Live board views fold events as they arrive and keep receiving later revisions and deletions. Relay EOSE messages update loading status. Board views use no read deadline or artificial EOSE. Pre-write authorization uses complete reads, and each write requires a positive relay acknowledgement. Card drops update the view immediately and roll back on a rejected write.

An acknowledgement confirms one relay stored an event. Replication, encrypted list publication, invitation delivery, and key rotation involve separate network operations. A relay can omit data or serve an older signed record. Concurrent operations can race under replaceable-event rules. Nostr supplies neither a global transaction nor a guarantee of permanent erasure.

## Feature boundaries

- Public cards carry description, assignees (`p` and `zap`), attachment URLs (`u`), labels (`t`), links and tracker metadata. The private format encrypts corresponding inner tags.
- Attachments are URL references. Uploads and encrypted Blossom blob distribution require separate compatible handling.
- The pinned SDK implements private comment threads. It has no corresponding API for public comments, due dates, priorities or structured checklists.
- Older JSON-column boards can be read through the SDK's legacy board parser. Records from other protocols and unsupported legacy card formats are outside this compatibility baseline.
- Future 0.2 admin-patch and role APIs are outside this baseline. A newer SDK alone does not establish bilateral compatibility.

## Verification

`tests/protocol.test.ts` starts a loopback WebSocket relay and uses fresh local signers. A stock SDK client creates records consumed by the standalone adapter and re-reads changes in the other direction. The suite checks card ranks and addresses, roster and author validation, encrypted private comments, invitation acceptance, removal and view-key rotation, relay rejection and subscription recovery. The tests require no public events or production identity. They exercise Super App's pinned protocol implementation. They do not drive the hosted Super App UI.

[Super App implementation](https://github.com/formstr-hq/super-app/tree/079560acafdf8844d66d4159003ce9c66dfcb1b9/packages/app/src/kanban) · [Published SDK](https://www.npmjs.com/package/@formstr/kanban-sdk/v/0.1.1) · [Kanban NIP proposal](https://github.com/nostr-protocol/nips/pull/1665)

A separate temporary harness used Super App’s unmodified `kanbanStore.ts`, `boardKey.ts` and `cardScope.ts` at 079560a with its published SDK. Only app-shell adapters (identity, SDK singleton and live-controller wiring) were replaced for isolation. Both public and private runs passed: create a board and card through Super App’s store, discover and edit from the standalone client, read the edit back through the store, then create a second board in the standalone client and rename it from the store. The standalone package, lockfile and CI have no dependency on this harness or on Super App.
