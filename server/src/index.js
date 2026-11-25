import express from 'express';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { verify as verifySchnorr } from '../../shared/schnorr.js';
import { verifyShot, verifySetup } from './verify.js';

const PORT = process.env.PORT || 8080;
const NONCE_TTL_MS = 60_000;

const nonces = new Map();     // nonce -> expiry (single use)
const banned = new Set();     // revoked public keys (caught cheating)
const rooms = new Map();      // roomId -> { players: [ws, ws], roots: {}, turn: 0 }

const app = express();
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', process.env.CLIENT_ORIGIN || '*');
  next();
});
app.get('/health', (_req, res) => res.json({ ok: true }));
app.get('/api/nonce', (_req, res) => {
  const nonce = randomBytes(16).toString('hex');
  nonces.set(nonce, Date.now() + NONCE_TTL_MS);
  res.json({ nonce });
});

const server = createServer(app);
const wss = new WebSocketServer({ server });

function consumeNonce(nonce) {
  const exp = nonces.get(nonce);
  nonces.delete(nonce); // single use, even on failure
  return exp !== undefined && exp > Date.now();
}

const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));

wss.on('connection', (ws) => {
  ws.pk = null;

  ws.on('message', async (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return send(ws, { type: 'error', reason: 'bad json' }); }

    if (m.type === 'login') {
      if (banned.has(m.pk)) return send(ws, { type: 'login', ok: false, reason: 'revoked key' });
      if (!consumeNonce(m.nonce)) return send(ws, { type: 'login', ok: false, reason: 'bad nonce' });
      const ok = verifySchnorr(m.pk, m.nonce, m.proof);
      if (ok) ws.pk = m.pk;
      return send(ws, { type: 'login', ok });
    }

    if (!ws.pk) return send(ws, { type: 'error', reason: 'login first' });

    // TODO join: pair two logged-in players into a room.
    // TODO root: verifySetup(m.proof, [m.root]); store root; forward to opponent.
    // TODO shoot: check it is the opponent's turn; forward to the target player.
    // TODO answer: verifyShot(m.proof, [root, cell, turn, gameId, answer]);
    //   check turn matches expected turn (blocks replay); on failure ban ws.pk and notify both.
    // TODO reveal: loser sends board + salts; players verify against the stored root.
    void rooms; void verifyShot; void verifySetup;
  });
});

server.listen(PORT, () => console.log(`server on :${PORT}`));
