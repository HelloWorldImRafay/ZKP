
import { groth16 } from "snarkjs";
import { getPoseidon } from "./poseidon.js";
import { getMerkleProof } from "./merkle.js";

export async function generateShotProof({
  ships,
  salts,
  levels,
  cell,
  turn,
  gameId,
  wasmPath = "/zk/shot.wasm",
  zkeyPath = "/zk/shot_final.zkey"
}) {
  // Validate the targeted cell.
  if (!Number.isInteger(cell) || cell < 0 || cell >= 16) {
    throw new Error("Cell must be between 0 and 15");
  }

  // Validate the private board.
  if (
    !Array.isArray(ships) ||
    !Array.isArray(salts) ||
    ships.length !== 16 ||
    salts.length !== 16
  ) {
    throw new Error("Board and salts must each contain 16 values");
  }

  if (!ships.every(ship => Number(ship) === 0 || Number(ship) === 1)) {
    throw new Error("Every ship cell must be either 0 or 1");
  }

  // Validate the turn.
  if (!Number.isSafeInteger(Number(turn)) || Number(turn) < 1) {
    throw new Error("Turn must be a positive safe integer");
  }

  // Server game IDs are 32-character hexadecimal strings.
  if (
    typeof gameId !== "string" ||
    !/^[0-9a-fA-F]{32}$/.test(gameId)
  ) {
    throw new Error("Invalid game ID");
  }

  // Match the exact conversion performed by the server.
  const gameIdForCircuit = BigInt("0x" + gameId).toString();

  // Validate the Merkle tree levels: 16, 8, 4, 2, 1.
  if (
    !Array.isArray(levels) ||
    levels.length !== 5 ||
    levels.some((level, index) =>
      !Array.isArray(level) ||
      level.length !== 16 / (2 ** index)
    )
  ) {
    throw new Error("Invalid Merkle tree");
  }

  const poseidon = await getPoseidon();
  const F = poseidon.F;

  // Obtain the four siblings for the selected leaf.
  const siblings = await getMerkleProof(levels, cell);

  // Determine the truthful answer from the private board.
  const answer = Number(ships[cell]);

  const input = {
    root: F.toString(levels[4][0]),
    cell: String(cell),
    turn: String(turn),
    gameId: gameIdForCircuit,
    answer: String(answer),
    ship: String(ships[cell]),
    salt: String(salts[cell]),
    siblings
  };

  const { proof, publicSignals } = await groth16.fullProve(
    input,
    wasmPath,
    zkeyPath
  );

  return {
    proof,
    publicSignals,
    answer,
    cell
  };
}
