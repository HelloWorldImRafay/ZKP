# Client

Create the Next.js app here (run from the repo root):

```bash
npx create-next-app@latest client --ts --app --no-src-dir
```

Then:
- copy `circuits/build/shot_js/shot.wasm` and `circuits/build/shot_final.zkey` into `client/public/zk/` (same for `setup`)
- `npm i snarkjs circomlibjs @noble/curves @noble/hashes`
- import `../shared/schnorr.js` or copy it into `client/lib/`
