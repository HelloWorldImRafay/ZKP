
import WebSocket from 'ws';
import { keygen, prove } from '../../shared/schnorr.js';

const HTTP_URL = 'http://localhost:8080';
const WS_URL = 'ws://localhost:8080';

function waitFor(ws, expectedType, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMessage);
      reject(new Error(`Timeout waiting for ${expectedType}`));
    }, timeoutMs);

    function onMessage(raw) {
      const message = JSON.parse(raw.toString());

      if (message.type === 'error') {
        clearTimeout(timer);
        ws.off('message', onMessage);
        reject(new Error(message.reason));
        return;
      }

      if (message.type === expectedType) {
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

async function loginPlayer(ws) {
  const response = await fetch(`${HTTP_URL}/api/nonce`);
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
    throw new Error('Login failed');
  }

  return pk;
}

async function joinRoom(ws, roomId) {
  const waitingPromise = waitFor(ws, 'room_waiting');

  ws.send(JSON.stringify({
    type: 'join',
    roomId
  }));

  return waitingPromise;
}

async function main() {
  let playerA;
  let playerB;
  let playerC;

  try {
    // TEST 1: Disconnect while waiting
    console.log('\nTEST 1: Waiting player disconnects');

    const waitingRoom = `waiting-${Date.now()}`;

    playerA = await connectPlayer();
    await loginPlayer(playerA);
    await joinRoom(playerA, waitingRoom);

    console.log('Player A joined and is waiting.');

    playerA.close();
    await new Promise(resolve => playerA.once('close', resolve));

    console.log('Player A disconnected.');

    // A new player should be able to create the same room again
    playerB = await connectPlayer();
    await loginPlayer(playerB);
    await joinRoom(playerB, waitingRoom);

    console.log('PASS: Waiting room was cleaned up.');

    playerB.close();
    await new Promise(resolve => playerB.once('close', resolve));
    playerB = null;

    // TEST 2: Disconnect during an active game
    console.log('\nTEST 2: Active player disconnects');

    const activeRoom = `active-${Date.now()}`;

    playerA = await connectPlayer();
    playerB = await connectPlayer();

    await loginPlayer(playerA);
    await loginPlayer(playerB);

    await joinRoom(playerA, activeRoom);

    const readyA = waitFor(playerA, 'room_ready');
    const readyB = waitFor(playerB, 'room_ready');

    playerB.send(JSON.stringify({
      type: 'join',
      roomId: activeRoom
    }));

    await Promise.all([readyA, readyB]);

    console.log('Both players joined. Game is active.');

    const disconnectNotice = waitFor(
      playerB,
      'opponent_disconnected'
    );

    playerA.close();

    const notice = await disconnectNotice;

    console.log('Received:', notice);

    if (notice.roomId !== activeRoom) {
      throw new Error('Incorrect room notification');
    }

    console.log('PASS: Opponent was notified of disconnection.');

    console.log('\nALL DISCONNECT TESTS PASSED!');

  } catch (error) {
    console.error('\nTEST FAILED:', error.message);
    process.exitCode = 1;
  } finally {
    playerA?.close();
    playerB?.close();
    playerC?.close();
  }
}

main();
