# Security Analysis

## 1. Purpose and Scope

This document evaluates the security mechanisms implemented in the ZK-Battleship project.

The project combines Schnorr authentication, Groth16 zero-knowledge proofs, Poseidon hashing, Merkle commitments, encrypted browser storage, and server-side game validation.

The purpose of this analysis is to:

- Explain how the implemented security mechanisms protect the game.
- Evaluate server-side validation and enforcement mechanisms.
- Assess the protection of private keys and board information.
- Document security tests and their results.
- Identify implementation limitations and recommend improvements.

This analysis is based on the current implementation, its documented architecture, and the security regression tests performed during development.

It does not claim that the application is completely secure or that passing tests proves the absence of vulnerabilities.

## 2. Security Architecture and Assumptions

ZK-Battleship uses multiple security mechanisms to protect player authentication, board commitments, and shot answers.

### 2.1 Schnorr Authentication

Players authenticate using a Schnorr identification protocol over the secp256k1 elliptic curve.

The server generates a random, single-use nonce. The client uses its private key to generate a proof bound to the authentication challenge.

The server verifies the proof against the player's public key.

This prevents an attacker from successfully authenticating merely by knowing another player's public key.

### 2.2 Merkle Commitments

Each player commits to a private 4×4 board using a Poseidon-based Merkle tree.

The board contains 16 cells, and each cell is represented by a binary value.

The Merkle root is submitted to the server as a commitment to the board.

During gameplay, the player proves the result of a targeted cell without submitting the complete private board.

### 2.3 Groth16 Zero-Knowledge Proofs

Groth16 proofs are used for two main operations:

- **Setup proof:** Demonstrates that the committed board contains valid binary cells and exactly five ship cells, and that its Merkle root matches the submitted commitment.
- **Shot-answer proof:** Demonstrates that a hit or miss answer is consistent with the committed board and the targeted cell.

The server verifies these proofs using the corresponding verification keys.

### 2.4 Security Assumptions

The security of the implementation depends on:

- Correct implementation of the Schnorr and Groth16 protocols.
- Secure handling of cryptographic private keys.
- Correct Poseidon and Merkle tree calculations.
- Secure random-number generation.
- Correct server-side enforcement of game state and turn order.
- Integrity of the browser environment and cryptographic dependencies.
- A trustworthy Groth16 trusted setup for production use.

## 3. Cryptographic Security Analysis

### 3.1 Schnorr Authentication

Schnorr authentication ensures that a player can demonstrate possession of a private key without transmitting that private key to the server.

The server's single-use nonce helps prevent replay attacks.

The implementation was tested for:

- Successful authentication with the correct private key.
- Rejection of an incorrect nonce.
- Rejection of an incorrect public key.
- Compatibility between the client and server Schnorr implementations.

The client uses `@noble/curves` version 2.4.0, while the server uses version 1.9.7. Cross-version proof verification was tested successfully in both directions.

### 3.2 Poseidon Hashing and Merkle Commitments

Poseidon hashing is used to construct the Merkle tree representing the private board.

The Merkle root acts as a commitment: changing a board cell or its corresponding salt changes the resulting root.

During the final reveal, the server recomputes the Merkle root from the submitted board and salts and compares it with the original commitment.

This provides a way to detect changes to the committed board.

### 3.3 Groth16 Proof Verification

Groth16 allows a player to prove that a shot answer is correct without revealing the entire board.

The setup circuit checks:

- The board contains exactly 16 cells.
- Every cell is either 0 or 1.
- Exactly five cells contain ships.
- The Merkle root matches the private board and salts.

The shot circuit verifies the answer against the committed board using a Merkle authentication path.

The server checks the proof against the public signals, including the root, cell, turn, game identifier, and answer.

The implementation rejects invalid proofs and tampered public inputs.

### 3.4 Trusted Setup Consideration

The current development environment uses a locally generated Powers of Tau ceremony.

This setup is suitable for development and testing but is not a production-grade trusted setup.

A production deployment requires an appropriately conducted and independently verifiable trusted setup ceremony.

## 4. Server-Side Security Analysis

The server performs important validation independently of the browser client.

### 4.1 Authentication and Authorization

- Players must complete Schnorr authentication before joining a room.
- The server associates an authenticated WebSocket connection with its public key.
- A persistent SQLite banlist prevents revoked public keys from logging in.
- Players must belong to a ready two-player room to perform game actions.

### 4.2 Turn and Shot Validation

The server checks:

- Whether the game is active.
- Whether the player is allowed to shoot.
- Whether the targeted cell is within the board range.
- Whether the cell has already been targeted.
- Whether another shot is still pending.
- Whether the answer is submitted by the correct defender.

These checks prevent common game-state manipulation attempts.

### 4.3 Proof Verification and Concurrency

The server verifies Groth16 proofs before accepting shot answers.

A verification lock prevents multiple simultaneous answer submissions from processing the same pending shot.

A similar lock protects setup-proof verification against concurrent duplicate submissions.

### 4.4 Reveal Validation

The server only accepts board reveals after the game ends.

It checks:

- The player belongs to the relevant ready two-player game.
- The reveal contains exactly 16 ship values and 16 salts.
- Every ship value is binary.
- Exactly five ship cells are present.
- The salts are valid field elements.
- The recomputed Merkle root matches the committed root.

The server publishes the revealed boards after both players have successfully revealed.

## 5. Client-Side and Wallet Security

