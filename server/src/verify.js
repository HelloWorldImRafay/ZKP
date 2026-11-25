// Server-side Groth16 verification of shot answers and board setup proofs.
// The server only ever sees public signals and proofs, never boards.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as snarkjs from 'snarkjs';

const buildDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../circuits/build');
const loadKey = (name) => JSON.parse(readFileSync(path.join(buildDir, `${name}_vkey.json`), 'utf8'));

let shotKey, setupKey;

// Public signal order for shot: [root, cell, turn, gameId, answer]
export async function verifyShot(proof, publicSignals) {
  shotKey ??= loadKey('shot');
  return snarkjs.groth16.verify(shotKey, publicSignals, proof);
}

// Public signal order for setup: [root]
export async function verifySetup(proof, publicSignals) {
  setupKey ??= loadKey('setup');
  return snarkjs.groth16.verify(setupKey, publicSignals, proof);
}
