
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { keygen, prove } from '../../shared/schnorr.js';
import { revokePublicKey } from '../src/index.js';
import db from '../src/database/adapter.js';

const SERVER_URL = 'http://localhost:8080';
const WS_URL = 'ws://localhost:8080';

function waitFor(ws, expectedType, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMessage);
      reject(new Error(`Timeout waiting for ${expectedType}`));
    }, timeoutMs);

    function onMessage(raw) {
      const message = JSON.parse(raw.toString());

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

async function loginPlayer(ws, pk, sk) {
  const response = await fetch(`${SERVER_URL}/api/nonce`);
  assert.equal(response.ok, true);

  const { nonce } = await response.json();
  const proof = prove(sk, nonce);

  const loginPromise = waitFor(ws, 'login');

  ws.send(JSON.stringify({
    type: 'login',
    pk,
    nonce,
    proof
  }));

  return loginPromise;
}

async function main() {
  let playerA;

  const { sk, pk } = keygen();

  try {
    console.log('Connecting player...');

    playerA = await connectPlayer();

    // TEST 1: A new public key should authenticate.
    console.log('\nTEST 1: Normal login');

    const firstLogin = await loginPlayer(playerA, pk, sk);

    assert.equal(firstLogin.ok, true);

    console.log('PASS: Player authenticated successfully');

    // TEST 2: Revoke the public key.
    console.log('\nTEST 2: Revoke public key');

    await revokePublicKey(pk, 'Banlist persistence test');

    const storedKey = await db.prepare(`
      SELECT "publicKey", reason
      FROM banlist
      WHERE "publicKey" = ?
    `).get(pk);

    assert.ok(storedKey);
    assert.equal(storedKey.reason, 'Banlist persistence test');

    console.log('PASS: Public key stored in database banlist');

    // TEST 3: The revoked key must not authenticate again.
    console.log('\nTEST 3: Revoked key login');

    const secondLogin = await loginPlayer(playerA, pk, sk);

    assert.equal(secondLogin.ok, false);
    assert.equal(secondLogin.reason, 'revoked key');

    console.log('PASS: Revoked key rejected');

    console.log('\nALL BANLIST TESTS PASSED!');

  } catch (error) {
    console.error('\nTEST FAILED:', error);
    process.exitCode = 1;
  } finally {
    playerA?.close();
    await db.close();
  }
}

main();
