
import WebSocket from 'ws';
import { keygen, prove } from '../../shared/schnorr.js';

const SERVER_URL = 'http://localhost:8080';
const WS_URL = 'ws://localhost:8080';

function waitFor(ws, expectedType) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      ws.off('message', onMessage);
      reject(new Error(`Timeout waiting for ${expectedType}`));
    }, 5000);

    function onMessage(raw) {
      const message = JSON.parse(raw.toString());

      console.log('Received:', message);

      if (message.type === 'error') {
        clearTimeout(timeout);
        ws.off('message', onMessage);
        reject(new Error(message.reason));
        return;
      }

      if (message.type === expectedType) {
        clearTimeout(timeout);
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

async function loginPlayer(ws, playerName) {
  console.log(`\n${playerName}: Requesting nonce...`);

  const response = await fetch(`${SERVER_URL}/api/nonce`);
  const { nonce } = await response.json();

  const { sk, pk } = keygen();
  const proof = prove(sk, nonce);

  const loginResponse = waitFor(ws, 'login');

  ws.send(JSON.stringify({
    type: 'login',
    pk,
    nonce,
    proof
  }));

  const result = await loginResponse;

  if (!result.ok) {
    throw new Error(`${playerName} login failed`);
  }

  console.log(`${playerName}: LOGIN SUCCESSFUL`);

  return pk;
}

async function main() {
  let playerA;
  let playerB;

  try {
    console.log('Connecting two players...');

    playerA = await connectPlayer();
    playerB = await connectPlayer();

    console.log('Both players connected!');

    await loginPlayer(playerA, 'Player A');
    await loginPlayer(playerB, 'Player B');

    const roomId = `test-${Date.now()}`;

    console.log(`\nJoining room: ${roomId}`);

    // Player A joins first
    const waitingPromise = waitFor(playerA, 'room_waiting');

    playerA.send(JSON.stringify({
      type: 'join',
      roomId
    }));

    await waitingPromise;

    console.log('Player A is waiting for an opponent.');

    // Listen for both ready messages before Player B joins
    const readyA = waitFor(playerA, 'room_ready');
    const readyB = waitFor(playerB, 'room_ready');

    // Player B joins the same room
    playerB.send(JSON.stringify({
      type: 'join',
      roomId
    }));

    const [resultA, resultB] = await Promise.all([
      readyA,
      readyB
    ]);

    console.log('\n--- ROOM TEST RESULTS ---');

    console.log('Player A index:', resultA.playerIndex);
    console.log('Player B index:', resultB.playerIndex);

    console.log('Player A gameId:', resultA.gameId);
    console.log('Player B gameId:', resultB.gameId);

    if (
      resultA.gameId === resultB.gameId &&
      resultA.playerIndex === 0 &&
      resultB.playerIndex === 1
    ) {
      console.log('\nSUCCESS: BOTH PLAYERS JOINED THE SAME ROOM!');
    } else {
      throw new Error('Room pairing verification failed');
    }

  } catch (error) {
    console.error('\nTEST FAILED:', error.message);
    process.exitCode = 1;
  } finally {
    playerA?.close();
    playerB?.close();
  }
}

main();
