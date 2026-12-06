# Extraction plan

The interoperability baseline is Formstr Super App main at 079560a. Its lockfile resolves @formstr/kanban-sdk 0.1.1. The common-packages checkout f1d8aa0 contains a later 0.2.0 protocol implementation with different roles and admin patches. Use the registry release that Super App consumes. The tester in apps/kanban-tester demonstrates SDK operations with injected signers, including private lists, invitations and comments. Do not transplant its event logger into a private workspace.

| Upstream surface | Standalone implementation |
| --- | --- |
| KanbanPage, BoardListView, BoardView, BoardToolbar, CreateBoardDialog, KanbanColumn and CardDialog | Feature pages, horizontal board, card detail routes, independent navigation and accessible dialogs |
| kanbanStore and kanbanMembersStore | Account-scoped in-memory state. Merge authored, maintained and privately listed boards. Refetch from verified scoped relay subscriptions and discard stale session results |
| boardKey, cardKey, columns, cardScope, dndMapping and cardFilter | Keep addressable coordinates and naddr links, preserve public column names/private IDs and numeric ranks. Distinguish authors where required |
| MemberRow, MembersDialog, InvitationsView and RemoveMemberDialog | Keep owner, maintainer/editor and member/viewer roles, NIP-59 delivery and owner key rotation |
| Common packages SDK codecs, discovery, crypto and services | Import the distributed SDK. Use its serialization, blinded pointers, view keys, encrypted self-lists, deletion and ranking |
| Independent Docs, Calendar and Sheets Vite apps | Root package, SPA rewrites, registry dependencies, independent browser signer |
| Super App store, role, route, card, DnD and member tests; SDK private-board, sharing and interoperability suites | Exercise upstream-compatible writes and reads with isolated keys and relays, including failure and permission paths |

The release represents labels, assignees, descriptions and attachment references. The SDK supports encrypted comments on private boards. Priority, due date and checklist fields have no corresponding release codec. Keep arbitrary compatible tags intact and avoid new fields or public comments. Verify role enforcement at the read boundary and handle partial multi-event writes and relay failure explicitly.

Implementation order is dependency and signer verification, relay adapter, discovery, board mutations, desktop/mobile UI, local tests and release checks. Leave the reference repositories untouched.

## Reference revisions and release check

Super App remote HEAD matched 079560a. Common-packages remote HEAD was 418ba2f. The inspected local branch f1d8aa0 had the same Kanban SDK and tester trees as that upstream revision. Calendar 452b2d3, Docs e1b5d02 and Sheets bbed3f9 provided standalone configuration and signer precedents. The registry tarball for Kanban 0.1.1 and installed TypeScript declarations were used to verify the API actually available to consumers. No unpublished source package is required to install this app.
