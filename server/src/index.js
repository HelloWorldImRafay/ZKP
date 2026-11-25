
import express from 'express';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { verify as verifySchnorr } from '../../shared/schnorr.js';
import { verifyShot, verifySetup } from './verify.js';

const PORT = process.env.PORT || 8080;
const NONCE_TTL_MS = 60_000;

// BN254 scalar field modulus used by Circom
const FIELD_MODULUS = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;

const nonces = new Map();
const banned = new Set();
const rooms = new Map();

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
  nonces.delete(nonce);
  return exp !== undefined && exp > Date.now();
}

const send = (ws, msg) =>
  ws.readyState === 1 && ws.send(JSON.stringify(msg));

wss.on('connection', (ws) => {
  ws.pk = null;
  ws.roomId = null;

  ws.on('message', async (raw) => {
    let m;

    try {
      m = JSON.parse(raw);
    } catch {
      return send(ws, { type: 'error', reason: 'bad json' });
    }

    // LOGIN
    if (m.type === 'login') {
      if (typeof m.pk !== 'string' || !m.proof) {
        return send(ws, {
          type: 'login',
          ok: false,
          reason: 'invalid login data'
        });
      }

      if (banned.has(m.pk)) {
        return send(ws, {
          type: 'login',
          ok: false,
          reason: 'revoked key'
        });
      }

      if (!consumeNonce(m.nonce)) {
        return send(ws, {
          type: 'login',
          ok: false,
          reason: 'bad nonce'
        });
      }

      const ok = verifySchnorr(m.pk, m.nonce, m.proof);

      if (ok) {
        ws.pk = m.pk;
      }

      return send(ws, { type: 'login', ok });
    }

    // ALL OTHER MESSAGES REQUIRE LOGIN
    if (!ws.pk) {
      return send(ws, {
        type: 'error',
        reason: 'login first'
      });
    }

    // JOIN ROOM
    if (m.type === 'join') {
      const roomId =
        typeof m.roomId === 'string' ? m.roomId.trim() : '';

      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(roomId)) {
        return send(ws, {
          type: 'error',
          reason: 'invalid room ID'
        });
      }

      if (ws.roomId) {
        return send(ws, {
          type: 'error',
          reason: 'already in a room'
        });
      }

      let room = rooms.get(roomId);

      if (!room) {
        room = {
          players: [],
          roots: {},
          turn: 0,
          gameId: randomBytes(16).toString('hex'),
          status: 'waiting',
          ready: false
        };

        rooms.set(roomId, room);
      }

      if (room.status !== 'waiting' || room.players.length >= 2) {
        return send(ws, {
          type: 'error',
          reason: 'room is full'
        });
      }

      if (room.players.some(player => player.pk === ws.pk)) {
        return send(ws, {
          type: 'error',
          reason: 'already joined this room'
        });
      }

      room.players.push(ws);
      ws.roomId = roomId;

      // First player waits for the opponent
      if (room.players.length === 1) {
        return send(ws, {
          type: 'room_waiting',
          roomId
        });
      }

      // Second player joins: activate room
      room.status = 'active';

      const playerA = room.players[0];
      const playerB = room.players[1];

      send(playerA, {
        type: 'room_ready',
        roomId,
        gameId: room.gameId,
        playerIndex: 0,
        opponentPk: playerB.pk
      });

      send(playerB, {
        type: 'room_ready',
        roomId,
        gameId: room.gameId,
        playerIndex: 1,
        opponentPk: playerA.pk
      });

      return;
    }

    // SUBMIT BOARD ROOT
    if (m.type === 'root') {
      const room = rooms.get(ws.roomId);

      // Player must belong to an active two-player room
      if (
        !room ||
        room.status !== 'active' ||
        room.players.length !== 2
      ) {
        return send(ws, {
          type: 'error',
          reason: 'not in an active room'
        });
      }

      const playerIndex = room.players.indexOf(ws);

      if (playerIndex === -1) {
        return send(ws, {
          type: 'error',
          reason: 'player not found in room'
        });
      }

      // Validate root and proof structure
      if (
        typeof m.root !== 'string' ||
        !/^(0|[1-9]\d*)$/.test(m.root) ||
        BigInt(m.root) >= FIELD_MODULUS ||
        typeof m.proof !== 'object' ||
        m.proof === null ||
        Array.isArray(m.proof)
      ) {
        return send(ws, {
          type: 'error',
          reason: 'invalid root or proof'
        });
      }

      // Prevent duplicate root submissions
      if (room.roots[playerIndex] !== undefined) {
        return send(ws, {
          type: 'error',
          reason: 'root already submitted'
        });
      }

      // Verify setup proof against the public root
      let valid = false;

      try {
        valid = await verifySetup(m.proof, [m.root]);
      } catch (error) {
        console.error('Setup verification error:', error.message);
      }

      if (!valid) {
        return send(ws, {
          type: 'root_accepted',
          ok: false,
          reason: 'invalid setup proof'
        });
      }

      // Store verified commitment
      room.roots[playerIndex] = m.root;

      send(ws, {
        type: 'root_accepted',
        ok: true,
        root: m.root
      });

      // Notify opponent
      const opponent = room.players[1 - playerIndex];

      send(opponent, {
        type: 'opponent_root',
        root: m.root
      });

      // Start game after both roots are verified
      if (
        room.roots[0] !== undefined &&
        room.roots[1] !== undefined
      ) {
        room.ready = true;

        for (const player of room.players) {
          send(player, {
            type: 'game_start',
            gameId: room.gameId,
            roots: [room.roots[0], room.roots[1]]
          });
        }
      }

      return;
    }

    // TODO shoot: forward shot to the defending player.
    // TODO answer: verify shot proof and prevent replay.
    // TODO reveal: relay board and salts for final verification.

    return send(ws, {
      type: 'error',
      reason: 'unknown message type'
    });
  });

  // DISCONNECT CLEANUP
  ws.on('close', () => {
    if (!ws.roomId) return;

    const roomId = ws.roomId;
    const room = rooms.get(roomId);

    if (!room) return;

    // Remove disconnected player
    room.players = room.players.filter(player => player !== ws);
    ws.roomId = null;

    // Delete room if it was still waiting
    if (room.status === 'waiting') {
      rooms.delete(roomId);
      return;
    }

    // Active game becomes abandoned
    if (room.status === 'active') {
      room.status = 'abandoned';

      // Notify remaining player
      for (const player of room.players) {
        send(player, {
          type: 'opponent_disconnected',
          roomId,
          reason: 'opponent disconnected'
        });
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`server on :${PORT}`);
});

