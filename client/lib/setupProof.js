
import { groth16 } from "snarkjs";
import { buildMerkleTree } from "./merkle.js";
import { validateBoard } from "./board.js";

export async function generateSetupProof(
  ships,
  salts,
  {
    wasmPath = "/zk/setup.wasm",
    zkeyPath = "/zk/setup_final.zkey"
  } = {}
) {
  // Validate board.
  const validation = validateBoard(ships);

  if (!validation.valid) {
    throw new Error(validation.reason);
  }

  // Validate salts.
  if (!Array.isArray(salts) || salts.length !== 16) {
    throw new Error("Exactly 16 salts are required");
  }

  try {
    salts.forEach(salt => {
      const value = BigInt(salt);

      if (value < 0n) {
        throw new Error("Salt values cannot be negative");
      }
    });
  } catch {
    throw new Error("Every salt must be a valid non-negative integer");
  }

  // Build the Poseidon Merkle tree.
  const tree = await buildMerkleTree(ships, salts);

  // Prepare private circuit inputs.
  const input = {
    root: tree.root,
    ships: ships.map(String),
    salts: salts.map(String)
  };

  // Generate Groth16 proof.
  const { proof, publicSignals } = await groth16.fullProve(
    input,
    wasmPath,
    zkeyPath
  );

  return {
    proof,
    publicSignals,
    root: tree.root,
    tree
  };
}
