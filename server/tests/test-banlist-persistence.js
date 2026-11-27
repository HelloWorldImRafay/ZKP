
import assert from 'node:assert/strict';
import fs from 'node:fs';
import WebSocket from 'ws';
import { keygen, prove } from '../../shared/schnorr.js';
import db from '../src/database/adapter.js';

const SERVER_URL = 'http://localhost:8080';
const WS_URL = 'ws://localhost:8080';
const FIXTURE = '/tmp/zk-battleship-banlist-fixture.json';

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

async function prepare() {
  console.log('Generating test key pair...');

  const { sk, pk } = keygen();

  await db.prepare(`
    INSERT INTO banlist ("publicKey", reason)
    VALUES (?, ?)
    ON CONFLICT ("publicKey") DO NOTHING
  `).run(pk, 'Restart persistence test');

  fs.writeFileSync(FIXTURE, JSON.stringify({
    pk,
    sk: Buffer.from(sk).toString('hex')
  }));

  console.log('PASS: Public key stored in database');
  console.log('PASS: Test key pair saved temporarily');
  console.log('\nRestart your server before running the verify phase.');
}

async function verify() {
  assert.ok(fs.existsSync(FIXTURE), 'Test fixture not found');

  const { pk, sk: privateKeyHex } =
    JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));

  const sk = Uint8Array.from(
    Buffer.from(privateKeyHex, 'hex')
  );

  console.log('Connecting to restarted server...');

  const ws = new WebSocket(WS_URL);

  try {
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });

    console.log('Connected successfully');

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

    const result = await loginPromise;

    assert.equal(result.ok, false);
    assert.equal(result.reason, 'revoked key');

    console.log('\nPASS: Same public key rejected after server restart');
    console.log('\nALL PERSISTENCE TESTS PASSED!');

  } finally {
    ws.close();
    await db.close();
  }
}

async function main() {
  try {
    if (process.argv[2] === 'prepare') {
      await prepare();
    } else if (process.argv[2] === 'verify') {
      await verify();
    } else {
      throw new Error(
        'Use: node test-banlist-persistence.js prepare|verify'
      );
    }
  } catch (error) {
    console.error('\nTEST FAILED:', error);
    process.exitCode = 1;
  } finally {
    if (process.argv[2] === 'prepare') {
      await db.close();
    }
  }
}

main();
