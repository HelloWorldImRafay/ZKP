
import assert from "node:assert/strict";
import { buildMerkleTree } from "./lib/merkle.js";
import { generateShotProof } from "./lib/shotProof.js";

const ships = Array.from(
  { length: 16 },
  (_, i) => i === 5 ? 1 : 0
);

const salts = Array.from(
  { length: 16 },
  (_, i) => 100 + i
);

console.log("Building Merkle tree...");

const tree = await buildMerkleTree(ships, salts);

console.log("Generating HIT proof through utility...");

const hit = await generateShotProof({
  ships,
  salts,
  levels: tree.levels,
  cell: 5,
  turn: 1,
  gameId: 123,
  wasmPath: "./public/zk/shot.wasm",
  zkeyPath: "./public/zk/shot_final.zkey"
});

assert.equal(hit.answer, 1);
assert.deepEqual(
  hit.publicSignals,
  [tree.root, "5", "1", "123", "1"]
);

console.log("HIT PROOF PASSED");

console.log("Generating MISS proof through utility...");

const miss = await generateShotProof({
  ships,
  salts,
  levels: tree.levels,
  cell: 6,
  turn: 2,
  gameId: 123,
  wasmPath: "./public/zk/shot.wasm",
  zkeyPath: "./public/zk/shot_final.zkey"
});

assert.equal(miss.answer, 0);
assert.deepEqual(
  miss.publicSignals,
  [tree.root, "6", "2", "123", "0"]
);

console.log("MISS PROOF PASSED");
console.log("SHOT UTILITY TEST PASSED");
