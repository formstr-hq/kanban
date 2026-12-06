# Security and privacy

## Identity and storage

NIP-07 extensions and NIP-46 signers retain control of the identity private key. NIP-55 on supported Android browsers uses the external signer app, Android intents and clipboard transport. The device, installed signer and clipboard access are part of that trust boundary.

A local account uses NIP-49 password encryption for its recovery key. Local storage holds public keys, login methods, the selected account and any NIP-49 ciphertext. To restore a session after refresh, Kanban seals local identity keys and NIP-46 client credentials with AES-GCM and stores them in IndexedDB with non-extractable Web Crypto keys. Passphrases, pairing secrets and bunker URIs stay in memory. Sign out removes the saved session for the selected account. Restoring a local account on another browser still requires the encrypted recovery key and passphrase.

Each event signature is bound to the active account and checked against the original event hash and public key. Abandoned sign-ins and pending operations from old accounts cannot replace the current signer. The app has no private-key logging, payload logger, telemetry, or server-side key escrow.

Browser preferences include theme, relays and a bounded list of recently opened **public** board coordinates per identity. The IndexedDB event cache contains public board and card events, signed deletions, and the encrypted wire events for private boards, lists, tasks and comments. Each account and relay configuration has a separate cache. View keys and decrypted private content are used in memory. Signing credentials remain in the separate session vault or signer. Board/card URLs contain public addressing metadata. Browser history can retain those URLs. Scripts running on the app’s origin can use remembered signing credentials through Web Crypto. A compromised browser, extension or signing device can access unlocked data. JavaScript cannot guarantee erasure of every memory copy. [Web Crypto security considerations](https://www.w3.org/TR/webcrypto/#security-considerations)

## Profile metadata

Names, bios, links and images come from signed kind-0 events on configured relays and public metadata relays such as Purple Pages. Profile requests are unsigned and contain public keys. Use an empty `VITE_KANBAN_PROFILE_RELAYS` to limit lookups to the configured relays. The displayed Nostr address is a claim in that metadata. The application does not verify its domain mapping. While profiles are visible, relay subscriptions may expose the public keys being looked up, including collaborator keys from a private board.

Profile avatars and banners load by default over HTTPS without a referrer. An image host can still observe a request and its source IP. Websites open only when clicked, and picture, banner and website addresses with embedded credentials or unsupported URL schemes are ignored.

## Event acceptance

The transport validates signed Nostr events and checked fields, matches the requested filter and scopes cards to the owning board. The current board roster determines writer and commenter permissions. The client rejects stale board revisions before edits and checks encrypted inner addresses and identifiers before accepting private card data. Owner-signed private invitations and decrypted board membership are checked before writing the key into the recipient’s self-encrypted list.

Relays are independent storage providers. A successful change has at least one positive acknowledgement. Read failures and timeouts are surfaced. Relay operators can observe connections, event kinds, signers, timing, ciphertext sizes and some addressing metadata. A relay may omit more recent signed records. Users need an overlapping, reachable relay set for interoperability.

Settings probes use an unsigned kind-0 read. This keeps the active account's public key out of the probe. A relay that requires NIP-42 authentication can reject the read.

## Private collaboration

Private board content, card fields and comments use the SDK’s established encryption format. Ordinary writes expose only the protocol’s routing metadata. The owner controls the authoritative roster. A private viewer can read and post comments. Removing someone rotates the view key, republishes affected content and delivers fresh keys to remaining members. Recipients may need to accept a replacement invitation. Public cards from former maintainers can disappear under the SDK’s current-roster authorization rules.

Rotation, list updates and wrap delivery span separate relay writes. If interrupted, refresh the board and roster, review outstanding invitations and relay acknowledgements before retrying. Earlier keys and copies still decrypt historical ciphertext. NIP-09 deletions are requests and cannot force third parties to erase retained events. Viewer restrictions depend on readers enforcing signed-author rules. Possession of a view key grants decryption capability.

Attachment URLs receive the same protection as other card fields. The file at the destination has its own access controls. The app opens user-selected HTTP(S) links without a referrer and does not preload attachments. Uploading plaintext files to Blossom for a private task would need a separate encrypted-file/key scheme.

## Web security and verification

React renders untrusted text as text nodes. The production CSP restricts scripts to the application origin, prevents framing and embedding objects, and permits secure WebSockets for configured relays and signer connections. Inline styles support drag transforms. Production serving uses HTTPS. Local development permits loopback WebSockets for tests.

The test suite uses generated identities and ephemeral local relays. It covers modified signatures, out-of-scope events, wrong authors, stale permissions, invalid encrypted records, storage allowlisting, remote signing, NIP-49 recovery, reply sanitization and relay failures. The December 4, 2026 registry audit flagged two Windows advisories in ESLint's transitive `cross-spawn` dependency. The lockfile now uses `cross-spawn` 7.1.0, and a repeat audit reported zero known advisories. An independent cryptographic review and physical Android signer testing remain outside the verification performed. [Command injection advisory](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) [Argument injection advisory](https://github.com/advisories/GHSA-m6qr-m48x-3xhh)
