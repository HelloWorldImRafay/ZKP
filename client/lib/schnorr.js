
// Schnorr identification, made non-interactive with Fiat-Shamir.
// Group operations and hashing come from audited libraries (@noble/*).
// Statement proved: "I know x such that X = x*G", bound to a server nonce.

import { secp256k1 } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";
import {
  bytesToHex,
  concatBytes,
  utf8ToBytes
} from "@noble/hashes/utils.js";

const P = secp256k1.Point;
const N = secp256k1.Point.Fn.ORDER;

const toBig = bytes => BigInt("0x" + bytesToHex(bytes));

function challenge(pkBytes, RBytes, nonce) {
  const h = sha256(
    concatBytes(
      utf8ToBytes("zk-battleship-schnorr-v1"),
      pkBytes,
      RBytes,
      utf8ToBytes(nonce)
    )
  );

  return toBig(h) % N;
}

// Generate a private/public key pair.
export function keygen() {
  const sk = secp256k1.utils.randomSecretKey();
  const pk = secp256k1.getPublicKey(sk, true);

  return {
    sk,
    pk: bytesToHex(pk)
  };
}

// Derive the public key from an existing private key.
export function publicKeyFromPrivateKey(sk) {
  return bytesToHex(secp256k1.getPublicKey(sk, true));
}

// Prover: commit R = rG, challenge c = H(domain, X, R, nonce),
// response s = r + c*x mod n.
export function prove(sk, nonce) {
  const x = toBig(sk);
  const r = toBig(secp256k1.utils.randomSecretKey());

  const pk = secp256k1.getPublicKey(sk, true);
  const R = P.BASE.multiply(r).toBytes(true);

  const c = challenge(pk, R, nonce);
  const s = (r + c * x) % N;

  return {
    R: bytesToHex(R),
    s: s.toString(16)
  };
}

// Verifier: accept iff s*G == R + c*X.
export function verify(pkHex, nonce, proof) {
  try {
    if (
      typeof pkHex !== "string" ||
      typeof nonce !== "string" ||
      !proof ||
      typeof proof.R !== "string" ||
      typeof proof.s !== "string" ||
      !/^[0-9a-f]+$/i.test(proof.s)
    ) {
      return false;
    }

    const X = P.fromHex(pkHex);
    const R = P.fromHex(proof.R);
    const s = BigInt("0x" + proof.s);

    if (s <= 0n || s >= N) return false;

    const c = challenge(
      X.toBytes(true),
      R.toBytes(true),
      nonce
    );

    if (c === 0n) return false;

    return P.BASE.multiply(s).equals(
      R.add(X.multiply(c))
    );
  } catch {
    return false;
  }
}
