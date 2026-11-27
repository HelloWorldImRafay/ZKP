
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { keygen, prove } from '../../shared/schnorr.js';
import { buildPoseidon } from 'circomlibjs';
import { groth16 } from 'snarkjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SETUP_WASM = path.resolve(__dirname, '../../circuits/build/setup_js/setup.wasm');
const SETUP_ZKEY = path.resolve(__dirname, '../../circuits/build/setup_final.zkey');
const SHOT_WASM = path.resolve(__dirname, '../../circuits/build/shot_js/shot.wasm');
const SHOT_ZKEY = path.resolve(__dirname, '../../circuits/build/shot_final.zkey');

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

async function createShotProof(board, cell, turn, gameId) {
  const ship = board.ships[cell];

  const input = {
    root: board.root,
    cell: String(cell),
    turn: String(turn),
    gameId: BigInt('0x' + gameId).toString(),
    answer: String(ship),
    ship: String(ship),
    salt: board.salts[cell],
    siblings: getSiblings(board.levels, cell)
  };

  const { proof } = await groth16.fullProve(
    input,
    SHOT_WASM,
    SHOT_ZKEY
  );

  return { proof, answer: String(ship) };
}

async function playOneTurn(attacker, defender, defenderBoard, targetCell, gameId) {
  const sentPromise = waitFor(
    attacker,
    'shot_sent',
    m => m.cell === targetCell
  );

  const incomingPromise = waitFor(
    defender,
    'incoming_shot',
    m => m.cell === targetCell
  );

  attacker.send(JSON.stringify({
    type: 'shoot',
    cell: targetCell
  }));

  const [sent, incoming] = await Promise.all([
    sentPromise,
    incomingPromise
  ]);

  assert.equal(sent.turn, incoming.turn);

  const { proof, answer } = await createShotProof(
    defenderBoard,
    targetCell,
    incoming.turn,
    gameId
  );

  const resultPromise = waitFor(
    attacker,
    'shot_result',
    m => m.cell === targetCell
  );

  const acceptedPromise = waitFor(
    defender,
    'answer_accepted',
    m => m.ok === true && m.turn === incoming.turn
  );

  defender.send(JSON.stringify({
    type: 'answer',
    answer,
    proof
  }));

  const [result, accepted] = await Promise.all([
    resultPromise,
    acceptedPromise
  ]);

  assert.equal(result.answer, Number(answer));
  assert.equal(accepted.ok, true);

  return Number(answer);
}

async function submitReveal(ws, board) {
  const promise = waitFor(
    ws,
    'reveal_accepted'
  );

  ws.send(JSON.stringify({
    type: 'reveal',
    ships: board.ships.map(String),
    salts: board.salts
  }));

  return promise;
}

