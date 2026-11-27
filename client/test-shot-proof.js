
import assert from "node:assert/strict";
import { groth16 } from "snarkjs";
import { buildMerkleTree, getMerkleProof } from "./lib/merkle.js";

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

const cell = 6;
const siblings = await getMerkleProof(tree.levels, cell);
const answer = String(ships[cell]);

const input = {
  root: tree.root,
  cell: String(cell),
  turn: "1",
  gameId: "123",
  answer,
  ship: answer,
  salt: String(salts[cell]),
  siblings
};

console.log("Generating shot proof...");

const { proof, publicSignals } = await groth16.fullProve(
  input,
  "./public/zk/shot.wasm",
  "./public/zk/shot_final.zkey"
);

console.log("Proof generated!");
console.log("Public signals:", publicSignals);

assert.equal(publicSignals.length, 5);
assert.deepEqual(
  publicSignals,
  [tree.root, "5", "1", "123", "1"]
);

console.log("SHOT PROOF TEST PASSED");
