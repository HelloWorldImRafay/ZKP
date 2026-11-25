# Threat model (draft)

## Parties
- **Player** (honest or malicious): runs the browser client, holds a secret board.
- **Server**: relays messages, verifies proofs. Honest-but-curious: follows the protocol but would read anything it can.
- **Network attacker**: can observe and replay traffic.

## Trust boundaries
- Secrets (board, salts, Schnorr private key) never leave the player's browser.
- The server and the opponent only see the board root, public signals and proofs.

## Security goals
1. **Soundness of answers:** a player cannot give a hit/miss answer that disagrees with the committed board.
2. **Binding:** a player cannot change the board after publishing the root.
3. **Zero knowledge:** an answer reveals one cell and nothing about the other cells.
4. **Legal board:** the committed board has exactly the allowed number of ship cells.
5. **Freshness:** an answer is valid for one turn in one game only.
6. **Authentication:** only the holder of a private key can log in as that public key.

## Attacks and mitigations

| Attack | Mitigation | Demo button |
|---|---|---|
| Lie about a hit/miss | Proof cannot be built for a false answer | Cheat: lie |
| Change a ship after committing | Root no longer matches | Cheat: move ship |
| Replay an old answer | `turn` and `gameId` are public inputs; server tracks turns | Cheat: replay |
| Commit to an illegal board | Setup proof checks ship count | Cheat: illegal board |
| Replay or forge a Schnorr login | Single-use server nonce bound into the challenge | Cheat: forged login |
| Server learns positions | Only roots and proofs reach the server | "What the server sees" panel |
| Cheater returns under the same key | Pubkey banlist, new key per session | n/a |

## Out of scope
- Collusion between a player and the server.
- Denial of service, browser compromise, and a malicious Groth16 setup (we document the setup instead).
- Traffic analysis: shot coordinates themselves are public by design.
