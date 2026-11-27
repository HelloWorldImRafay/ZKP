
import { buildPoseidon } from 'circomlibjs';
import express from 'express';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { verify as verifySchnorr } from '../../shared/schnorr.js';
import { verifyShot, verifySetup } from './verify.js';
import db from './database/adapter.js';

const PORT = process.env.PORT || 8080;
const NONCE_TTL_MS = 60_000;

const FIELD_MODULUS = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;

const poseidon = await buildPoseidon();
const F = poseidon.F;

const nonces = new Map();
const rooms = new Map();

// DATABASE HELPER FUNCTIONS

export async function revokePublicKey(publicKey, reason = 'Key revoked') {
  await db.prepare(`
    INSERT INTO banlist ("publicKey", reason)
    VALUES (?, ?)
    ON CONFLICT ("publicKey") DO NOTHING
  `).run(publicKey, reason);
}

async function createRoomRecord(roomId, gameId) {
  const result = await db.prepare(`
    INSERT INTO rooms ("roomId", "gameId", status)
    VALUES (?, ?, 'waiting')

    ON CONFLICT ("roomId") DO UPDATE SET
      "gameId" = excluded."gameId",
      status = 'waiting',
      winner = NULL,
      "createdAt" = CURRENT_TIMESTAMP,
      "endedAt" = NULL

    WHERE rooms.status = 'abandoned'
      AND NOT EXISTS (
        SELECT 1 FROM player_roots
        WHERE player_roots."roomId" = rooms."roomId"
      )
      AND NOT EXISTS (
        SELECT 1 FROM turns
        WHERE turns."roomId" = rooms."roomId"
      )
  `).run(roomId, gameId);

  if (result.changes === 0) {
    throw new Error('Room ID cannot be reused');
  }
}

async function updateRoomStatus(roomId, status) {
  await db.prepare(`
    UPDATE rooms
    SET status = ?
    WHERE "roomId" = ?
  `).run(status, roomId);
}

async function savePlayerRoot(roomId, playerIndex, merkleRoot) {
  await db.prepare(`
    INSERT INTO player_roots
      ("roomId", "playerIndex", "merkleRoot", verified)
    VALUES (?, ?, ?, 1)
  `).run(roomId, playerIndex, merkleRoot);
}

async function saveTurn(roomId, turn, attackerIndex, defenderIndex, cell, answer) {
  await db.prepare(`
    INSERT INTO turns
      ("roomId", "turnNumber", "attackerIndex", "defenderIndex", cell, answer, verified)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `).run(
    roomId,
    turn,
    attackerIndex,
    defenderIndex,
    cell,
    Number(answer)
  );
}

async function updateWinner(roomId, winner) {
  await db.prepare(`
    UPDATE rooms
    SET status = 'completed',
        winner = ?,
        "endedAt" = CURRENT_TIMESTAMP
    WHERE "roomId" = ?
  `).run(winner, roomId);
}

async function logGameEvent(roomId, eventType, playerIndex = null, details = null) {
  await db.prepare(`
    INSERT INTO game_logs
      ("roomId", "eventType", "playerIndex", details)
    VALUES (?, ?, ?, ?)
  `).run(roomId, eventType, playerIndex, details);
}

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

// REBUILD MERKLE ROOT FROM REVEALED BOARD
function calculateMerkleRoot(ships, salts) {
  let level = [];

  for (let i = 0; i < 16; i++) {
    const leaf = poseidon([
      BigInt(ships[i]),
      BigInt(salts[i])
    ]);

    level.push(leaf);
  }

  while (level.length > 1) {
    const nextLevel = [];

    for (let i = 0; i < level.length; i += 2) {
      nextLevel.push(
        poseidon([level[i], level[i + 1]])
      );
    }

    level = nextLevel;
  }

  return F.toString(level[0]);
}

