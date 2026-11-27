
# ZK-Battleship — Data Flow Diagram (DFD)

## Level 1: System Data Flow

```mermaid
flowchart TB
    A["Player A Browser"]
    B["Player B Browser"]

    subgraph CLIENTS["Untrusted Client Environment"]
        A
        B
        WA["Wallet A<br/>Private key encrypted in IndexedDB"]
        WB["Wallet B<br/>Private key encrypted in IndexedDB"]
        BA["Board A + Salts A<br/>Stored locally"]
        BB["Board B + Salts B<br/>Stored locally"]
        PA["Proof Generation A<br/>Groth16 + Poseidon"]
        PB["Proof Generation B<br/>Groth16 + Poseidon"]
    end

    subgraph NETWORK["Network Boundary"]
        N["HTTP / WebSocket<br/>Communication"]
    end

    subgraph SERVER["Server Trust Boundary"]
        S["Express + WebSocket Server"]
        AUTH["Schnorr Authentication"]
        V["Groth16 Proof Verification"]
        G["Game State Management<br/>Turns, shots, answers, reveals"]
    end

    subgraph STORAGE["Persistent Server Storage"]
        DB[("SQLite Database<br/>Rooms, roots, turns,<br/>game logs, banlist")]
    end

    A -->|"Login request"| N
    B -->|"Login request"| N
    N -->|"Nonce request / response"| S
    N -->|"Public key + Schnorr proof"| AUTH
    AUTH -->|"Authentication result"| S

    WA -->|"Private key for signing"| A
    WB -->|"Private key for signing"| B

    A -->|"Board setup"| BA
    B -->|"Board setup"| BB

    BA -->|"Board and salts"| PA
    BB -->|"Board and salts"| PB

    PA -->|"Commitment root + setup proof"| N
    PB -->|"Commitment root + setup proof"| N
    N -->|"Roots and setup proofs"| V
    V -->|"Verified commitments"| G

    A -->|"Room join / shot cell"| N
    B -->|"Room join / shot cell"| N
    N -->|"Game messages"| G

    G -->|"Incoming shot information"| N
    N -->|"Shot notification"| B

    BB -->|"Private board data"| PB
    PB -->|"Answer + shot proof"| N
    N -->|"Answer and proof"| V
    V -->|"Verified answer"| G
    G -->|"Verified result"| N
    N -->|"Answer result"| A

    G <-->|"Room, root, turn and game records"| DB

    A -->|"Board + salts after game over"| N
    B -->|"Board + salts after game over"| N
    N -->|"Reveal data"| V
    V -->|"Recomputed root matches commitment?"| G
    G -->|"Reveal status and final results"| N
    N -->|"Final game results"| A
    N -->|"Final game results"| B

    classDef browser fill:#e8f0fe,stroke:#4285f4,color:#174ea6
    classDef process fill:#e8f5e9,stroke:#388e3c,color:#1b5e20
    classDef storage fill:#fff3e0,stroke:#ef6c00,color:#8a3d00
    classDef network fill:#f3e5f5,stroke:#8e24aa,color:#4a148c

    class A,B,WA,WB,BA,BB browser
    class PA,PB,AUTH,V,G,S process
    class DB storage
    class N network
```

## Data Flow Description

| Data | Source | Destination | Purpose |
|---|---|---|---|
| Nonce | Server | Browser | Fresh authentication challenge |
| Public key and Schnorr proof | Browser | Server | Player authentication |
| Private key | Encrypted browser wallet | Browser | Schnorr signing; never sent to server |
| Board and salts | Browser | Local proof generation | Generate commitments and proofs |
| Merkle root and setup proof | Browser | Server | Commit to and prove board validity |
| Shot cell | Attacking player | Server | Request a shot |
| Answer and Groth16 proof | Defending player | Server | Prove the shot result |
| Verified answer | Server | Attacking player | Communicate hit or miss |
| Board and salts | Both browsers | Server after game over | Verify final board reveals |
| Game records | Server | SQLite | Persist game state and records |

## Security and Trust Boundaries

1. **Client boundary:** Private keys, hidden boards, and salts remain in browser storage during gameplay.
2. **Network boundary:** Authentication messages, commitments, shots, proofs, and game messages travel over HTTP/WebSocket in the current local development setup.
3. **Server boundary:** The server verifies authentication, Groth16 proofs, game rules, and final board reveals.
4. **Storage boundary:** SQLite stores game-related records and the public-key banlist.

The server receives commitments and zero-knowledge proofs rather than the hidden board during normal gameplay. Boards and salts are disclosed only during the final reveal.
