# Threat Model

## 1. Parties

- **Player:** Runs the browser client and holds a private Battleship board, its salts, and a Schnorr private key. A player may be honest or malicious.
- **Server:** Authenticates players, manages rooms and turns, relays messages, and verifies zero-knowledge proofs. It is treated as honest-but-curious: it follows the protocol but may inspect information available to it.
- **Network attacker:** May observe, intercept, modify, or replay network traffic.
- **Browser environment:** Stores encrypted wallet and private-board data. A compromised browser or malicious client-side JavaScript may expose local secrets.

## 2. Trust Boundaries

- Before the game ends, private board positions and salts remain in the player's browser.
- The client sends the server a board commitment (Merkle root) and a Groth16 setup proof.
- During gameplay, the server receives shot coordinates, public proof signals, proofs, public keys, room/game information, turns, and message metadata.
- The server verifies shot-answer proofs without receiving the complete private board.
- After the game ends, players intentionally reveal their boards and salts. The server recomputes the Merkle roots and checks that the revealed boards match the original commitments.
- The Schnorr private key is encrypted in browser storage and is used by the client when the wallet is unlocked.

## 3. Security Goals

1. **Soundness of answers:** A player cannot successfully prove a hit or miss that disagrees with the committed board.
2. **Binding:** A player cannot change the committed board without producing a different Merkle root.
3. **Zero knowledge:** A shot-answer proof reveals the result for the targeted cell without revealing the other board positions.
4. **Legal board:** The setup proof enforces a 16-cell binary board containing exactly five ship cells.
5. **Freshness:** A shot-answer proof is bound to the game and turn, and the server enforces turn order and pending-shot state.
6. **Authentication:** Only someone possessing the private key corresponding to a registered public key can produce a valid Schnorr login proof.
7. **Key protection:** The wallet private key is encrypted before being stored in browser IndexedDB.
8. **Reveal integrity:** A revealed board must reproduce the Merkle root committed before gameplay.

## 4. Attacks and Mitigations

| Attack | Mitigation |
|---|---|
| Lie about a hit or miss | Groth16 proof verification checks the answer against the committed board. |
| Change a ship after committing | The revealed or modified board will not match the original Merkle root. |
| Replay an old answer | The proof includes game and turn information; the server also checks pending-shot state. |
| Shoot out of turn | The server checks the active player before accepting a shot. |
| Shoot the same cell again | The server tracks previously targeted cells. |
| Submit an invalid answer | The server accepts only `0` or `1` and verifies the corresponding proof. |
| Submit malformed shot or answer messages | The server validates required fields, cell ranges, answer values, and proof structure. |
| Submit simultaneous answers | A verification lock prevents concurrent processing of the same pending answer. |
| Commit to an invalid board | The setup circuit checks that all 16 cells are binary and exactly five contain ships. |
| Forge or replay a Schnorr login | The server uses a single-use nonce in the authentication challenge. |
| Use a revoked public key | The server checks its persistent SQLite banlist during login. |
| Reveal another player's board | The server only accepts a reveal from a player in the corresponding ready two-player game. |
| Reveal a different board after the game | The server recomputes the Merkle root and compares it with the committed root. |
| Guess a wallet password | PBKDF2-based key derivation and AES-256-GCM encryption protect the stored private key; password strength remains important. |

## 5. Key and Data Protection

- The Schnorr private key is encrypted using AES-256-GCM.
- A key is derived from the wallet password using PBKDF2 with SHA-256 and 310,000 iterations.
- A random salt and initialization vector are used for encryption.
- The client derives the public key from the decrypted private key and checks that it matches the stored public key.
- The Lock Wallet feature clears wallet-related application state and requires the wallet password again.
- Locking preserves the encrypted wallet and saved private board in IndexedDB.
- Deleting a wallet removes its IndexedDB record but does not guarantee secure physical erasure of storage remnants.

See `KEY_LIFECYCLE.md` for the detailed key lifecycle.

## 6. Known Limitations

- The setup circuit checks the number of ship cells but does not enforce the intended 3-cell and 2-cell contiguous ship geometry.
- The local development Powers of Tau ceremony is not a production trusted setup. A properly conducted and independently verifiable trusted setup is required before production use.
- The server associates an authenticated WebSocket connection with its public key. A separate session-token exchange described in the requirements has not been implemented.
- Local development uses HTTP and WebSocket connections. Production deployment requires HTTPS and WSS.
- Rate limiting and comprehensive denial-of-service protection have not been established.
- Clearing JavaScript application state does not guarantee secure erasure of private-key material from browser memory.
- A weak wallet password may make offline password guessing more practical.
- Browser compromise or malicious client-side JavaScript may expose private information.
- The current implementation does not provide complete recovery of active game sessions after a server restart.

## 7. Out of Scope

- Collusion between a player and the server.
- A compromised operating system or browser.
- Malicious browser extensions or injected client-side JavaScript.
- Denial-of-service attacks beyond the protections currently implemented.
- Traffic analysis. Shot coordinates are public by design.
- Security guarantees against a malicious or improperly conducted Groth16 trusted setup.

## 8. Security Testing

The implementation has been tested against multiple attack scenarios, including:

- Invalid and replayed shot proofs.
- Wrong-player answers.
- Duplicate shots and out-of-turn shots.
- Malformed shot and answer messages.
- Simultaneous answer submissions.
- Invalid board commitments.
- Tampered board and salt reveals.
- Unauthorized board reveals.
- Revoked-key login attempts.
- Banlist persistence across server restarts.

The regression test suites for joining, disconnects, commitments, shooting, answers, reveals, and banlist behavior have passed.

These tests provide evidence that the tested scenarios are handled correctly; they do not establish that the entire application is free from vulnerabilities.