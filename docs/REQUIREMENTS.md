# CS-3002 Requirements vs. ZK-Battleship

Source: Project Overview & Deliverables (PDF). Status: ✅ covered by plan, 🔨 must be built, ⚠️ action needed outside code.

## Team and logistics

| # | Requirement from brief | Our answer | Status |
|---|---|---|---|
| 1 | Group of exactly 3 | Roles A/B/C (see PLAN.md). Put all 3 names in README | ⚠️ confirm the 3rd member |
| 2 | Topic picked first-come on the Topic Selection Sheet; no two groups in a section share a topic | Topic 8, Zero-Knowledge Proofs. Check your section's row is yours | ⚠️ do now |
| 3 | Never overwrite another group's row (-2 marks) | Only edit your own row | ⚠️ |
| 4 | Topic brief lists "age-verification" as the application scenario | We use a different scenario (ZK-Battleship). Same statement-without-revealing idea | ⚠️ message your teacher/TA to confirm a different scenario is OK |

## 1. Cryptographic core

| Requirement | Our answer | Where | Status |
|---|---|---|---|
| Correct implementation of assigned algorithm (Schnorr ID **or** simplified zk-SNARK circuit) | We do **both**: Schnorr ID for login, Groth16 circuits for shot answers and board setup | `shared/schnorr.js`, `circuits/` | 🔨 |
| Use peer-reviewed libraries, no custom primitives | @noble/curves, @noble/hashes, circom, circomlib (Poseidon), snarkjs | package.json files | ✅ |
| Key lifecycle: generation, distribution, storage, revocation | Gen: browser CSPRNG. Distribution: pubkey registered at login. Storage: browser only (IndexedDB), never sent. Revocation: server banlist of pubkeys caught cheating, fresh key per session. Groth16 setup files documented | `docs/KEY_LIFECYCLE.md` (write in step 9) | 🔨 |
| Explicit threat model | Malicious opponent, honest-but-curious server, network attacker | `docs/THREAT_MODEL.md` | 🔨 started |

## 2. System architecture

| Requirement | Our answer | Where | Status |
|---|---|---|---|
| Modular design (client, backend, untrusted server, adversary module) | client / server / circuits / shared / attack panel | repo layout | ✅ |
| DFD / sequence diagrams (plaintext → ciphertext across boundaries) | Mermaid sequence + DFD | `docs/diagrams/` | 🔨 sequence started |
| Secure integration: no side channels, bad padding, weak RNG | CSPRNG only for salts/keys, fixed-size circuits so hit and miss take the same proving time, constant-time-ish comparisons, timing test in attack lab | `docs/SECURITY_ANALYSIS.md` | 🔨 |

## 3. Full-stack app

| Requirement | Our answer | Where | Status |
|---|---|---|---|
| Functional end-to-end prototype | Two players play a full game in the browser | whole project | 🔨 |
| Responsive modern UI that makes crypto visible | Next.js + "what the server sees" panel | `client/` | 🔨 |
| Tooltips / guided walkthrough for first-time users | Step-by-step tour (driver.js or custom) + tooltips on every crypto step | `client/` | 🔨 |
| Backend and storage: API, secure sessions, persistence | Express + ws, nonce-based Schnorr login, session tokens, SQLite for rooms and game log | `server/` | 🔨 |

## 4. Deployment and source control

| Requirement | Our answer | Status |
|---|---|---|
| GitHub repo, clean commit history, README | Conventional commits, one feature per commit, README with setup + architecture | 🔨 |
| Live free hosting | Vercel (client), Render (server, WebSocket). Render free tier sleeps, so wake it before the demo | 🔨 |
| REST/WebSocket endpoints | REST: `/health`, `/api/nonce`. WS: login, join, root, shoot, answer, reveal | 🔨 |

## 5. Security evaluation

| Requirement | Our answer | Status |
|---|---|---|
| Attack surface mapping | Table in `SECURITY_ANALYSIS.md` | 🔨 |
| Simulated attacks with mitigations | Attack panel: lie about hit, move board, replay answer, illegal board, forged Schnorr login, timing | 🔨 |
| Security vs usability trade-offs | Benchmarks: proof time, proof size, verify time vs board size (4x4, 6x6, 8x8) | 🔨 |

## 6. Documentation and presentation

| Requirement | Our answer | Status |
|---|---|---|
| Update Topic Selection Sheet with repo + hosted URL (no GCR submission) | Do it right after first deploy, re-check before demo | ⚠️ |
| Technical documentation PDF, uploaded to GitHub with code | Architecture, threat model, library choices, hurdles, security analysis → `docs/report.pdf` | 🔨 |
| Presentation PPTX/PDF, no reading from slides | Visual, few words, demo-led | 🔨 |
| Live flawless demo with real inputs | 4x4 board, classmate plays live, pre-warmed server, a recorded backup video | 🔨 |
| Peer interrogation: ask targeted questions to the next group | Prepare 3 technical questions per likely topic while others present | ⚠️ |

## Gaps to remember

1. Confirm the scenario change with your teacher (row 4). Fallback if refused: add an age-gate lobby using the same circuit pattern (a range check on a committed birth year).
2. Report PDF and slides are separate deliverables with real time cost. Block time for them.
3. Render free tier cold starts can break a live demo. Keep a local copy running too.
