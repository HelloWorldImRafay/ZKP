
import { generateSalts, validateBoard } from "./board.js";
import { generateSetupProof } from "./setupProof.js";

export async function prepareBoard(
  ships,
  {
    wasmPath = "/zk/setup.wasm",
    zkeyPath = "/zk/setup_final.zkey"
  } = {}
) {
  // 1. Validate the board.
  const validation = validateBoard(ships);

  if (!validation.valid) {
    throw new Error(validation.reason);
  }

  // 2. Generate random salts.
  const salts = generateSalts();

  // 3. Generate Merkle tree and setup proof.
  const result = await generateSetupProof(ships, salts, {
    wasmPath,
    zkeyPath
  });

  // 4. Return the complete private board package.
  return {
    ships: [...ships],
    salts,
    tree: result.tree,
    root: result.root,
    proof: result.proof,
    publicSignals: result.publicSignals
  };
}
