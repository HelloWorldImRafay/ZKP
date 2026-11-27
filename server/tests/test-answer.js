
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

    // ATTACK 10A: Malformed shot messages.
    console.log('\nATTACK 10A: Malformed shot messages');

    const invalidCells = [
      { label: 'missing cell', message: { type: 'shoot' } },
      { label: 'negative cell', message: { type: 'shoot', cell: -1 } },
      { label: 'cell outside board', message: { type: 'shoot', cell: 16 } },
      { label: 'non-numeric cell', message: { type: 'shoot', cell: 'abc' } },
      { label: 'null cell', message: { type: 'shoot', cell: null } }
    ];

    for (const test of invalidCells) {
      const errorPromise = waitFor(
        playerA,
        'error',
        m => m.reason === 'invalid cell'
      );

      playerA.send(JSON.stringify(test.message));

      const response = await errorPromise;

      assert.equal(response.reason, 'invalid cell');

      console.log(`PASS: ${test.label} rejected`);
    }

    // TEST 1: Player A shoots cell 5.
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

    // ATTACK: Shoot twice while the previous shot is pending.
    console.log('\nATTACK: Shoot twice before receiving an answer');

    const duplicatePendingError = waitFor(
      playerA,
      'error',
      m => m.reason === 'previous shot is still pending'
    );

    playerA.send(JSON.stringify({
      type: 'shoot',
      cell: 6
    }));

    const duplicatePendingResult = await duplicatePendingError;

    assert.equal(
      duplicatePendingResult.reason,
      'previous shot is still pending'
    );

    console.log('PASS: Second shot rejected while previous shot is pending');

    // ATTACK: Player B attempts to shoot out of turn.
    console.log('\nATTACK: Opponent shoots out of turn');

    const outOfTurnError = waitFor(
      playerB,
      'error',
      m => m.reason === 'not your turn'
    );

    playerB.send(JSON.stringify({
      type: 'shoot',
      cell: 10
    }));

    const outOfTurnResult = await outOfTurnError;

    assert.equal(outOfTurnResult.reason, 'not your turn');

    console.log('PASS: Out-of-turn shot rejected');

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

    // ATTACK 1: Incorrect private salt.
    console.log('\nATTACK 1: Wrong private salt');

    const wrongSaltInput = {
      ...shotInput,
      salt: '999999'
    };

    let wrongSaltRejected = false;

    try {
      await groth16.fullProve(
        wrongSaltInput,
        SHOT_WASM,
        SHOT_ZKEY
      );
    } catch (error) {
      wrongSaltRejected = true;
    }

    assert.equal(wrongSaltRejected, true);

    console.log('PASS: Wrong salt cannot generate a valid proof');

    // ATTACK 2: Incorrect Merkle authentication path.
    console.log('\nATTACK 2: Wrong Merkle authentication path');

    const wrongPathInput = {
      ...shotInput,
      siblings: [...shotInput.siblings]
    };

    wrongPathInput.siblings[0] = '999999';

    let wrongPathRejected = false;

    try {
      await groth16.fullProve(
        wrongPathInput,
        SHOT_WASM,
        SHOT_ZKEY
      );
    } catch (error) {
      wrongPathRejected = true;
    }

    assert.equal(wrongPathRejected, true);

    console.log('PASS: Incorrect Merkle path cannot generate a valid proof');

    // ATTACK 3: Incorrect private ship value.
    console.log('\nATTACK 3: Wrong private ship value');

    const wrongShipInput = {
      ...shotInput,
      ship: '0',
      answer: '0'
    };

    let wrongShipRejected = false;

    try {
      await groth16.fullProve(
        wrongShipInput,
        SHOT_WASM,
        SHOT_ZKEY
      );
    } catch (error) {
      wrongShipRejected = true;
    }

    assert.equal(wrongShipRejected, true);

    console.log('PASS: Incorrect ship value cannot generate a valid proof');

    // TEST 2: Wrong player attempts to answer.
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

    // ATTACK 10B: Malformed answer messages.
    console.log('\nATTACK 10B: Malformed answer messages');

    // Player B is the defender and the original shot is still pending.
    // First test a missing answer value.
    const missingAnswerError = waitFor(
      playerB,
      'error',
      m => m.reason === 'answer must be 0 or 1'
    );

    playerB.send(JSON.stringify({
      type: 'answer',
      proof: {}
    }));

    await missingAnswerError;

    console.log('PASS: Missing answer rejected');

    // Now test malformed proof structures.
    const malformedProofs = [
      { label: 'missing proof', message: { type: 'answer', answer: '1' } },
      { label: 'null proof', message: { type: 'answer', answer: '1', proof: null } },
      { label: 'array proof', message: { type: 'answer', answer: '1', proof: [] } },
      { label: 'string proof', message: { type: 'answer', answer: '1', proof: 'invalid' } }
    ];

    for (const test of malformedProofs) {
      const errorPromise = waitFor(
        playerB,
        'error',
        m => m.reason === 'invalid proof structure'
      );

      playerB.send(JSON.stringify(test.message));

      const response = await errorPromise;

      assert.equal(response.reason, 'invalid proof structure');

      console.log(`PASS: ${test.label} rejected`);
    }


    // TEST 3: Tampered public answer with original proof.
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

    // TEST 4: Correct answer and proof.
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

    // ATTACK 4: Replay an already accepted proof.
    console.log('\nATTACK 4: Replay previously accepted proof');

    const replayRejected = waitFor(
      playerB,
      'error',
      m => m.reason === 'no pending shot'
    );

    playerB.send(JSON.stringify({
      type: 'answer',
      answer: '1',
      proof
    }));

    const replayResult = await replayRejected;

    assert.equal(
      replayResult.reason,
      'no pending shot'
    );

    console.log('PASS: Previously accepted proof cannot be replayed');

    // ATTACK 5: Replay an old proof during a new turn.
    console.log('\nATTACK 5: Replay old proof during a new turn');

    // Player B is now the attacker.
    // Player A becomes the defender.
    const nextShotSent = waitFor(playerB, 'shot_sent');
    const nextIncoming = waitFor(playerA, 'incoming_shot');

    playerB.send(JSON.stringify({
      type: 'shoot',
      cell: 10
    }));

    const [nextSent, nextShot] = await Promise.all([
      nextShotSent,
      nextIncoming
    ]);

    assert.equal(nextSent.cell, 10);
    assert.equal(nextShot.cell, 10);

    console.log('PASS: New shot received on next turn');

    // Player A attempts to reuse Player B's old proof.
    const oldProofRejected = waitFor(
      playerA,
      'answer_accepted',
      m => m.ok === false
    );

    playerA.send(JSON.stringify({
      type: 'answer',
      answer: '1',
      proof
    }));

    const oldProofResult = await oldProofRejected;

    assert.equal(oldProofResult.ok, false);
    assert.equal(oldProofResult.reason, 'invalid shot proof');

    console.log('PASS: Old proof rejected on a different turn');

    // Generate the genuine proof for Player A's board, cell 10.
    const nextCell = 10;
    const nextShip = boardA.ships[nextCell];
    const nextSiblings = getSiblings(boardA.levels, nextCell);

    const nextShotInput = {
      root: boardA.root,
      cell: String(nextCell),
      turn: String(nextShot.turn),
      gameId: gameIdForCircuit,
      answer: String(nextShip),
      ship: String(nextShip),
      salt: boardA.salts[nextCell],
      siblings: nextSiblings
    };

    const { proof: nextProof } = await groth16.fullProve(
      nextShotInput,
      SHOT_WASM,
      SHOT_ZKEY
    );

    const nextResult = waitFor(
      playerB,
      'shot_result',
      m => m.cell === nextCell
    );

    const nextAccepted = waitFor(
      playerA,
      'answer_accepted',
      m => m.ok === true
    );

    playerA.send(JSON.stringify({
      type: 'answer',
      answer: String(nextShip),
      proof: nextProof
    }));

    const [nextResultMessage, nextAcceptedMessage] = await Promise.all([
      nextResult,
      nextAccepted
    ]);

    assert.equal(nextResultMessage.answer, nextShip);
    assert.equal(nextAcceptedMessage.ok, true);

    console.log('PASS: Genuine proof for the new turn accepted');

    // ATTACK 6: Player A tries to target cell 5 again.
    // Player A already targeted cell 5 earlier in this game.
    console.log('\nATTACK 6: Shoot an already-targeted cell');

    const duplicateCellError = waitFor(
      playerA,
      'error',
      m => m.reason === 'cell already targeted'
    );

    playerA.send(JSON.stringify({
      type: 'shoot',
      cell: 5
    }));

    const duplicateCellResponse = await duplicateCellError;

    assert.equal(
      duplicateCellResponse.reason,
      'cell already targeted'
    );

    console.log('PASS: Previously targeted cell rejected');

    // ATTACK 7: Submit two answers simultaneously.
    console.log('\nATTACK 7: Concurrent answer submissions');

    // Player A is the attacker; Player B is the defender.
    const concurrentCell = 11;

    const concurrentShotSent = waitFor(playerA, 'shot_sent');
    const concurrentIncoming = waitFor(playerB, 'incoming_shot');

    playerA.send(JSON.stringify({
      type: 'shoot',
      cell: concurrentCell
    }));

    const [concurrentSent, concurrentShot] = await Promise.all([
      concurrentShotSent,
      concurrentIncoming
    ]);

    assert.equal(concurrentSent.cell, concurrentCell);
    assert.equal(concurrentShot.cell, concurrentCell);

    console.log('PASS: New shot received for concurrent test');

    // Generate a genuine proof for this shot.
    const concurrentShip = boardB.ships[concurrentCell];
    const concurrentSiblings = getSiblings(
      boardB.levels,
      concurrentCell
    );

    const concurrentInput = {
      root: boardB.root,
      cell: String(concurrentCell),
      turn: String(concurrentShot.turn),
      gameId: gameIdForCircuit,
      answer: String(concurrentShip),
      ship: String(concurrentShip),
      salt: boardB.salts[concurrentCell],
      siblings: concurrentSiblings
    };

    const { proof: concurrentProof } = await groth16.fullProve(
      concurrentInput,
      SHOT_WASM,
      SHOT_ZKEY
    );

    // Register both response listeners before sending.
    const firstAnswerAccepted = waitFor(
      playerB,
      'answer_accepted',
      m => m.ok === true
    );

    const secondAnswerRejected = waitFor(
      playerB,
      'error',
      m => m.reason === 'answer verification already in progress'
    );

    const concurrentAnswer = JSON.stringify({
      type: 'answer',
      answer: String(concurrentShip),
      proof: concurrentProof
    });

    // Send both messages immediately.
    playerB.send(concurrentAnswer);
    playerB.send(concurrentAnswer);

    const [firstResponse, secondResponse] = await Promise.all([
      firstAnswerAccepted,
      secondAnswerRejected
    ]);

    assert.equal(firstResponse.ok, true);
    assert.equal(
      secondResponse.reason,
      'answer verification already in progress'
    );

    console.log('PASS: First answer was accepted');
    console.log('PASS: Concurrent second answer was rejected');


    // ATTACK 8: Submit invalid answer values.
    console.log('\nATTACK 8: Invalid answer values');

    // Player B shoots; Player A becomes the defender.
    const invalidTestCell = 12;

    const invalidShotSent = waitFor(playerB, 'shot_sent');
    const invalidIncomingShot = waitFor(playerA, 'incoming_shot');

    playerB.send(JSON.stringify({
      type: 'shoot',
      cell: invalidTestCell
    }));

    const [invalidSent, invalidIncoming] = await Promise.all([
      invalidShotSent,
      invalidIncomingShot
    ]);

    assert.equal(invalidSent.cell, invalidTestCell);
    assert.equal(invalidIncoming.cell, invalidTestCell);

    console.log('PASS: New shot received for invalid-answer test');

    const invalidAnswers = ['2', '-1', 'hello', '', '01'];

    for (const invalidAnswer of invalidAnswers) {
      const invalidAnswerError = waitFor(
        playerA,
        'error',
        m => m.reason === 'answer must be 0 or 1'
      );

      playerA.send(JSON.stringify({
        type: 'answer',
        answer: invalidAnswer,
        proof: {}
      }));

      const response = await invalidAnswerError;

      assert.equal(
        response.reason,
        'answer must be 0 or 1'
      );

      console.log(`PASS: Invalid answer "${invalidAnswer}" rejected`);
    }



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
