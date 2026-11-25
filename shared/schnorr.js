// Schnorr identification, made non-interactive with Fiat-Shamir.
// Group operations and hashing come from audited libraries (@noble/*).
// Statement proved: "I know x such that X = x*G", bound to a server nonce.
import { secp256k1 } from '@noble/curves/secp256k1';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, concatBytes, utf8ToBytes } from '@noble/hashes/utils';

const P = secp256k1.ProjectivePoint;
const N = secp256k1.CURVE.n;

const toBig = (bytes) => BigInt('0x' + bytesToHex(bytes));

function challenge(pkBytes, RBytes, nonce) {
  const h = sha256(
    concatBytes(utf8ToBytes('zk-battleship-schnorr-v1'), pkBytes, RBytes, utf8ToBytes(nonce))
  );
  return toBig(h) % N;
}

export function keygen() {
  const sk = secp256k1.utils.randomPrivateKey();
  const pk = secp256k1.getPublicKey(sk, true);
  return { sk, pk: bytesToHex(pk) };
}

// Prover: commit R = rG, challenge c = H(domain, X, R, nonce), response s = r + c*x mod n.
export function prove(sk, nonce) {
  const x = toBig(sk);
  const r = toBig(secp256k1.utils.randomPrivateKey());
  const pk = secp256k1.getPublicKey(sk, true);
  const R = P.BASE.multiply(r).toRawBytes(true);
  const c = challenge(pk, R, nonce);
  const s = (r + c * x) % N;
  return { R: bytesToHex(R), s: s.toString(16) };
}

// Verifier: accept iff s*G == R + c*X.
export function verify(pkHex, nonce, proof) {
  try {
    const X = P.fromHex(pkHex);
    const R = P.fromHex(proof.R);
    const s = BigInt('0x' + proof.s);
    if (s <= 0n || s >= N) return false;
    const c = challenge(X.toRawBytes(true), R.toRawBytes(true), nonce);
    if (c === 0n) return false;
    return P.BASE.multiply(s).equals(R.add(X.multiply(c)));
  } catch {
    return false;
  }
}
