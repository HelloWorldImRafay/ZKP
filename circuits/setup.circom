pragma circom 2.1.6;

include "circomlib/circuits/poseidon.circom";

// Proves the committed board is legal in count: every cell is 0 or 1 and
// exactly `shipCells` cells hold a ship, without revealing which ones.
// Stretch goal: also prove ships form straight lines of the legal lengths.
template Setup(depth, shipCells) {
    var n = 1 << depth;

    signal input root;       // public commitment
    signal input ships[n];   // private
    signal input salts[n];   // private

    component leafHash[n];
    signal sum[n + 1];
    sum[0] <== 0;

    signal node[2 * n - 1];
    for (var i = 0; i < n; i++) {
        ships[i] * (ships[i] - 1) === 0;
        leafHash[i] = Poseidon(2);
        leafHash[i].inputs[0] <== ships[i];
        leafHash[i].inputs[1] <== salts[i];
        node[i] <== leafHash[i].out;
        sum[i + 1] <== sum[i] + ships[i];
    }
    sum[n] === shipCells;

    // Build the tree level by level, same left-to-right order as the client.
    component parent[n - 1];
    var start = 0;
    var width = n;
    var out = n;
    var k = 0;
    for (var lvl = 0; lvl < depth; lvl++) {
        for (var j = 0; j < width / 2; j++) {
            parent[k] = Poseidon(2);
            parent[k].inputs[0] <== node[start + 2 * j];
            parent[k].inputs[1] <== node[start + 2 * j + 1];
            node[out + j] <== parent[k].out;
            k++;
        }
        start = out;
        out = out + width / 2;
        width = width / 2;
    }
    node[2 * n - 2] === root;
}

// 4x4 board, ships of length 3 and 2 = 5 ship cells
component main {public [root]} = Setup(4, 5);
