
import assert from "node:assert/strict";
import {
  savePrivateBoard,
  loadPrivateBoard,
  deletePrivateBoard
} from "./lib/boardStorage.js";
import { buildMerkleTree } from "./lib/merkle.js";

const password = "BoardPassword123!";

const ships = [
  1, 1, 1, 0,
  0, 0, 0, 0,
  1, 1, 0, 0,
  0, 0, 0, 0
];

const salts = Array.from(
  { length: 16 },
  (_, i) => String(100 + i)
);

console.log("Starting board storage tests...");

// Build the Merkle commitment.
const tree = await buildMerkleTree(ships, salts);

// Create a test board package.
const board = {
  ships,
  salts,
  root: tree.root,
  proof: { testProof: "example" },
  publicSignals: [tree.root]
};

// TEST 1: Save board.
await savePrivateBoard(board, password);
console.log("PASS: Board encrypted and saved");

// TEST 2: Restore board.
const restored = await loadPrivateBoard(password);

assert.deepEqual(restored.ships, ships);
assert.deepEqual(restored.salts, salts);
assert.equal(restored.root, tree.root);

console.log("PASS: Board restored correctly");

// TEST 3: Reconstruct Merkle tree.
assert.equal(restored.tree.levels.length, 5);
assert.equal(restored.tree.root, tree.root);

console.log("PASS: Merkle tree reconstructed");

// TEST 4: Reject incorrect password.
await assert.rejects(
  () => loadPrivateBoard("WrongPassword123!"),
  /Incorrect password or corrupted board/
);

console.log("PASS: Incorrect password rejected");

// TEST 5: Delete board.
await deletePrivateBoard();

await assert.rejects(
  () => loadPrivateBoard(password),
  /No saved board exists/
);

console.log("PASS: Board deletion");

console.log("\nALL BOARD STORAGE TESTS PASSED");
