pragma circom 2.1.6;

include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/bitify.circom";
include "circomlib/circuits/mux1.circom";

// Merkle path check. `index` selects left/right at each level.
template MerklePath(depth) {
    signal input leaf;
    signal input index;
    signal input siblings[depth];
    signal output root;

    component bits = Num2Bits(depth);   // also forces index < 2^depth
    bits.in <== index;

    component mux[depth];
    component hasher[depth];
    signal cur[depth + 1];
    cur[0] <== leaf;

    for (var i = 0; i < depth; i++) {
        mux[i] = MultiMux1(2);
        mux[i].c[0][0] <== cur[i];
        mux[i].c[0][1] <== siblings[i];
        mux[i].c[1][0] <== siblings[i];
        mux[i].c[1][1] <== cur[i];
        mux[i].s <== bits.out[i];

        hasher[i] = Poseidon(2);
        hasher[i].inputs[0] <== mux[i].out[0];
        hasher[i].inputs[1] <== mux[i].out[1];
        cur[i + 1] <== hasher[i].out;
    }
    root <== cur[depth];
}

// Proves: under the committed `root`, the cell at position `cell` holds
// ship bit `answer`. `turn` and `gameId` are public so a proof is bound to
// one shot in one game and cannot be replayed.
template Shot(depth) {
    // public
    signal input root;
    signal input cell;
    signal input turn;
    signal input gameId;
    signal input answer;
    // private
    signal input ship;
    signal input salt;
    signal input siblings[depth];

    ship * (ship - 1) === 0;      // ship is 0 or 1
    answer === ship;              // claimed answer equals the committed bit

    component leafHash = Poseidon(2);
    leafHash.inputs[0] <== ship;
    leafHash.inputs[1] <== salt;

    component path = MerklePath(depth);
    path.leaf <== leafHash.out;
    path.index <== cell;
    for (var i = 0; i < depth; i++) {
        path.siblings[i] <== siblings[i];
    }
    path.root === root;

    // Keep turn and gameId in the constraint system.
    signal turnSq;
    signal gameSq;
    turnSq <== turn * turn;
    gameSq <== gameId * gameId;
}

// 4 levels = 16 cells (4x4 board)
component main {public [root, cell, turn, gameId, answer]} = Shot(4);
