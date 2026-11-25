
import assert from 'node:assert/strict';
import { buildPoseidon } from 'circomlibjs';
import { groth16 } from 'snarkjs';

// Initialize Poseidon
const poseidon = await buildPoseidon();
const F = poseidon.F;

// Create a 4x4 board with exactly 5 ship cells
const ships = [];
const salts = [];

for (let i = 0; i < 16; i++) {
  ships.push(i < 5 ? 1 : 0);
  salts.push(String(100 + i));
}

console.log('Created board with 16 cells and 5 ship cells');

// Build Merkle tree leaves
let level = [];

for (let i = 0; i < 16; i++) {
  const hash = poseidon([
    BigInt(ships[i]),
    BigInt(salts[i])
  ]);

  level.push(hash);
}

// Build tree
while (level.length > 1) {
  const next = [];

  for (let i = 0; i < level.length; i += 2) {
    next.push(poseidon([level[i], level[i + 1]]));
  }

  level = next;
}

const root = F.toString(level[0]);

console.log('Merkle root:', root);

// Prepare circuit inputs
const input = {
  root,
  ships: ships.map(String),
  salts
};

// Generate proof
console.log('\nGenerating setup proof...');

const { proof, publicSignals } = await groth16.fullProve(
  input,
  'build/setup_js/setup.wasm',
  'build/setup_final.zkey'
);

console.log('Proof generated successfully');

// Verify proof
const vkey = JSON.parse(
  await (await import('node:fs/promises')).readFile(
    'build/setup_vkey.json',
    'utf8'
  )
);

const valid = await groth16.verify(
  vkey,
  publicSignals,
  proof
);

assert.equal(valid, true);
assert.equal(publicSignals.length, 1);
assert.equal(publicSignals[0], root);

console.log('VALID SETUP PROOF: PASSED');

// Test invalid board with only 4 ship cells
console.log('\nTesting invalid board...');

const invalidShips = [...ships];
invalidShips[4] = 0;

const invalidInput = {
  root,
  ships: invalidShips.map(String),
  salts
};

await assert.rejects(
  () => groth16.fullProve(
    invalidInput,
    'build/setup_js/setup.wasm',
    'build/setup_final.zkey'
  )
);

console.log('INVALID BOARD: REJECTED');

console.log('\nALL SETUP TESTS PASSED!');
