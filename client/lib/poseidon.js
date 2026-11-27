
import { buildPoseidon } from "circomlibjs";

let poseidonInstance = null;

export async function getPoseidon() {
  if (!poseidonInstance) {
    poseidonInstance = await buildPoseidon();
  }

  return poseidonInstance;
}

export async function hashPoseidon(values) {
  const poseidon = await getPoseidon();

  const result = poseidon(
    values.map(value => BigInt(value))
  );

  return poseidon.F.toString(result);
}
