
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
          currentPlayer: 0,
          shots: [new Set(), new Set()],
          pendingShot: null,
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
        m.root.length > 80 ||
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

      // Recheck room after asynchronous verification
      if (
        room.status !== 'active' ||
        !room.players.includes(ws)
      ) {
        return;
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

    // SHOOT: attacker targets a cell on the opponent's board
    if (m.type === 'shoot') {
      const room = rooms.get(ws.roomId);

      if (
        !room ||
        room.status !== 'active' ||
        !room.ready ||
        room.players.length !== 2
      ) {
        return send(ws, {
          type: 'error',
          reason: 'game is not ready'
        });
      }

      const playerIndex = room.players.indexOf(ws);

      if (playerIndex === -1) {
        return send(ws, {
          type: 'error',
          reason: 'player not found'
        });
      }

      // Only the current player can shoot
      if (playerIndex !== room.currentPlayer) {
        return send(ws, {
          type: 'error',
          reason: 'not your turn'
        });
      }

      // Validate target cell: 4x4 board has cells 0-15
      if (
        !Number.isInteger(m.cell) ||
        m.cell < 0 ||
        m.cell >= 16
      ) {
        return send(ws, {
          type: 'error',
          reason: 'invalid cell'
        });
      }

      // Prevent another shot while one is pending
      if (room.pendingShot !== null) {
        return send(ws, {
          type: 'error',
          reason: 'previous shot is still pending'
        });
      }

      // Prevent repeated shots by this player
      if (room.shots[playerIndex].has(m.cell)) {
        return send(ws, {
          type: 'error',
          reason: 'cell already targeted'
        });
      }

      const defenderIndex = 1 - playerIndex;

      // Both players must have verified board commitments
      if (
        room.roots[playerIndex] === undefined ||
        room.roots[defenderIndex] === undefined
      ) {
        return send(ws, {
          type: 'error',
          reason: 'both board roots must be verified'
        });
      }

      const nextTurn = room.turn + 1;

      // Store shot while waiting for defender's proof
      room.pendingShot = {
        attackerIndex: playerIndex,
        defenderIndex,
        cell: m.cell,
        turn: nextTurn,
        gameId: room.gameId,
        verifying: false
      };

      // Forward shot to the defender
      send(room.players[defenderIndex], {
        type: 'incoming_shot',
        cell: m.cell,
        turn: nextTurn,
        gameId: room.gameId
      });

      // Confirm to the attacker
      return send(ws, {
        type: 'shot_sent',
        cell: m.cell,
        turn: nextTurn
      });
    }

    // ANSWER: defender submits a Groth16 proof
    if (m.type === 'answer') {
      const room = rooms.get(ws.roomId);

      if (
        !room ||
        room.status !== 'active' ||
        !room.ready ||
        room.players.length !== 2
      ) {
        return send(ws, {
          type: 'error',
          reason: 'game is not ready'
        });
      }

      const defenderIndex = room.players.indexOf(ws);

      if (defenderIndex === -1) {
        return send(ws, {
          type: 'error',
          reason: 'player not found'
        });
      }

      const pending = room.pendingShot;

      if (!pending) {
        return send(ws, {
          type: 'error',
          reason: 'no pending shot'
        });
      }

      // Only the targeted defender may answer
      if (defenderIndex !== pending.defenderIndex) {
        return send(ws, {
          type: 'error',
          reason: 'you are not the defender'
        });
      }

      // Prevent concurrent answer verification
      if (pending.verifying) {
        return send(ws, {
          type: 'error',
          reason: 'answer verification already in progress'
        });
      }

      // The answer must be a string: "0" or "1"
      if (m.answer !== '0' && m.answer !== '1') {
        return send(ws, {
          type: 'error',
          reason: 'answer must be 0 or 1'
        });
      }

      // Validate proof structure
      if (
        typeof m.proof !== 'object' ||
        m.proof === null ||
        Array.isArray(m.proof)
      ) {
        return send(ws, {
          type: 'error',
          reason: 'invalid proof structure'
        });
      }

      const defenderRoot = room.roots[defenderIndex];

      if (defenderRoot === undefined) {
        return send(ws, {
          type: 'error',
          reason: 'defender root not found'
        });
      }

      // Convert hexadecimal game ID to a decimal field value
      const gameIdForCircuit =
        BigInt('0x' + pending.gameId).toString();

      // Build public signals from trusted server-side state
      // Order: root, cell, turn, gameId, answer
      const publicSignals = [
        defenderRoot,
        String(pending.cell),
        String(pending.turn),
        gameIdForCircuit,
        m.answer
      ];

      // Lock pending shot during asynchronous verification
      pending.verifying = true;

      let valid = false;

      try {
        valid = await verifyShot(m.proof, publicSignals);
      } catch (error) {
        console.error('Shot verification error:', error.message);
      }

      // Recheck the game and pending shot after verification
      if (
        room.status !== 'active' ||
        !room.players.includes(ws) ||
        room.pendingShot !== pending
      ) {
        return;
      }

      if (!valid) {
        pending.verifying = false;

        return send(ws, {
          type: 'answer_accepted',
          ok: false,
          reason: 'invalid shot proof'
        });
      }

      // Record the verified shot
      room.shots[pending.attackerIndex].add(pending.cell);

      // Advance the turn
      room.turn = pending.turn;
      room.currentPlayer = pending.defenderIndex;

      // Clear pending shot
      room.pendingShot = null;

      // Notify attacker of the verified hit/miss
      send(room.players[pending.attackerIndex], {
        type: 'shot_result',
        cell: pending.cell,
        answer: Number(m.answer),
        turn: pending.turn
      });

      // Confirm successful verification to defender
      send(ws, {
        type: 'answer_accepted',
        ok: true,
        turn: pending.turn
      });

      // Notify both players of the next turn
      for (let i = 0; i < room.players.length; i++) {
        send(room.players[i], {
          type: 'turn_update',
          currentPlayer: room.currentPlayer,
          turn: room.turn + 1
        });
      }

      return;
    }

    // REVEAL WILL BE IMPLEMENTED NEXT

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

    room.players = room.players.filter(player => player !== ws);
    ws.roomId = null;

    if (room.status === 'waiting') {
      rooms.delete(roomId);
      return;
    }

    if (room.status === 'active') {
      room.status = 'abandoned';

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
