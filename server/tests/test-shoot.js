
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { keygen, prove } from '../../shared/schnorr.js';
import { buildPoseidon } from 'circomlibjs';
import { groth16 } from 'snarkjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const HTTP_URL = 'http://localhost:8080';
const WS_URL = 'ws://localhost:8080';

const SETUP_WASM = path.resolve(
  __dirname,
  '../../circuits/build/setup_js/setup.wasm'
);

const SETUP_ZKEY = path.resolve(
  __dirname,
  '../../circuits/build/setup_final.zkey'
);

const poseidon = await buildPoseidon();
const F = poseidon.F;

function waitFor(ws, expectedType, predicate = () => true, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMessage);
      reject(new Error(`Timeout waiting for ${expectedType}`));
    }, timeoutMs);

    function onMessage(raw) {
      const message = JSON.parse(raw.toString());

      if (message.type === expectedType && predicate(message)) {
        clearTimeout(timer);
        ws.off('message', onMessage);
        resolve(message);
      }
    }

    ws.on('message', onMessage);
  });
}

function connectPlayer() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

async function loginPlayer(ws, name) {
  const response = await fetch(`${HTTP_URL}/api/nonce`);
  const { nonce } = await response.json();

  const { sk, pk } = keygen();
  const proof = prove(sk, nonce);

  const loginPromise = waitFor(ws, 'login');
  ws.send(JSON.stringify({ type: 'login', pk, nonce, proof }));

  const result = await loginPromise;
  assert.equal(result.ok, true, `${name} login failed`);

  console.log(`${name}: LOGIN SUCCESSFUL`);
}

async function createSetupProof(shipPositions, saltOffset) {
  const ships = [];
  const salts = [];

  for (let i = 0; i < 16; i++) {
    ships.push(shipPositions.includes(i) ? 1 : 0);
    salts.push(String(saltOffset + i));
  }

  let level = [];

  for (let i = 0; i < 16; i++) {
    level.push(poseidon([BigInt(ships[i]), BigInt(salts[i])]));
  }

  while (level.length > 1) {
    const next = [];

    for (let i = 0; i < level.length; i += 2) {
      next.push(poseidon([level[i], level[i + 1]]));
    }

    level = next;
  }

  const root = F.toString(level[0]);

  const { proof, publicSignals } = await groth16.fullProve(
    { root, ships: ships.map(String), salts },
    SETUP_WASM,
    SETUP_ZKEY
  );

  assert.equal(publicSignals.length, 1);
  assert.equal(publicSignals[0], root);

  return { root, proof };
}

async function main() {
  let playerA;
  let playerB;

  try {
    console.log('Connecting players...');

    playerA = await connectPlayer();
    playerB = await connectPlayer();

    await loginPlayer(playerA, 'Player A');
    await loginPlayer(playerB, 'Player B');

    // Join the same room
    const roomId = `shoot-test-${Date.now()}`;

    const waiting = waitFor(playerA, 'room_waiting');
    playerA.send(JSON.stringify({ type: 'join', roomId }));
    await waiting;

    const readyA = waitFor(playerA, 'room_ready');
    const readyB = waitFor(playerB, 'room_ready');

    playerB.send(JSON.stringify({ type: 'join', roomId }));

    const [roomA, roomB] = await Promise.all([readyA, readyB]);

    assert.equal(roomA.gameId, roomB.gameId);

    console.log('BOTH PLAYERS JOINED');

    // Generate and submit both board commitments
    console.log('Generating setup proofs...');

    const boardA = await createSetupProof([0, 1, 2, 3, 4], 100);
    const boardB = await createSetupProof([5, 6, 7, 8, 9], 200);

    const ackA = waitFor(
      playerA,
      'root_accepted',
      message => message.ok === true
    );

    const ackB = waitFor(
      playerB,
      'root_accepted',
      message => message.ok === true
    );

    const startA = waitFor(playerA, 'game_start');
    const startB = waitFor(playerB, 'game_start');

    playerA.send(JSON.stringify({
      type: 'root',
      root: boardA.root,
      proof: boardA.proof
    }));

    playerB.send(JSON.stringify({
      type: 'root',
      root: boardB.root,
      proof: boardB.proof
    }));

    await Promise.all([ackA, ackB, startA, startB]);

    console.log('BOTH BOARD ROOTS VERIFIED');
    console.log('GAME STARTED');

    // TEST 1: Player A shoots cell 7
    console.log('\nTEST 1: Valid shot');

    const shotSent = waitFor(playerA, 'shot_sent');
    const incomingShot = waitFor(playerB, 'incoming_shot');

    playerA.send(JSON.stringify({
      type: 'shoot',
      cell: 7
    }));

    const [sent, incoming] = await Promise.all([
      shotSent,
      incomingShot
    ]);

    assert.equal(sent.cell, 7);
    assert.equal(incoming.cell, 7);
    assert.equal(sent.turn, incoming.turn);

    console.log('PASS: Player A shot cell 7');
    console.log('PASS: Player B received the incoming shot');

    // TEST 2: Player B tries to shoot out of turn
    console.log("\nTEST 2: Wrong player's turn");

    const wrongTurn = waitFor(
      playerB,
      'error',
      message => message.reason === 'not your turn'
    );

    playerB.send(JSON.stringify({
      type: 'shoot',
      cell: 3
    }));

    await wrongTurn;

    console.log('PASS: Player B cannot shoot out of turn');

    // TEST 3: Player A tries an invalid cell
    console.log('\nTEST 3: Invalid cell');

    const invalidCell = waitFor(
      playerA,
      'error',
      message => message.reason === 'invalid cell'
    );

    playerA.send(JSON.stringify({
      type: 'shoot',
      cell: 16
    }));

    await invalidCell;

    console.log('PASS: Cell 16 was rejected');

    // TEST 4: Another shot while the first is pending
    console.log('\nTEST 4: Pending shot protection');

    const pendingError = waitFor(
      playerA,
      'error',
      message => message.reason === 'previous shot is still pending'
    );

    playerA.send(JSON.stringify({
      type: 'shoot',
      cell: 8
    }));

    await pendingError;

    console.log('PASS: Second shot rejected while answer is pending');

    console.log('\nALL SHOOT TESTS PASSED!');
    console.log('Note: The first shot remains pending because answer handling is not implemented yet.');

  } catch (error) {
    console.error('\nTEST FAILED:', error);
    process.exitCode = 1;
  } finally {
    playerA?.close();
    playerB?.close();
  }
}

main();
