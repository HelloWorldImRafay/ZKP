#!/usr/bin/env bash
# Compile both circuits and run a Groth16 setup.
# Needs: circom on PATH, `npm install` done in this folder, internet for the ptau file.
# Bigger boards need a bigger ptau: PTAU_POWER=16 ./build.sh
set -euo pipefail
cd "$(dirname "$0")"

PTAU_POWER="${PTAU_POWER:-14}"
PTAU="ptau/pot${PTAU_POWER}.ptau"
mkdir -p build ptau

if [ ! -f "$PTAU" ]; then
  # If this URL 404s, check the snarkjs README for the current Hermez ptau link.
  curl -L -o "$PTAU" \
    "https://storage.googleapis.com/zkevm/ptau/powersOfTau28_hez_final_${PTAU_POWER}.ptau"
fi

for c in shot setup; do
  circom "$c.circom" --r1cs --wasm --sym -o build -l node_modules
  npx snarkjs groth16 setup "build/$c.r1cs" "$PTAU" "build/${c}_0000.zkey"
  npx snarkjs zkey contribute "build/${c}_0000.zkey" "build/${c}_final.zkey" \
    --name="zk-battleship-$c" -e="$(openssl rand -hex 32)"
  npx snarkjs zkey export verificationkey "build/${c}_final.zkey" "build/${c}_vkey.json"
done

echo "Done. Artifacts in circuits/build"