### 5.1 Encrypted Wallet Storage

The wallet private key is stored in browser IndexedDB in encrypted form.

The implementation uses:

- PBKDF2 with SHA-256 and 310,000 iterations for password-based key derivation.
- A 16-byte random salt.
- AES-256-GCM for encryption.
- A 12-byte initialization vector.

The private key is decrypted only when the user unlocks the wallet.

After decryption, the client derives the public key from the private key and checks that it matches the stored public key.

### 5.2 Wallet Locking

The Lock Wallet feature clears wallet-related application state, including the private-key reference and password state.

The encrypted wallet and saved private board remain in IndexedDB.

The user must unlock the wallet again to access it.

This reduces the time that the wallet remains accessible through the application's active state, but JavaScript memory clearing does not guarantee secure physical erasure of sensitive data.

### 5.3 Private Board Storage

The private board and salts are stored separately from the wallet using encrypted browser storage.

The application reconstructs the Merkle tree when loading the saved board and checks that its root matches the stored root.

This helps detect corrupted or inconsistent saved board data.

## 6. Security Testing and Results

Security testing was performed through automated regression tests and browser-based tests.

### 6.1 Server Regression Tests

The following test suites were executed successfully:

| Test Suite | Purpose | Result |
|---|---|---|
| `test-join.js` | Player authentication and room joining | PASS |
| `test-disconnect.js` | Disconnect handling and room cleanup | PASS |
| `test-root.js` | Board commitment and setup proof validation | PASS |
| `test-shoot.js` | Shot validation and game rules | PASS |
| `test-answer.js` | Answer proof verification and attack scenarios | PASS |
| `test-reveal.js` | Final board reveal validation | PASS |
| `test-banlist.js` | Revoked-key login rejection | PASS |
| `test-banlist-persistence.js` | Banlist persistence across server restarts | PASS |

### 6.2 Answer and Gameplay Attack Tests

The answer test suite included the following scenarios:

- Duplicate shot submission.
- Out-of-turn shooting.
- Wrong-player answer submission.
- Incorrect answer with a valid proof for a different answer.
- Replay of an already accepted proof.
- Replay of an old proof during a later turn.
- Shooting an already targeted cell.
- Simultaneous answer submissions.
- Invalid answer values.
- Missing, negative, out-of-range, non-numeric, and null cell values.
- Missing or malformed proof structures.

All tested scenarios were rejected or handled as expected.

### 6.3 Reveal Attack Tests

The reveal test suite included:

- Attempting to reveal before the game ends.
- Revealing a modified board.
- Revealing incorrect salts.
- Attempting to reveal another player's board from an unauthorized account.
- Valid board reveals by both players.
- Publishing both boards after successful reveals.

All tested scenarios passed.

### 6.4 Wallet Tests

The browser-based wallet tests verified:

- Wallet creation.
- Wallet existence checking.
- Public key retrieval.
- Successful unlocking with the correct password.
- Rejection of an incorrect password.
- Wallet deletion.
- Consistency between the decrypted private key and public key.

All browser wallet tests passed.

### 6.5 Manual Integration Testing

The application was tested using two separate browser sessions.

The tests covered:

- Creating separate player wallets.
- Authenticating both players.
- Joining the same room.
- Submitting board commitments.
- Starting the game after both setup proofs were accepted.
- Taking turns and generating shot-answer proofs.
- Preventing duplicate shots.
- Ending the game after five verified hits.
- Revealing both private boards successfully.

The tested end-to-end gameplay and reveal flow completed successfully.

## 7. Known Limitations and Recommendations

Although the implemented security mechanisms passed the tested scenarios, several limitations remain.

| Limitation | Recommendation |
|---|---|
| Ship geometry is not enforced by the setup circuit. | Add constraints for the intended 3-cell and 2-cell contiguous ships. |
| Development trusted setup is not production-grade. | Conduct a properly documented and independently verifiable trusted setup ceremony. |
| Separate session-token exchange is not implemented. | Review and implement the session mechanism specified in the requirements. |
| Local development uses HTTP and WS. | Use HTTPS and WSS for production deployment. |
| Rate limiting and comprehensive DoS protection are not established. | Add connection limits, request throttling, and resource controls. |
| Wallet security depends on password strength. | Encourage strong passwords and consider a memory-hard KDF such as Argon2id. |
| JavaScript memory cannot be guaranteed to be securely erased. | Minimize the lifetime of sensitive values and reduce their exposure. |
| Active game sessions are not recovered after server restart. | Consider persistent session recovery if required by the deployment. |
| Browser compromise can expose local secrets. | Apply strict browser security controls, dependency auditing, and a strong Content Security Policy. |

## 8. Overall Security Assessment

ZK-Battleship demonstrates how zero-knowledge proofs and cryptographic commitments can be applied to a multiplayer game.

Schnorr authentication provides proof of private-key possession, while Poseidon Merkle commitments bind players to their original boards.

Groth16 proofs allow the server to verify shot answers without receiving the complete private board during gameplay.

Server-side validation enforces player authorization, turn order, duplicate-shot prevention, proof verification, and final board-reveal integrity.

The automated regression tests, wallet tests, and two-player browser testing provide evidence that the implemented mechanisms work for the scenarios tested.

However, the project still has limitations involving ship geometry, trusted setup, production transport security, session management, and denial-of-service protection.

Therefore, the implementation should be considered a tested academic prototype rather than a production-ready secure gaming system.
