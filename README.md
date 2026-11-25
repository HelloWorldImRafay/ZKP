# ZK-Battleship

Multiplayer Battleship where cheating is mathematically impossible. Each player commits to a hidden board with a Merkle root, then every hit/miss answer comes with a zero-knowledge proof that it matches that committed board. No referee, no trust.

CS-3002 Information Security term project, topic 8: Zero-Knowledge Proofs.

**Team:** _name 1_, _name 2_, _name 3_
**Live demo:** _add URL_
**Report:** `docs/report.pdf`

## Crypto

| Piece | Library | Purpose |
|---|---|---|
| Schnorr identification (Fiat-Shamir, secp256k1) | @noble/curves, @noble/hashes | Passwordless login |
| Groth16 zk-SNARK | circom, snarkjs | Prove shot answers and board validity |
| Poseidon hash | circomlib | Merkle commitment of the board |

## Layout

```
circuits/   shot.circom, setup.circom, build.sh
shared/     schnorr.js (used by client and server)
server/     Express + WebSocket relay and verifier
client/     Next.js app (create with create-next-app)
docs/       requirements, plan, threat model, diagrams, report
```

## Run locally

```bash
cd circuits && npm install && ./build.sh      # needs circom installed
cd ../server && npm install && npm start      # http://localhost:8080/health
```

## Status

See `docs/PLAN.md` for the build order and `docs/REQUIREMENTS.md` for the rubric checklist.
