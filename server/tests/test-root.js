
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

// Resolve circuit files relative to this test file
const WASM_PATH = path.resolve(
  __dirname,
  '../../circuits/build/setup_js/setup.wasm'
);

const ZKEY_PATH = path.resolve(
  __dirname,
  '../../circuits/build/setup_final.zkey'
);

// Initialize Poseidon
const poseidon = await buildPoseidon();
const F = poseidon.F;

function waitFor(ws, expectedType, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMessage);
      reject(new Error(`Timeout waiting for ${expectedType}`));
    }, timeoutMs);

    function onMessage(raw) {
      let message;

      try {
        message = JSON.parse(raw.toString());
      } catch {
        return;
      }

      console.log('Received:', message);

      if (message.type === 'error') {
        clearTimeout(timer);
        ws.off('message', onMessage);
        reject(new Error(message.reason));
        return;
      }

      if (
        message.type === expectedType &&
        (expectedType !== 'root_accepted' || message.ok === true)
      ) {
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
  console.log(`\n${name}: Authenticating...`);

  const response = await fetch(`${HTTP_URL}/api/nonce`);

  if (!response.ok) {
    throw new Error(`Nonce request failed for ${name}`);
  }

  const { nonce } = await response.json();

  const { sk, pk } = keygen();
  const proof = prove(sk, nonce);

  const loginPromise = waitFor(ws, 'login');

  ws.send(JSON.stringify({
    type: 'login',
    pk,
    nonce,
    proof
  }));

  const result = await loginPromise;

  if (!result.ok) {
    throw new Error(`${name} login failed`);
  }

  console.log(`${name}: LOGIN SUCCESSFUL`);
}

async function createSetupProof(shipPositions, saltOffset) {
  const ships = [];
  const salts = [];

  for (let i = 0; i < 16; i++) {
    ships.push(shipPositions.includes(i) ? 1 : 0);
    salts.push(String(saltOffset + i));
  }

  // Build Merkle tree leaves
  let level = [];

  for (let i = 0; i < 16; i++) {
    level.push(
      poseidon([BigInt(ships[i]), BigInt(salts[i])])
    );
  }

  // Build Merkle tree
  while (level.length > 1) {
    const next = [];

    for (let i = 0; i < level.length; i += 2) {
      next.push(poseidon([level[i], level[i + 1]]));
    }

    level = next;
  }

  const root = F.toString(level[0]);

  // Generate Groth16 setup proof
  console.log('Generating Groth16 proof...');

  const { proof, publicSignals } = await groth16.fullProve(
    {
      root,
      ships: ships.map(String),
      salts
    },
    WASM_PATH,
    ZKEY_PATH
  );

  if (
    publicSignals.length !== 1 ||
    publicSignals[0] !== root
  ) {
    throw new Error('Setup proof public signals mismatch');
  }

  return { root, proof };
}

async function main() {
  let playerA;
  let playerB;

  try {
    console.log('Connecting two players...');

    playerA = await connectPlayer();
    playerB = await connectPlayer();

    await loginPlayer(playerA, 'Player A');
    await loginPlayer(playerB, 'Player B');

    // Join the same room
    const roomId = `root-test-${Date.now()}`;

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

    if (roomA.gameId !== roomB.gameId) {
      throw new Error('Players received different game IDs');
    }

    console.log('\nBOTH PLAYERS JOINED SUCCESSFULLY');

    // Generate separate valid board proofs
    console.log('\nGenerating Player A setup proof...');
    const boardA = await createSetupProof([0, 1, 2, 3, 4], 100);
    console.log('Player A proof generated.');

    console.log('\nGenerating Player B setup proof...');
    const boardB = await createSetupProof([5, 6, 7, 8, 9], 200);
    console.log('Player B proof generated.');

    // Listen before sending messages
    const acceptedA = waitFor(playerA, 'root_accepted');
    const acceptedB = waitFor(playerB, 'root_accepted');

    const opponentRootA = waitFor(playerA, 'opponent_root');
    const opponentRootB = waitFor(playerB, 'opponent_root');

    const gameStartA = waitFor(playerA, 'game_start');
    const gameStartB = waitFor(playerB, 'game_start');

    // Submit both commitments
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

    // Check server responses
    const [ackA, ackB] = await Promise.all([
      acceptedA,
      acceptedB
    ]);

    console.log('\nPLAYER A ROOT:', ackA.ok ? 'ACCEPTED' : 'REJECTED');
    console.log('PLAYER B ROOT:', ackB.ok ? 'ACCEPTED' : 'REJECTED');

    const [opponentA, opponentB] = await Promise.all([
      opponentRootA,
      opponentRootB
    ]);

    if (
      opponentA.root !== boardB.root ||
      opponentB.root !== boardA.root
    ) {
      throw new Error('Opponent received incorrect root');
    }

    const [startA, startB] = await Promise.all([
      gameStartA,
      gameStartB
    ]);

    if (
      startA.gameId !== startB.gameId ||
      startA.roots[0] !== boardA.root ||
      startA.roots[1] !== boardB.root
    ) {
      throw new Error('Game start data mismatch');
    }

    console.log('\n--- ROOT TEST RESULTS ---');
    console.log('Player A root:', boardA.root);
    console.log('Player B root:', boardB.root);
    console.log('Shared game ID:', startA.gameId);

    console.log('\nSUCCESS: BOTH ROOTS VERIFIED!');
    console.log('SUCCESS: GAME STARTED FOR BOTH PLAYERS!');
    console.log('\nALL ROOT TESTS PASSED!');

  } catch (error) {
    console.error('\nTEST FAILED:', error);
    process.exitCode = 1;
  } finally {
    playerA?.close();
    playerB?.close();
  }
}

main();

