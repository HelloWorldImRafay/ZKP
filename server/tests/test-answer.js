
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { keygen, prove } from '../../shared/schnorr.js';
import { buildPoseidon } from 'circomlibjs';
import { groth16 } from 'snarkjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SETUP_WASM = path.resolve(
  __dirname,
  '../../circuits/build/setup_js/setup.wasm'
);
const SETUP_ZKEY = path.resolve(
  __dirname,
  '../../circuits/build/setup_final.zkey'
);
const SHOT_WASM = path.resolve(
  __dirname,
  '../../circuits/build/shot_js/shot.wasm'
);
const SHOT_ZKEY = path.resolve(
  __dirname,
  '../../circuits/build/shot_final.zkey'
);

const HTTP_URL = 'http://localhost:8080';
const WS_URL = 'ws://localhost:8080';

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
  assert.equal(result.ok, true);

  console.log(`${name}: LOGIN SUCCESSFUL`);
}

async function createBoard(shipPositions, saltOffset) {
  const ships = [];
  const salts = [];

  for (let i = 0; i < 16; i++) {
    ships.push(shipPositions.includes(i) ? 1 : 0);
    salts.push(String(saltOffset + i));
  }

  const levels = [];

  let level = [];

  for (let i = 0; i < 16; i++) {
    level.push(
      poseidon([BigInt(ships[i]), BigInt(salts[i])])
    );
  }

  levels.push(level);

  while (level.length > 1) {
    const next = [];

    for (let i = 0; i < level.length; i += 2) {
      next.push(poseidon([level[i], level[i + 1]]));
    }

    levels.push(next);
    level = next;
  }

  const root = F.toString(level[0]);

  const { proof, publicSignals } = await groth16.fullProve(
    { root, ships: ships.map(String), salts },
    SETUP_WASM,
    SETUP_ZKEY
  );

  assert.equal(publicSignals[0], root);

  return { root, proof, ships, salts, levels };
}

function getSiblings(levels, cell) {
  const siblings = [];
  let index = cell;

  for (let level = 0; level < 4; level++) {
    siblings.push(
      F.toString(levels[level][index ^ 1])
    );

    index = Math.floor(index / 2);
  }

  return siblings;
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

    const roomId = `answer-test-${Date.now()}`;

    const waiting = waitFor(playerA, 'room_waiting');
    playerA.send(JSON.stringify({ type: 'join', roomId }));
    await waiting;

    const readyA = waitFor(playerA, 'room_ready');
    const readyB = waitFor(playerB, 'room_ready');

    playerB.send(JSON.stringify({ type: 'join', roomId }));

    const [roomA, roomB] = await Promise.all([readyA, readyB]);

    assert.equal(roomA.gameId, roomB.gameId);

    console.log('BOTH PLAYERS JOINED');

    console.log('Generating board commitments...');

    const boardA = await createBoard([0, 1, 2, 3, 4], 100);
    const boardB = await createBoard([5, 6, 7, 8, 9], 200);

    const ackA = waitFor(playerA, 'root_accepted', m => m.ok);
    const ackB = waitFor(playerB, 'root_accepted', m => m.ok);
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

    // Player A shoots cell 5 on Player B's board.
    // Player B has a ship at cell 5.
    console.log('\nTEST 1: Player A shoots cell 5');

    const shotSent = waitFor(playerA, 'shot_sent');
    const incomingShot = waitFor(playerB, 'incoming_shot');

    playerA.send(JSON.stringify({
      type: 'shoot',
      cell: 5
    }));

    const [sent, incoming] = await Promise.all([
      shotSent,
      incomingShot
    ]);

    assert.equal(sent.cell, 5);
    assert.equal(incoming.cell, 5);

    console.log('PASS: Shot received by Player B');

    // Generate the correct shot proof for Player B's board.
    const cell = 5;
    const ship = boardB.ships[cell];
    const siblings = getSiblings(boardB.levels, cell);

    const gameIdForCircuit =
      BigInt('0x' + roomA.gameId).toString();

    const shotInput = {
      root: boardB.root,
      cell: String(cell),
      turn: String(incoming.turn),
      gameId: gameIdForCircuit,
      answer: String(ship),
      ship: String(ship),
      salt: boardB.salts[cell],
      siblings
    };

    console.log('Generating Groth16 shot proof...');

    const { proof } = await groth16.fullProve(
      shotInput,
      SHOT_WASM,
      SHOT_ZKEY
    );

    console.log('SHOT PROOF GENERATED');

    // TEST 2: Attacker must not be allowed to answer.
    console.log('\nTEST 2: Wrong player attempts to answer');

    const wrongPlayerError = waitFor(
      playerA,
      'error',
      m => m.reason === 'you are not the defender'
    );

    playerA.send(JSON.stringify({
      type: 'answer',
      answer: '1',
      proof
    }));

    await wrongPlayerError;

    console.log('PASS: Attacker cannot submit the answer');

    // TEST 3: Tampered answer must fail verification.
    console.log('\nTEST 3: Tampered answer proof');

    const rejected = waitFor(
      playerB,
      'answer_accepted',
      m => m.ok === false
    );

    playerB.send(JSON.stringify({
      type: 'answer',
      answer: '0',
      proof
    }));

    await rejected;

    console.log('PASS: Tampered answer was rejected');

    // TEST 4: Correct answer and proof must succeed.
    console.log('\nTEST 4: Valid answer proof');

    const resultA = waitFor(
      playerA,
      'shot_result',
      m => m.cell === 5
    );

    const acceptedB = waitFor(
      playerB,
      'answer_accepted',
      m => m.ok === true
    );

    const updateA = waitFor(
      playerA,
      'turn_update',
      m => m.currentPlayer === 1
    );

    const updateB = waitFor(
      playerB,
      'turn_update',
      m => m.currentPlayer === 1
    );

    playerB.send(JSON.stringify({
      type: 'answer',
      answer: '1',
      proof
    }));

    const [result, accepted, turnA, turnB] = await Promise.all([
      resultA,
      acceptedB,
      updateA,
      updateB
    ]);

    assert.equal(result.answer, 1);
    assert.equal(accepted.ok, true);
    assert.equal(turnA.turn, turnB.turn);
    assert.equal(turnA.currentPlayer, 1);

    console.log('PASS: Valid proof accepted');
    console.log('PASS: Player A received HIT result');
    console.log('PASS: Turn changed to Player B');

    console.log('\nALL ANSWER TESTS PASSED!');

  } catch (error) {
    console.error('\nTEST FAILED:', error);
    process.exitCode = 1;
  } finally {
    playerA?.close();
    playerB?.close();
  }
}

main();
