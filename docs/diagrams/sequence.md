# Sequence diagram

```mermaid
sequenceDiagram
    participant A as Player A (browser)
    participant S as Server
    participant B as Player B (browser)

    A->>S: GET /api/nonce
    S-->>A: nonce
    A->>S: login(pkA, Schnorr proof over nonce)
    S-->>A: ok

    Note over A: places ships, builds Poseidon Merkle tree, keeps board + salts
    A->>S: root_A + setup proof (ship count is legal)
    S->>S: verify setup proof
    S-->>B: root_A
    Note over B: same steps for B

    loop each turn n
        A->>S: shoot(cell)
        S-->>B: shoot(cell, turn n)
        Note over B: proof: leaf at cell under root_B = answer
        B->>S: answer + proof (public: root, cell, turn, gameId, answer)
        S->>S: verify proof, check turn n
        S-->>A: answer + proof
        Note over A: verifies proof locally too
    end

    B->>S: reveal board + salts (game over)
    S-->>A: board + salts
    Note over A: recomputes root, compares to root_B
```
