# Security and privacy

## Identity and storage

NIP-07 extensions and NIP-46 signers retain control of the identity private key. NIP-55 on supported Android browsers uses the external signer app, Android intents and clipboard transport. The device, installed signer and clipboard access are part of that trust boundary.

A local account uses NIP-49 password encryption. A raw imported nsec or hex key is converted to ciphertext before it enters the persistence adapter. The signer uses an in-memory account manager. The browser persistence allowlist is limited to public keys, login methods, selected account and NIP-49 ciphertext. NIP-46 client keys, pairing secrets and bunker URIs stay in memory. Pair again after reload. Local accounts unlock with their passphrase. The account creation flow presents an encrypted recovery key for backup.

Each event signature is bound to the active account and checked against the original event hash and public key. Abandoned sign-ins and pending operations from old accounts cannot replace the current signer. The app has no private-key logging, payload logger, telemetry, profile-image fetching, or server-side key escrow.

Browser preferences include theme, relays and a bounded list of recently opened **public** board coordinates per identity. Private visits, decrypted boards, task descriptions, view keys, invitations and comments live in memory. Board/card URLs contain public addressing metadata. Browser history can retain those URLs. Same-origin malicious scripts, a compromised browser/extension or a compromised signing device can access data while the application is unlocked. JavaScript cannot guarantee erasure of every memory copy.

## Event acceptance

The transport validates signed Nostr events and checked fields, matches the requested filter and scopes cards to the owning board. The current board roster determines writer and commenter permissions. The client rejects stale board revisions before edits and checks encrypted inner addresses and identifiers before accepting private card data. Owner-signed private invitations and decrypted board membership are checked before writing the key into the recipient’s self-encrypted list.

Relays are independent storage providers. A successful change has at least one positive acknowledgement. Read failures and timeouts are surfaced. Relay operators can observe connections, event kinds, signers, timing, ciphertext sizes and some addressing metadata. A relay may omit more recent signed records. Users need an overlapping, reachable relay set for interoperability.

## Private collaboration

Private board content, card fields and comments use the SDK’s established encryption format. Ordinary writes expose only the protocol’s routing metadata. The owner controls the authoritative roster. A private viewer can read and post comments. Removing someone rotates the view key, republishes affected content and delivers fresh keys to remaining members. Recipients may need to accept a replacement invitation. Public cards from former maintainers can disappear under the SDK’s current-roster authorization rules.

Rotation, list updates and wrap delivery span separate relay writes. If interrupted, refresh the board and roster, review outstanding invitations and relay acknowledgements before retrying. Earlier keys and copies still decrypt historical ciphertext. NIP-09 deletions are requests and cannot force third parties to erase retained events. Viewer restrictions depend on readers enforcing signed-author rules. Possession of a view key grants decryption capability.

Attachment URLs receive the same protection as other card fields. The file at the destination has its own access controls. The app opens user-selected HTTP(S) links without a referrer and does not preload attachments. Uploading plaintext files to Blossom for a private task would need a separate encrypted-file/key scheme.

## Web security and verification

React renders untrusted text as text nodes. The production CSP restricts scripts to the application origin, prevents framing and embedding objects, and permits secure WebSockets for configured relays and signer connections. Inline styles support drag transforms. Production serving uses HTTPS. Local development permits loopback WebSockets for tests.

The test suite uses generated identities and ephemeral local relays. It covers modified signatures, out-of-scope events, wrong authors, stale permissions, invalid encrypted records, storage allowlisting, remote signing, NIP-49 recovery, reply sanitization and relay failures. A full dependency audit after updating the development toolchain returned zero reported advisories on November 28, 2026. This was an implementation review and automated test pass. An independent cryptographic review and physical Android signer testing remain outside the verification performed.