wss.on('connection', (ws) => {
  ws.pk = null;
  ws.roomId = null;

  ws.on('message', async (raw) => {
    let m;

    try {
      m = JSON.parse(raw);
    } catch {
      return send(ws, {
        type: 'error',
        reason: 'bad json'
      });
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

      const revokedKey = await db.prepare(`
        SELECT "publicKey"
        FROM banlist
        WHERE "publicKey" = ?
      `).get(m.pk);

      if (revokedKey) {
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

      return send(ws, {
        type: 'login',
        ok
      });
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
          rootVerifying: [false, false],
          turn: 0,
          currentPlayer: 0,
          shots: [new Set(), new Set()],
          hits: [0, 0],
          revealed: [false, false],
          revealedBoards: [null, null],
          gameOver: false,
          winner: null,
          pendingShot: null,
          gameId: randomBytes(16).toString('hex'),
          status: 'waiting',
          ready: false
        };

        rooms.set(roomId, room);

        await createRoomRecord(roomId, room.gameId);
        await logGameEvent(roomId, 'ROOM_CREATED');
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
      const playerIndex = room.players.length - 1;
      await logGameEvent(roomId, 'PLAYER_JOINED', playerIndex);
      ws.roomId = roomId;

      if (room.players.length === 1) {
        return send(ws, {
          type: 'room_waiting',
          roomId
        });
      }

      room.status = 'active';
      await updateRoomStatus(roomId, 'active');
      await logGameEvent(roomId, 'ROOM_STARTED');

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

      // Prevent duplicate submissions and concurrent verification
      if (
        room.roots[playerIndex] !== undefined ||
        room.rootVerifying[playerIndex]
      ) {
        return send(ws, {
          type: 'error',
          reason: 'root already submitted or verification in progress'
        });
      }

      // Lock this player's root verification
      room.rootVerifying[playerIndex] = true;

      let valid = false;

      try {
        valid = await verifySetup(m.proof, [m.root]);
      } catch (error) {
        console.error('Setup verification error:', error.message);
      } finally {
        // Always release the lock
        room.rootVerifying[playerIndex] = false;
      }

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

      room.roots[playerIndex] = m.root;
      await savePlayerRoot(ws.roomId, playerIndex, m.root);
      await logGameEvent(ws.roomId, 'ROOT_VERIFIED', playerIndex);

      send(ws, {
        type: 'root_accepted',
        ok: true,
        root: m.root
      });

      const opponent = room.players[1 - playerIndex];

      send(opponent, {
        type: 'opponent_root',
        root: m.root
      });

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

    // SHOOT
    if (m.type === 'shoot') {
      const room = rooms.get(ws.roomId);

      if (
        !room ||
        room.status !== 'active' ||
        !room.ready ||
        room.gameOver ||
        room.players.length !== 2
      ) {
        return send(ws, {
          type: 'error',
          reason: 'game is not ready or has ended'
        });
      }

      const playerIndex = room.players.indexOf(ws);

      if (playerIndex === -1) {
        return send(ws, {
          type: 'error',
          reason: 'player not found'
        });
      }

      if (playerIndex !== room.currentPlayer) {
        return send(ws, {
          type: 'error',
          reason: 'not your turn'
        });
      }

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

      if (room.pendingShot !== null) {
        return send(ws, {
          type: 'error',
          reason: 'previous shot is still pending'
        });
      }

      if (room.shots[playerIndex].has(m.cell)) {
        return send(ws, {
          type: 'error',
          reason: 'cell already targeted'
        });
      }

      const defenderIndex = 1 - playerIndex;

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

      room.pendingShot = {
        attackerIndex: playerIndex,
        defenderIndex,
        cell: m.cell,
        turn: nextTurn,
        gameId: room.gameId,
        verifying: false
      };

      send(room.players[defenderIndex], {
        type: 'incoming_shot',
        cell: m.cell,
        turn: nextTurn,
        gameId: room.gameId
      });

      return send(ws, {
        type: 'shot_sent',
        cell: m.cell,
        turn: nextTurn
      });
    }

    // ANSWER: DEFENDER SUBMITS GROTH16 PROOF
    if (m.type === 'answer') {
      const room = rooms.get(ws.roomId);

      if (
        !room ||
        room.status !== 'active' ||
        !room.ready ||
        room.gameOver ||
        room.players.length !== 2
      ) {
        return send(ws, {
          type: 'error',
          reason: 'game is not ready or has ended'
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

      if (defenderIndex !== pending.defenderIndex) {
        return send(ws, {
          type: 'error',
          reason: 'you are not the defender'
        });
      }

      if (pending.verifying) {
        return send(ws, {
          type: 'error',
          reason: 'answer verification already in progress'
        });
      }

      if (m.answer !== '0' && m.answer !== '1') {
        return send(ws, {
          type: 'error',
          reason: 'answer must be 0 or 1'
        });
      }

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

      const gameIdForCircuit =
        BigInt('0x' + pending.gameId).toString();

      const publicSignals = [
        defenderRoot,
        String(pending.cell),
        String(pending.turn),
        gameIdForCircuit,
        m.answer
      ];

      pending.verifying = true;

      let valid = false;

      try {
        valid = await verifyShot(m.proof, publicSignals);
      } catch (error) {
        console.error('Shot verification error:', error.message);
      }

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

      // Record verified shot
      await saveTurn(
        ws.roomId,
        pending.turn,
        pending.attackerIndex,
        pending.defenderIndex,
        pending.cell,
        m.answer
      );

      await logGameEvent(
        ws.roomId,
        'SHOT_VERIFIED',
        pending.attackerIndex,
        JSON.stringify({
          cell: pending.cell,
          answer: Number(m.answer),
          turn: pending.turn
        })
      );

      room.shots[pending.attackerIndex].add(pending.cell);

      // Count verified hits against defender
      if (m.answer === '1') {
        room.hits[pending.defenderIndex] += 1;
      }

      room.turn = pending.turn;
      room.currentPlayer = pending.defenderIndex;
      room.pendingShot = null;

      send(room.players[pending.attackerIndex], {
        type: 'shot_result',
        cell: pending.cell,
        answer: Number(m.answer),
        turn: pending.turn
      });

      send(ws, {
        type: 'answer_accepted',
        ok: true,
        turn: pending.turn
      });

      // Five verified hits means all five ship cells have been hit
      if (room.hits[pending.defenderIndex] >= 5) {
        room.gameOver = true;
        room.winner = pending.attackerIndex;

        await updateWinner(ws.roomId, room.winner);

        await logGameEvent(
          ws.roomId,
          'GAME_WON',
          room.winner,
          JSON.stringify({
            loser: pending.defenderIndex,
            turn: room.turn
          })
        );

        for (const player of room.players) {
          send(player, {
            type: 'game_over',
            winner: room.winner,
            loser: pending.defenderIndex,
            reason: 'all ships sunk',
            turn: room.turn
          });
        }

        return;
      }

      for (const player of room.players) {
        send(player, {
          type: 'turn_update',
          currentPlayer: room.currentPlayer,
          turn: room.turn + 1
        });
      }

      return;
    }

    // REVEAL: OPEN BOARD AFTER GAME ENDS
    if (m.type === 'reveal') {
      const room = rooms.get(ws.roomId);

      if (
        !room ||
        room.status !== 'active' ||
        !room.ready ||
        room.players.length !== 2
      ) {
        return send(ws, {
          type: 'error',
          reason: 'not in a ready two-player game'
        });
      }

      if (!room.gameOver) {
        return send(ws, {
          type: 'error',
          reason: 'reveal is only allowed after the game ends'
        });
      }

      const playerIndex = room.players.indexOf(ws);

      if (playerIndex === -1) {
        return send(ws, {
          type: 'error',
          reason: 'player not found'
        });
      }

      if (room.revealed[playerIndex]) {
        return send(ws, {
          type: 'error',
          reason: 'board already revealed'
        });
      }

      if (
        !Array.isArray(m.ships) ||
        m.ships.length !== 16 ||
        !Array.isArray(m.salts) ||
        m.salts.length !== 16
      ) {
        return send(ws, {
          type: 'reveal_accepted',
          ok: false,
          reason: 'board must contain exactly 16 ships and 16 salts'
        });
      }

      const ships = m.ships.map(value => String(value));

      if (!ships.every(value => value === '0' || value === '1')) {
        return send(ws, {
          type: 'reveal_accepted',
          ok: false,
          reason: 'ship values must be 0 or 1'
        });
      }

      const salts = m.salts.map(value => String(value));

      const validSalts = salts.every(value =>
        value.length > 0 &&
        value.length <= 80 &&
        /^(0|[1-9]\d*)$/.test(value) &&
        BigInt(value) < FIELD_MODULUS
      );

      if (!validSalts) {
        return send(ws, {
          type: 'reveal_accepted',
          ok: false,
          reason: 'salts must be valid field elements'
        });
      }

      const shipCount = ships.filter(value => value === '1').length;

      if (shipCount !== 5) {
        return send(ws, {
          type: 'reveal_accepted',
          ok: false,
          reason: 'board must contain exactly five ship cells'
        });
      }

      let calculatedRoot;

      try {
        calculatedRoot = calculateMerkleRoot(ships, salts);
      } catch (error) {
        console.error('Board reveal hashing error:', error.message);

        return send(ws, {
          type: 'reveal_accepted',
          ok: false,
          reason: 'could not calculate board commitment'
        });
      }

      if (calculatedRoot !== room.roots[playerIndex]) {
        return send(ws, {
          type: 'reveal_accepted',
          ok: false,
          reason: 'revealed board does not match committed root'
        });
      }

      room.revealed[playerIndex] = true;

      room.revealedBoards[playerIndex] = {
        ships,
        salts,
        root: calculatedRoot
      };

      send(ws, {
        type: 'reveal_accepted',
        ok: true,
        root: calculatedRoot
      });

      send(room.players[1 - playerIndex], {
        type: 'opponent_reveal_status',
        revealed: true
      });

      // Publish both boards after both valid reveals
      if (room.revealed[0] && room.revealed[1]) {
        for (const player of room.players) {
          send(player, {
            type: 'game_complete',
            winner: room.winner,
            boards: room.revealedBoards
          });
        }
      }

      return;
    }

    // UNKNOWN MESSAGE
    return send(ws, {
      type: 'error',
      reason: 'unknown message type'
    });
  });

  // DISCONNECT CLEANUP
  ws.on('close', async () => {
    if (!ws.roomId) return;

    const roomId = ws.roomId;
    const room = rooms.get(roomId);

    if (!room) return;

    room.players = room.players.filter(player => player !== ws);
    ws.roomId = null;

    if (room.status === 'waiting') {
      await updateRoomStatus(roomId, 'abandoned');

      await logGameEvent(
        roomId,
        'ROOM_ABANDONED',
        null,
        'Player disconnected before the game started'
      );

      rooms.delete(roomId);
      return;
    }

    if (room.status === 'active' && !room.gameOver) {
      room.status = 'abandoned';

      await updateRoomStatus(roomId, 'abandoned');

      await logGameEvent(
        roomId,
        'ROOM_ABANDONED',
        null,
        'A player disconnected'
      );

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

if (process.env.NODE_ENV !== 'test') {
  server.listen(PORT, () => {
    console.log(`server on :${PORT}`);
  });
}
