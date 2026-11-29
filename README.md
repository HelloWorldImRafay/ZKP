# ZK-Battleship

**A privacy-preserving, multiplayer Battleship game powered by Zero-Knowledge Proofs.**

ZK-Battleship allows two players to compete in Battleship without revealing their ship locations during gameplay. Players commit to their hidden boards using Poseidon-based Merkle trees. When a shot is made, the defending player generates a Groth16 zero-knowledge proof to demonstrate that the reported hit or miss is consistent with their committed board.

The server verifies cryptographic proofs and enforces the game rules without needing access to the players' hidden boards.

**Course:** CS-3002 – Information Security  
**Project:** Term Project – Topic 8: Zero-Knowledge Proofs

**Live Application:** https://zkp-tau.vercel.app/

**Backend:** https://zkp-fbwr.onrender.com

## Team

- Abdul Raffay (i24-2008)
- Abdul Hannan Khan (i24-2014)
- Muhummad Hamza Adil (i24-2130)

## Key Features

- Two-player multiplayer Battleship.
- 4×4 game board with 16 cells and exactly 5 ship cells.
- Schnorr-based authentication using secp256k1.
- Poseidon hash-based Merkle commitments.
- Groth16 zero-knowledge proofs for board setup and shot verification.
- Server-side proof verification.
- Turn management and duplicate-shot prevention.
- Encrypted browser wallet and board persistence.
- Final board reveal and verification after the game ends.

## Cryptographic Technologies

| Technology | Purpose |
|---|---|
| Schnorr Signatures | Authenticate players using cryptographic challenge-response |
| secp256k1 | Elliptic curve used for Schnorr authentication |
| Groth16 | Generate and verify zero-knowledge proofs |
| Circom | Define the arithmetic circuits used by the proof system |
| snarkjs | Compile, generate and verify Groth16 proofs |
| Poseidon | Hash function used in Merkle commitments |
| Merkle Trees | Commit to hidden boards while allowing membership verification |

### Zero-Knowledge Circuits

**1. Setup Circuit**

The setup circuit verifies that:

- Board cells contain binary values.
- Exactly five cells contain ships.
- The supplied Merkle root matches the committed board and its private salts.

**2. Shot Circuit**

The shot circuit proves that a reported hit or miss is consistent with the committed board.

Its public inputs include:

- Merkle root
- Target cell
- Turn
- Game ID
- Reported answer

The private board information remains hidden during proof generation.

## How the Game Works

1. Both players authenticate using Schnorr challenge-response.
2. Each player creates a hidden board.
3. The board is committed using a Poseidon-based Merkle tree.
4. Players submit their commitments to the server.
5. Players take turns targeting cells on the opponent's board.
6. The defending player generates a zero-knowledge proof for the hit or miss result.
7. The server verifies the proof and updates the game state.
8. After five verified hits, the game ends and the boards are revealed for final verification.

## System Architecture

The application consists of three main components:

| Component | Technology | Responsibility |
|---|---|---|
| Frontend | Next.js, React, TypeScript | Game interface, wallet, board management and proof generation |
| Backend | Node.js, Express, WebSockets | Authentication, proof verification, matchmaking and game state |
| Database | Neon PostgreSQL / SQLite | Persistent game and player data |

The frontend generates cryptographic proofs locally in the browser. The backend verifies submitted proofs and manages the multiplayer game.

## Technology Stack

**Frontend**
- Next.js
- React
- TypeScript
- Tailwind CSS
- Noble Curves
- IndexedDB

**Backend**
- Node.js
- Express
- WebSockets
- snarkjs
- circomlibjs
- PostgreSQL
- SQLite

**Cryptography**
- Circom
- Groth16
- Poseidon
- Merkle Trees
- Schnorr Authentication
- secp256k1

## Project Structure

```text
ZKP/
├── circuits/
│   ├── setup.circom
│   ├── shot.circom
│   └── build.sh
│
├── shared/
│   └── schnorr.js
│
├── server/
│   ├── src/
│   └── package.json
│
├── client/
│   ├── app/
│   ├── lib/
│   ├── public/
│   │   └── zk/
│   └── package.json
│
└── docs/
    ├── diagrams/
    ├── PLAN.md
    ├── REQUIREMENTS.md
    └── ...
```

## Running Locally

### Prerequisites

- Node.js and npm
- Circom compiler
- Git

### 1. Clone the repository

```bash
git clone https://github.com/HelloWorldImRafay/ZKP.git
cd ZKP
```

### 2. Install and start the backend

```bash
npm install --prefix server
npm start --prefix server
```

The backend runs on port `8080` by default.

Health check:

```text
http://localhost:8080/health
```

### 3. Configure and start the frontend

Create a `.env.local` file inside the `client` directory:

```env
NEXT_PUBLIC_SERVER_HTTP=http://localhost:8080
NEXT_PUBLIC_SERVER_WS=ws://localhost:8080
```

Then run:

```bash
cd client
npm install
npm run dev
```

Open:

```text
http://localhost:3000
```

### 4. Circuit setup

The circuits require Circom and the appropriate dependencies.

```bash
cd circuits
npm install
./build.sh
```

The project also includes the generated proving artifacts used by the frontend under `client/public/zk/`.

## Deployment

The project is deployed using:

| Service | Purpose |
|---|---|
| Vercel | Next.js frontend |
| Render | Node.js backend |
| Neon | PostgreSQL database |

The frontend communicates with the backend using HTTP and secure WebSockets.

## Testing

The project was tested through:

- Setup and shot circuit tests.
- Schnorr signing and verification tests.
- Cross-version Schnorr compatibility tests.
- Browser wallet creation, unlocking and wrong-password rejection.
- Server integration tests covering joining, commitments, shooting, answering, revealing, disconnecting and banlist persistence.
- Two-browser multiplayer gameplay and final board reveal.
- Live deployment testing.

Eight server integration test areas passed during development.

## Security Considerations and Limitations

- Hidden board information and private wallet keys are kept locally during gameplay.
- Merkle commitments bind players to their submitted boards.
- Zero-knowledge proofs allow the server to verify shot answers without receiving the complete hidden board.
- The setup circuit does not enforce the intended ship geometry or contiguity.
- The local Powers of Tau trusted setup was intended for development and is not a production trusted ceremony.
- Session-token exchange and active-game recovery after server restarts are not implemented.
- Rate limiting and comprehensive denial-of-service protections have not been established.
- The project has not undergone an independent security audit.

## Future Improvements

- Enforce complete Battleship ship-placement rules in the setup circuit.
- Conduct a production-grade trusted setup ceremony.
- Implement session recovery and stronger session management.
- Introduce rate limiting and additional abuse protections.
- Conduct formal security auditing and performance benchmarking.

## Conclusion

ZK-Battleship demonstrates how zero-knowledge proofs, cryptographic commitments and Schnorr authentication can be combined to build a multiplayer game in which players can verify game actions without exposing their hidden information during gameplay.
