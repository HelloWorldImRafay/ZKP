
# ZK-Battleship — System Sequence Diagram

```mermaid
sequenceDiagram
    autonumber

    participant A as Player A Browser
    participant S as Express/WebSocket Server
    participant B as Player B Browser

    Note over A,B: Authentication

    A->>S: GET /api/nonce
    S-->>A: nonce
    A->>S: login(pkA, Schnorr proof)
    S->>S: Verify Schnorr proof
    S-->>A: Authentication successful

    B->>S: GET /api/nonce
    S-->>B: nonce
    B->>S: login(pkB, Schnorr proof)
    S->>S: Verify Schnorr proof
    S-->>B: Authentication successful

    Note over A,B: Room Setup

    A->>S: join(roomId)
    S-->>A: Waiting for opponent
    B->>S: join(roomId)
    S-->>A: Opponent joined
    S-->>B: Room ready

    Note over A,B: Board Commitment

    A->>A: Generate board and salts
    A->>A: Build Poseidon Merkle tree
    A->>A: Generate setup proof
    A->>S: rootA + setup proof
    S->>S: Verify setup proof
    S-->>B: Player A commitment accepted

    B->>B: Generate board and salts
    B->>B: Build Poseidon Merkle tree
    B->>B: Generate setup proof
    B->>S: rootB + setup proof
    S->>S: Verify setup proof
    S-->>A: Player B commitment accepted

    Note over A,B: Gameplay

    loop Until five successful hits
        A->>S: shoot(cell)
        S->>S: Check turn, cell and duplicate shot
        S-->>B: incoming_shot(cell, turn)

        B->>B: Generate shot proof
        Note over B: Public inputs: root, cell, turn, gameId, answer

        B->>S: answer + Groth16 proof
        S->>S: Verify proof and game state
        S-->>A: Verified answer
        S-->>B: Answer accepted
    end

    Note over A,B: Game Over

    S-->>A: game_over(winner)
    S-->>B: game_over(winner)

    A->>S: reveal(shipsA, saltsA)
    S->>S: Recompute Merkle root A
    S->>S: Compare with committed rootA

    B->>S: reveal(shipsB, saltsB)
    S->>S: Recompute Merkle root B
    S->>S: Compare with committed rootB

    S-->>A: Reveal verification status
    S-->>B: Reveal verification status

    S-->>A: Game complete + revealed boards
    S-->>B: Game complete + revealed boards
```
