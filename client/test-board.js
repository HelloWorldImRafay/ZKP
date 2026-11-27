
import assert from "node:assert/strict";

import {
  createEmptyBoard,
  generateSalts,
  validateBoard
} from "./lib/board.js";

console.log("Starting board tests...");

// TEST 1: Empty board
const board = createEmptyBoard();

assert.equal(board.length, 16);
assert.ok(board.every(cell => cell === 0));

console.log("PASS: Empty board creation");

// TEST 2: Valid board with exactly 5 ships
const validBoard = [
  1, 1, 1, 0,
  0, 0, 0, 0,
  1, 1, 0, 0,
  0, 0, 0, 0
];

const validResult = validateBoard(validBoard);

assert.equal(validResult.valid, true);

console.log("PASS: Valid board accepted");

// TEST 3: Invalid ship count
const invalidBoard = [
  1, 1, 1, 0,
  0, 0, 0, 0,
  1, 0, 0, 0,
  0, 0, 0, 0
];

const invalidResult = validateBoard(invalidBoard);

assert.equal(invalidResult.valid, false);

console.log("PASS: Invalid ship count rejected");

// TEST 4: Invalid cell value
const invalidCellBoard = [...validBoard];
invalidCellBoard[0] = 2;

assert.equal(validateBoard(invalidCellBoard).valid, false);

console.log("PASS: Invalid cell value rejected");

// TEST 5: Incorrect board length
assert.equal(validateBoard([0, 1, 0]).valid, false);

console.log("PASS: Incorrect board length rejected");

// TEST 6: Generate random salts
const salts = generateSalts();

assert.equal(salts.length, 16);

console.log("PASS: Sixteen salts generated");

// TEST 7: Check salt uniqueness
assert.equal(new Set(salts).size, 16);

console.log("PASS: All salts are unique");

// TEST 8: Check salts are valid non-negative integers
assert.ok(salts.every(salt => /^\d+$/.test(salt)));

console.log("PASS: Salts have valid integer format");

console.log("\nALL BOARD TESTS PASSED");