async function main() {
  let playerA;
  let playerB;
  let playerC;

  try {
    console.log('CONNECTING PLAYERS');

    playerA = await connectPlayer();
    playerB = await connectPlayer();

    await loginPlayer(playerA, 'Player A');
    await loginPlayer(playerB, 'Player B');

    const roomId = `reveal-test-${Date.now()}`;

    const waiting = waitFor(playerA, 'room_waiting');

    playerA.send(JSON.stringify({
      type: 'join',
      roomId
    }));

    await waiting;

    const readyA = waitFor(playerA, 'room_ready');
    const readyB = waitFor(playerB, 'room_ready');

    playerB.send(JSON.stringify({
      type: 'join',
      roomId
    }));

    const [roomA, roomB] = await Promise.all([
      readyA,
      readyB
    ]);

    assert.equal(roomA.gameId, roomB.gameId);

    console.log('BOTH PLAYERS JOINED');

    console.log('GENERATING BOARD COMMITMENTS');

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

    // TEST 1: Reveal before game over
    console.log('\nTEST 1: Reveal before game over');

    const earlyReveal = waitFor(
      playerA,
      'error',
      m => m.reason === 'reveal is only allowed after the game ends'
    );

    playerA.send(JSON.stringify({
      type: 'reveal',
      ships: boardA.ships.map(String),
      salts: boardA.salts
    }));

    await earlyReveal;

    console.log('PASS: Early reveal rejected');

    // TEST 2: Play until Player A sinks all five ships
    console.log('\nTEST 2: Playing the game');

    const gameOverA = waitFor(playerA, 'game_over');
    const gameOverB = waitFor(playerB, 'game_over');

    for (let i = 0; i < 5; i++) {
      // A shoots B's ship cells 5, 6, 7, 8, 9
      const hit = await playOneTurn(
        playerA,
        playerB,
        boardB,
        5 + i,
        roomA.gameId
      );

      assert.equal(hit, 1);

      console.log(`PASS: Player A hit ship cell ${5 + i}`);

      if (i < 4) {
        // B shoots A's empty cells 10, 11, 12, 13
        const miss = await playOneTurn(
          playerB,
          playerA,
          boardA,
          10 + i,
          roomA.gameId
        );

        assert.equal(miss, 0);

        console.log(`PASS: Player B missed cell ${10 + i}`);
      }
    }

    const [overA, overB] = await Promise.all([
      gameOverA,
      gameOverB
    ]);

    assert.equal(overA.winner, 0);
    assert.equal(overB.winner, 0);

    console.log('PASS: Player A won after five verified hits');

    // ATTACK 9: Unauthorized player attempts to reveal a board.
    console.log('\nATTACK 9: Unauthorized player reveal');

    // Connect and authenticate Player C.
    // Player C must not join Player A and Player B's room.
    playerC = await connectPlayer();
    await loginPlayer(playerC, 'Player C');

    console.log('PASS: Third player authenticated');

    const unauthorizedRevealError = waitFor(
      playerC,
      'error',
      m => m.reason === 'not in a ready two-player game'
    );

    playerC.send(JSON.stringify({
      type: 'reveal',
      ships: boardA.ships.map(String),
      salts: boardA.salts
    }));

    const unauthorizedResponse = await unauthorizedRevealError;

    assert.equal(
      unauthorizedResponse.reason,
      'not in a ready two-player game'
    );

    console.log('PASS: Unauthorized reveal rejected');


    // TEST 3: Tampered board
    console.log('\nTEST 3: Tampered board');

    const badBoard = {
      ships: [...boardA.ships],
      salts: [...boardA.salts]
    };

    // Move one ship from cell 0 to cell 10.
    // The total ship count remains five, but the root changes.
    badBoard.ships[0] = 0;
    badBoard.ships[10] = 1;

    const badBoardResult = await submitReveal(
      playerA,
      badBoard
    );

    assert.equal(badBoardResult.ok, false);

    console.log('PASS: Tampered board rejected');

    // TEST 4: Tampered salt
    console.log('\nTEST 4: Tampered salt');

    const badSaltBoard = {
      ships: [...boardA.ships],
      salts: [...boardA.salts]
    };

    badSaltBoard.salts[0] = '999999';

    const badSaltResult = await submitReveal(
      playerA,
      badSaltBoard
    );

    assert.equal(badSaltResult.ok, false);

    console.log('PASS: Tampered salt rejected');

    // TEST 5: Correct Player A reveal
    console.log('\nTEST 5: Correct Player A reveal');

    const revealA = await submitReveal(playerA, boardA);

    assert.equal(revealA.ok, true);
    assert.equal(revealA.root, boardA.root);

    console.log('PASS: Player A reveal accepted');

    // TEST 6: Correct Player B reveal
    console.log('\nTEST 6: Correct Player B reveal');

    const completeA = waitFor(playerA, 'game_complete');
    const completeB = waitFor(playerB, 'game_complete');

    const revealB = await submitReveal(playerB, boardB);

    assert.equal(revealB.ok, true);
    assert.equal(revealB.root, boardB.root);

    const [finalA, finalB] = await Promise.all([
      completeA,
      completeB
    ]);

    assert.equal(finalA.winner, 0);
    assert.equal(finalB.winner, 0);

    assert.equal(finalA.boards.length, 2);
    assert.equal(finalB.boards.length, 2);

    console.log('PASS: Player B reveal accepted');
    console.log('PASS: Both boards published');
    console.log('\nALL REVEAL TESTS PASSED!');

  } catch (error) {
    console.error('\nTEST FAILED:', error);
    process.exitCode = 1;
    } finally {
    playerA?.close();
    playerB?.close();
    playerC?.close();
  }
}

main();
