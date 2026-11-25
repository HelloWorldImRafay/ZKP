# Build plan (deadline: tonight 12:00 am, about 22 hours from 01:40)

Roles: **A** = crypto/circuits, **B** = backend/deploy, **C** = frontend/docs/slides.
If you are working alone, follow the numbered order; roles just show what can be parallel.

## Phase 0: setup (about 1 h)
1. Install tools: Node 20+, Rust, circom (`cargo install` or prebuilt binary), `snarkjs`.
2. `git init`, push to GitHub, add the other 2 members.
3. Check the Topic Selection Sheet row for topic 8 is yours.
4. Message your teacher about the scenario (see REQUIREMENTS.md row 4).

## Phase 1: crypto core (A, about 4 h)
5. `cd circuits && npm install && ./build.sh` compiles `shot.circom` and `setup.circom` and runs the Groth16 setup.
6. Write a Node test: build a 16-leaf Poseidon Merkle tree, prove one shot, verify it, then tamper with the answer and confirm verification fails.
7. Check `shared/schnorr.js`: keygen, prove, verify, and a failing case for a wrong nonce.

## Phase 2: server (B, about 4 h, parallel with 1)
8. `cd server && npm install && npm start`. Test `/health`.
9. Finish WS flow: login, join room, publish root, shoot, answer, reveal.
10. Add SQLite persistence (rooms, roots, turns used, banlist, game log).
11. Server-side Groth16 verify of every answer and setup proof (`verify.js`).

## Phase 3: client (C, about 6 h, starts after the message formats in step 9 are agreed)
12. `npx create-next-app client`.
13. Board placement UI, tracking grid, turn indicator.
14. Wallet: keys in IndexedDB, Poseidon tree builder, proof generation with snarkjs in the browser (WASM + zkey served as static files).
15. "What the server sees vs. what I know" panel.
16. Guided walkthrough and tooltips.

## Phase 4: integration (everyone, about 2 h)
17. Two browser windows play a full game on localhost.
18. Fix desyncs (turn counters, reconnects).

## Phase 5: security evaluation (A + C, about 3 h)
19. Attack panel with buttons: lie about hit, move board after commit, replay answer, illegal board, forged Schnorr login.
20. Benchmark script for board sizes 4x4, 6x6, 8x8: proof time, proof size, verify time. For 8x8 rebuild with `PTAU_POWER=16`.
21. Write down the results as a table.

## Phase 6: deploy (B, about 1.5 h)
22. Server on Render, client on Vercel, set the server URL as an env var.
23. Test with two different devices. Put repo + live URL in the Topic Selection Sheet.

## Phase 7: documents (C leads, A/B contribute, about 4 h)
24. `docs/THREAT_MODEL.md`, `docs/KEY_LIFECYCLE.md`, `docs/SECURITY_ANALYSIS.md`, diagrams.
25. Export report to `docs/report.pdf`, commit it.
26. Slides (PPTX/PDF): problem, idea, flow, live demo, attacks, benchmarks, trade-offs. Few words per slide.

## Phase 8: rehearsal (last 2 h)
27. Run the demo twice start to finish with a real second player.
28. Record a backup demo video.
29. Prepare answers for likely questions: why Groth16 and its trusted setup, why Poseidon, what the server learns, what if both players collude with the server.
30. Prepare questions for the group presenting after you.

## Stretch (only if everything above is done)
- Ship-shape proof in `setup.circom` (adjacency), not just ship count.
- Age-gate lobby as the teacher's original scenario.
- Spectator mode.
