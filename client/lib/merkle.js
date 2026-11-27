
import { getPoseidon } from "./poseidon.js";

const BOARD_SIZE = 16;
const TREE_DEPTH = 4;

export async function buildMerkleTree(ships, salts) {
  if (ships.length !== BOARD_SIZE || salts.length !== BOARD_SIZE) {
    throw new Error("Board and salts must each contain 16 values");
  }

  const poseidon = await getPoseidon();
  const F = poseidon.F;

  // Create the 16 leaf hashes
  const leaves = [];

  for (let i = 0; i < BOARD_SIZE; i++) {
    const ship = BigInt(ships[i]);
    const salt = BigInt(salts[i]);

    if (ship !== 0n && ship !== 1n) {
      throw new Error(`Invalid ship value at cell ${i}`);
    }

    const hash = poseidon([ship, salt]);
    leaves.push(hash);
  }

  // Build all Merkle tree levels
  const levels = [leaves];

  while (levels[levels.length - 1].length > 1) {
    const current = levels[levels.length - 1];
    const next = [];

    for (let i = 0; i < current.length; i += 2) {
      next.push(poseidon([current[i], current[i + 1]]));
    }

    levels.push(next);
  }

  const root = F.toString(levels[TREE_DEPTH][0]);

  return {
    root,
    levels,
    leaves: leaves.map(hash => F.toString(hash))
  };
}

export async function getMerkleProof(levels, cell) {
  if (!Number.isInteger(cell) || cell < 0 || cell >= BOARD_SIZE) {
    throw new Error("Cell must be an integer between 0 and 15");
  }

  if (
    !Array.isArray(levels) ||
    levels.length !== TREE_DEPTH + 1 ||
    levels.some((level, index) => level.length !== BOARD_SIZE / (2 ** index))
  ) {
    throw new Error("Invalid Merkle tree levels");
  }

  const poseidon = await getPoseidon();
  const F = poseidon.F;

  const siblings = [];
  let index = cell;

  for (let level = 0; level < TREE_DEPTH; level++) {
    siblings.push(
      F.toString(levels[level][index ^ 1])
    );

    index = Math.floor(index / 2);
  }

  return siblings;
}
