
"use client";

import { useCallback, useEffect, useState } from "react";

import {
  createWallet,
  unlockWallet,
  walletExists
} from "../lib/wallet.js";

import {
  savePrivateBoard,
  loadPrivateBoard,
  deletePrivateBoard
} from "../lib/boardStorage.js";

import { prepareBoard } from "../lib/boardSetup.js";

import { generateShotProof } from "../lib/shotProof.js";

import {
  connectAndLogin,
  joinRoom
} from "../lib/connection.js";

const BOARD_SIZE = 16;
const REQUIRED_SHIPS = 5;

type PrivateBoard = {
  ships: number[];
  salts: string[];
  root: string;
  proof: object;
  tree: {
    root: string;
    levels: unknown[][];
  };
};

type RevealedBoard = {
  ships: number[];
  salts: string[];
  root: string;
};

type ServerMessage = {
  type: string;
  roomId?: string;
  gameId?: string;
  playerIndex?: number;
  opponentPk?: string;
  ok?: boolean;
  reason?: string;
  root?: string;
  cell?: number;
  turn?: number;
  answer?: number | string;
  currentPlayer?: number;
  winner?: number;
  revealed?: boolean;
  boards?: RevealedBoard[];
};

type GameInfo = {
  gameId: string;
  playerIndex: number;
  opponentPk: string;
};

export default function BoardSetup() {
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [password, setPassword] = useState("");
  const [hasWallet, setHasWallet] = useState(false);
  const [wallet, setWallet] = useState<{ pk: string; sk: Uint8Array } | null>(null);

  const [ships, setShips] = useState<number[]>(
    Array(BOARD_SIZE).fill(0)
  );

  const [privateBoard, setPrivateBoard] = useState<PrivateBoard | null>(null);

  const [root, setRoot] = useState("");
  const [setupProof, setSetupProof] = useState<object | null>(null);
  const [rootAccepted, setRootAccepted] = useState(false);
  const [opponentRoot, setOpponentRoot] = useState("");
  const [gameStarted, setGameStarted] = useState(false);

  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("");
  const [boardReady, setBoardReady] = useState(false);

  const [connecting, setConnecting] = useState(false);
  const [serverConnected, setServerConnected] = useState(false);
  const [socket, setSocket] = useState<WebSocket | null>(null);

  const [roomId, setRoomId] = useState("");
  const [roomStatus, setRoomStatus] = useState("");

  const [gameInfo, setGameInfo] = useState<GameInfo | null>(null);

  // Gameplay state.
  const [currentPlayer, setCurrentPlayer] = useState(0);
  const [turn, setTurn] = useState(1);
  const [targetedCells, setTargetedCells] = useState<Record<number, number>>({});
  const [incomingResults, setIncomingResults] = useState<Record<number, number>>({});
  const [pendingIncomingAnswer, setPendingIncomingAnswer] = useState<{ cell: number; answer: number } | null>(null);
  const [pendingShot, setPendingShot] = useState(false);
  const [generatingAnswer, setGeneratingAnswer] = useState(false);
  const [gameOver, setGameOver] = useState(false);
  const [winner, setWinner] = useState<number | null>(null);
  const [revealAccepted, setRevealAccepted] = useState(false);
  const [opponentRevealed, setOpponentRevealed] = useState(false);
  const [revealedBoards, setRevealedBoards] = useState<RevealedBoard[] | null>(null);

  const tourSteps = [
  {
    title: "1. Wallet & Schnorr Authentication",
    description:
      "Each player creates a cryptographic wallet. Schnorr identification allows the server to verify ownership of a private key without receiving that private key."
  },
  {
    title: "2. Board Commitment with Merkle Tree",
    description:
      "Your five ship cells and random salts are hashed using Poseidon. The resulting Merkle root commits to your board without revealing its contents."
  },
  {
    title: "3. Zero-Knowledge Setup Proof",
    description:
      "You generate a Groth16 proof showing that your committed board contains exactly five valid ship cells, without revealing their positions."
  },
  {
    title: "4. Zero-Knowledge Shot Verification",
    description:
      "When your opponent attacks, you generate a Groth16 proof that the hit or miss answer matches the cell in your committed board."
  },
  {
    title: "5. Final Board Reveal",
    description:
      "After the game, both players reveal their boards and salts. The server recomputes the Merkle roots and checks them against the original commitments."
  }
];
  const shipCount = ships.reduce(
    (total, cell) => total + cell,
    0
  );

  // Check whether a wallet already exists.
  useEffect(() => {
    async function checkWallet() {
      try {
        setHasWallet(await walletExists());
      } catch {
        setStatus("Could not access browser wallet storage.");
      } finally {
        setLoading(false);
      }
    }

    checkWallet();
  }, []);

  // Reset gameplay information.
  function resetGameState() {
    setCurrentPlayer(0);
    setTurn(1);
    setTargetedCells({});
    setIncomingResults({});

    setPendingIncomingAnswer(null);
    setPendingShot(false);
    setGeneratingAnswer(false);
    setGameOver(false);
    setWinner(null);
    setRevealAccepted(false);
    setOpponentRevealed(false);
    setRevealedBoards(null);
  }

  // Create or unlock the player's wallet.
  async function handleWallet() {
    setLoading(true);
    setStatus("");

    try {
      if (password.length < 8) {
        throw new Error("Password must contain at least 8 characters");
      }

      if (!hasWallet) {
        await createWallet(password);
        setHasWallet(true);
      }

      const unlocked = await unlockWallet(password);
      setWallet(unlocked);

      try {
        const savedBoard = await loadPrivateBoard(password);

        setShips(savedBoard.ships);
        setRoot(savedBoard.root);
        setSetupProof(savedBoard.proof);
        setPrivateBoard(savedBoard);
        setBoardReady(true);

        setStatus("Wallet unlocked. Your previous board was restored!");
      } catch (error) {
        if (
          !(error instanceof Error) ||
          error.message !== "No saved board exists"
        ) {
          throw error;
        }

        setStatus("Wallet unlocked. You can now prepare your board.");
      }
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : "Wallet operation failed."
      );
    } finally {
      setLoading(false);
    }
  }

  // Handle incoming messages from the server.
  const handleServerMessage = useCallback(async (message: ServerMessage) => {
    if (message.type === "room_waiting") {
      setRoomStatus(
        `Waiting for another player in room ${message.roomId}...`
      );
      return;
    }

    if (message.type === "room_ready") {
      setGameInfo({
        gameId: message.gameId!,
        playerIndex: message.playerIndex!,
        opponentPk: message.opponentPk!
      });

      setRoomStatus(
        `Room ready! You are Player ${message.playerIndex! + 1}.`
      );
      return;
    }

    if (message.type === "root_accepted") {
      if (message.ok) {
        setRootAccepted(true);
        setRoomStatus("Your board commitment was verified!");
      } else {
        setRootAccepted(false);
        setRoomStatus(`Board verification failed: ${message.reason ?? "Unknown reason"}`);
      }
      return;
    }

    if (message.type === "opponent_root") {
      setOpponentRoot(message.root ?? "");
      setRoomStatus("Opponent's board commitment received!");
      return;
    }

    if (message.type === "game_start") {
      setGameStarted(true);
      setCurrentPlayer(0);
      setTurn(1);
      setRoomStatus("Both boards verified! The game has started.");
      return;
    }

    // The opponent has selected one of our cells.
    if (message.type === "incoming_shot") {
      if (!privateBoard || !gameInfo || !socket) {
        setRoomStatus("Cannot answer: private board is unavailable.");
        return;
      }


      setGeneratingAnswer(true);
      setRoomStatus(
        `Opponent targeted cell ${message.cell}. Generating proof...`
      );

      try {
        const result = await generateShotProof({
          ships: privateBoard.ships,
          salts: privateBoard.salts,
          levels: privateBoard.tree.levels,
          cell: message.cell!,
          turn: message.turn!,
          gameId: message.gameId!
        });

        if (socket.readyState !== WebSocket.OPEN) {
          throw new Error("Server connection was lost.");
        }

        setPendingIncomingAnswer({ cell: message.cell!, answer: result.answer });

        socket.send(JSON.stringify({
          type: "answer",
          answer: String(result.answer),
          proof: result.proof
        }));

        setRoomStatus(
          "Shot proof generated and submitted for verification."
        );
      } catch (error) {
        setRoomStatus(
          error instanceof Error
            ? `Could not generate shot proof: ${error.message}`
            : "Shot proof generation failed."
        );
      } finally {
        setGeneratingAnswer(false);
      }

      return;
    }

    // The attacker receives the verified hit/miss result.
    if (message.type === "shot_result") {
      setTargetedCells(previous => ({
        ...previous,
        [message.cell!]: Number(message.answer)
      }));

      setPendingShot(false);

      setRoomStatus(
        Number(message.answer) === 1
          ? `HIT! Cell ${message.cell} contains a ship!`
          : `MISS! Cell ${message.cell} is empty.`
      );

      return;
    }

    if (message.type === "answer_accepted") {
      if (message.ok) {
        if (pendingIncomingAnswer !== null) {
          setIncomingResults(previous => ({
            ...previous,
            [pendingIncomingAnswer.cell]: pendingIncomingAnswer.answer
          }));
          setPendingIncomingAnswer(null);
        }
        setRoomStatus("Your shot proof was accepted by the server.");
      } else {
        setRoomStatus(`Answer rejected: ${message.reason ?? "Unknown reason"}`);
      }

      return;
    }

    if (message.type === "shot_sent") {
      setPendingShot(true);
      setRoomStatus(
        `Shot sent for cell ${message.cell}. Waiting for verification...`
      );
      return;
    }

    if (message.type === "turn_update") {
      setCurrentPlayer(message.currentPlayer!);
      setTurn(message.turn!);
      setPendingShot(false);


      return;
    }

    if (message.type === "game_over") {
      setGameOver(true);
      setWinner(message.winner ?? null);

      setRoomStatus(
        message.winner === gameInfo?.playerIndex
          ? "Congratulations! You won!"
          : "Game over. Your opponent won."
      );

      return;
    }

    if (message.type === "reveal_accepted") {
      if (message.ok) {
        setRevealAccepted(true);
        setRoomStatus("Your revealed board matches your original commitment.");
      } else {
        setRevealAccepted(false);
        setRoomStatus(`Board reveal rejected: ${message.reason ?? "Unknown reason"}`);
      }
      return;
    }

    if (message.type === "opponent_reveal_status") {
      setOpponentRevealed(Boolean(message.revealed));
      setRoomStatus("Your opponent has revealed their board. Waiting for your reveal.");
      return;
    }

    if (message.type === "game_complete") {
  console.log("GAME COMPLETE MESSAGE:", message);
  console.log("REVEALED BOARDS:", message.boards);

  setRevealedBoards(message.boards ?? null);
  setWinner(message.winner ?? null);
  setRoomStatus("Both boards were revealed and verified. Game complete!");
  return;
}

    if (message.type === "opponent_disconnected") {
      setRoomStatus("Your opponent disconnected.");
      return;
    }

    if (message.type === "error") {
      setPendingShot(false);
      setRoomStatus(`Server error: ${message.reason ?? "Unknown error"}`);
    }
  }, [privateBoard, gameInfo, socket, pendingIncomingAnswer]);

  // Keep the WebSocket listener synchronized with the latest game state.
  useEffect(() => {
    if (!socket) return;

    const handleMessage = async (event: MessageEvent) => {
      try {
        const message = JSON.parse(event.data);
        await handleServerMessage(message);
      } catch (error) {
        console.error("Message handling error:", error);
        setRoomStatus("Could not process server message.");
      }
    };

    socket.addEventListener("message", handleMessage);
    return () => socket.removeEventListener("message", handleMessage);
  }, [socket, handleServerMessage]);

  // Authenticate the wallet with the backend.
  async function handleConnect() {
    if (!wallet) {
      setStatus("Unlock your wallet first.");
      return;
    }

    if (serverConnected) {
      setStatus("Already connected to the server.");
      return;
    }

    setConnecting(true);
    setStatus("Connecting to server and proving identity...");

    try {
      const connection = await connectAndLogin({
        pk: wallet.pk,
        sk: wallet.sk
      });

      setSocket(connection.socket);
      setServerConnected(true);

      connection.socket.onclose = () => {
        setServerConnected(false);
        setSocket(null);
        setGameInfo(null);
        setGameStarted(false);
        setPendingShot(false);
        setRoomStatus("Disconnected from server.");
      };

      setStatus("Successfully authenticated with the server!");
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : "Server authentication failed."
      );
    } finally {
      setConnecting(false);
    }
  }


  // Lock the wallet and clear sensitive in-memory data.
  function handleLockWallet() {
    if (connecting || serverConnected) {
      setStatus("Disconnect from the server before locking your wallet.");
      return;
    }

    if (socket && socket.readyState !== WebSocket.CLOSED) {
      setStatus("Wait for the server connection to close before locking.");
      return;
    }

    // Clear decrypted wallet credentials.
    setWallet(null);
    setPassword("");

    // Clear private board data from React state.
    setShips(Array(BOARD_SIZE).fill(0));
    setPrivateBoard(null);
    setRoot("");
    setSetupProof(null);
    setBoardReady(false);

    // Clear game and connection-related state.
    setSocket(null);
    setGameInfo(null);
    setRootAccepted(false);
    setOpponentRoot("");
    setGameStarted(false);
    setRoomStatus("");
    setRoomId("");
    resetGameState();

    setStatus("Wallet locked. Your encrypted wallet and saved board are preserved.");
  }


  function handleDisconnect() {
    if (socket) {
      socket.close();
      setStatus("Disconnecting from server...");
    }
  }

  // Join or create a room.
  function handleJoinRoom() {
    if (!serverConnected || !socket) {
      setRoomStatus("Connect to the server first.");
      return;
    }

    if (!boardReady) {
      setRoomStatus("Commit your board before joining a room.");
      return;
    }

    if (!roomId.trim()) {
      setRoomStatus("Please enter a room ID.");
      return;
    }

    try {
      setGameInfo(null);
      setRoomStatus("Joining room...");
      joinRoom(socket, roomId);
    } catch (error) {
      setRoomStatus(
        error instanceof Error
          ? error.message
          : "Could not join room."
      );
    }
  }

  // Submit the board commitment and proof.
  function handleSubmitRoot() {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setRoomStatus("Not connected to the server.");
      return;
    }

    if (!gameInfo) {
      setRoomStatus("Join a room first.");
      return;
    }

    if (!root || !setupProof) {
      setRoomStatus("Board commitment or setup proof is missing.");
      return;
    }

    if (rootAccepted) {
      setRoomStatus("Your board commitment is already verified.");
      return;
    }

    socket.send(JSON.stringify({
      type: "root",
      root,
      proof: setupProof
    }));

    setRoomStatus("Submitting board commitment for verification...");
  }

  // Reveal the private board after the game ends.
  function handleReveal() {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setRoomStatus("Not connected to the server.");
      return;
    }
    if (!gameOver || !privateBoard || !gameInfo) {
      setRoomStatus("The board can only be revealed after the game ends.");
      return;
    }
    if (revealAccepted) {
      setRoomStatus("Your board has already been revealed and verified.");
      return;
    }

    socket.send(JSON.stringify({
      type: "reveal",
      ships: privateBoard.ships,
      salts: privateBoard.salts
    }));
    setRoomStatus("Board and salts submitted. Waiting for server verification...");
  }

  // Shoot at a cell on the opponent's board.
  function handleShoot(cell: number) {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setRoomStatus("Not connected to the server.");
      return;
    }

    if (!gameStarted || !gameInfo || gameOver) {
      setRoomStatus("The game is not active.");
      return;
    }

    if (currentPlayer !== gameInfo.playerIndex) {
      setRoomStatus("It is not your turn.");
      return;
    }

    if (pendingShot) {
      setRoomStatus("Wait for the previous shot to finish.");
      return;
    }

    if (targetedCells[cell] !== undefined) {
      setRoomStatus("You already targeted this cell.");
      return;
    }

    socket.send(JSON.stringify({
      type: "shoot",
      cell
    }));

    setPendingShot(true);
    setRoomStatus(`Sending shot to cell ${cell}...`);
  }

  // Select or deselect a ship cell during setup.
  function toggleCell(index: number) {
    if (loading || boardReady || !wallet) return;

    setShips(previous => {
      const updated = [...previous];

      if (updated[index] === 1) {
        updated[index] = 0;
      } else if (shipCount < REQUIRED_SHIPS) {
        updated[index] = 1;
      }

      return updated;
    });
  }

  // Generate setup proof and save encrypted private board.
  async function handlePrepareBoard() {
    if (!wallet) {
      setStatus("Unlock your wallet first.");
      return;
    }

    if (shipCount !== REQUIRED_SHIPS) {
      setStatus("Please select exactly 5 ship cells.");
      return;
    }

    setLoading(true);
    setStatus("Generating salts, Merkle tree and setup proof...");

    try {
      const result = await prepareBoard(ships);

      await savePrivateBoard(result, password);

      setPrivateBoard(result);
      setRoot(result.root);
      setSetupProof(result.proof);
      setRootAccepted(false);
      setOpponentRoot("");
      setGameStarted(false);
      resetGameState();
      setBoardReady(true);

      setStatus("Board committed and securely saved!");
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : "Board preparation failed."
      );
    } finally {
      setLoading(false);
    }
  }

  // Remove the saved board.
  async function resetBoard() {
    if (loading || !wallet) return;

    if (gameInfo) {
      setStatus("You cannot reset your board while in a game room.");
      return;
    }

    setLoading(true);

    try {
      await deletePrivateBoard();

      setShips(Array(BOARD_SIZE).fill(0));
      setPrivateBoard(null);
      setRoot("");
      setSetupProof(null);
      setBoardReady(false);
      setRootAccepted(false);
      setOpponentRoot("");
      setGameStarted(false);
      resetGameState();

      setStatus("Saved board deleted. You can select new ships.");
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : "Could not delete the board."
      );
    } finally {
      setLoading(false);
    }
  }

  if (loading && !wallet && !status) {
    return (
      <main className="min-h-screen bg-zinc-950 text-white flex items-center justify-center">
        Loading wallet...
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-white flex items-center justify-center p-6">
      <section className="w-full max-w-2xl rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-xl">

        <h1 className="text-2xl font-bold text-center">
          ZK-Battleship
        </h1>

        <p className="text-zinc-400 text-center mt-2 mb-6">
          Private multiplayer battleship
        </p>


{/* Security and Privacy Explanation */}
<div className="mb-6 rounded-xl border border-blue-800 bg-blue-950/20 p-4">
  <h2 className="text-lg font-bold text-blue-300 mb-3">
    🔐 Security & Privacy
  </h2>

  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
    <div className="rounded-lg bg-zinc-950 p-3">
      <h3 className="font-semibold text-green-400 mb-2">
        What the server sees
      </h3>
      <ul className="text-sm text-zinc-300 space-y-2">
        <li>✓ Your public key</li>
        <li>✓ Your Merkle commitment root</li>
        <li>✓ Shot coordinates</li>
        <li>✓ Zero-knowledge proofs</li>
        <li>✓ Game and turn information</li>
      </ul>
    </div>

    <div className="rounded-lg bg-zinc-950 p-3">
      <h3 className="font-semibold text-blue-400 mb-2">
        What stays private during gameplay
      </h3>
      <ul className="text-sm text-zinc-300 space-y-2">
        <li>🔒 Your private signing key</li>
        <li>🔒 Hidden ship positions</li>
        <li>🔒 Merkle salts</li>
        <li>🔒 Your unrevealed board</li>
      </ul>
    </div>
  </div>

  <p className="text-xs text-zinc-400 mt-3">
    Zero-knowledge proofs allow the server to verify your shot
    answers without learning your hidden board. After the game,
    both players reveal their boards and salts for final verification.
  </p>
</div>

{/* Guided Project Walkthrough */}
<div className="mb-6 rounded-xl border border-purple-800 bg-purple-950/20 p-4">
  <div className="flex items-center justify-between gap-3">
    <div>
      <h2 className="font-bold text-purple-300">
        Project Walkthrough
      </h2>
      <p className="text-xs text-zinc-400 mt-1">
        Learn how the cryptography works, step by step.
      </p>
    </div>

    <button
      onClick={() => setTourStep(0)}
      className="rounded-lg bg-purple-700 px-4 py-2 text-sm font-semibold hover:bg-purple-600"
    >
      Start Tour
    </button>
  </div>

  {tourStep !== null && (
    <div className="mt-4 rounded-lg border border-purple-800 bg-zinc-950 p-4">
      <div className="flex justify-between text-xs text-zinc-400 mb-3">
        <span>
          Step {tourStep + 1} of {tourSteps.length}
        </span>
        <button
          onClick={() => setTourStep(null)}
          className="text-red-400 hover:text-red-300"
        >
          Close Tour
        </button>
      </div>

      <div className="mb-3 h-1.5 rounded-full bg-zinc-800">
        <div
          className="h-1.5 rounded-full bg-purple-500 transition-all"
          style={{
            width: `${((tourStep + 1) / tourSteps.length) * 100}%`
          }}
        />
      </div>

      <h3 className="font-bold text-lg text-white mb-2">
        {tourSteps[tourStep].title}
      </h3>

      <p className="text-sm text-zinc-300 leading-relaxed">
        {tourSteps[tourStep].description}
      </p>

      <div className="flex justify-between mt-5 gap-3">
        <button
          onClick={() => setTourStep(Math.max(0, tourStep - 1))}
          disabled={tourStep === 0}
          className="rounded-lg border border-zinc-700 px-4 py-2 text-sm disabled:opacity-30"
        >
          Previous
        </button>

        {tourStep === tourSteps.length - 1 ? (
          <button
            onClick={() => setTourStep(null)}
            className="rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold hover:bg-green-600"
          >
            Finish Tour
          </button>
        ) : (
          <button
            onClick={() => setTourStep(tourStep + 1)}
            className="rounded-lg bg-purple-700 px-4 py-2 text-sm font-semibold hover:bg-purple-600"
          >
            Next
          </button>
        )}
      </div>
    </div>
  )}
</div>


        {!wallet ? (
          <>
            <h2 className="font-semibold mb-3">
              {hasWallet ? "Unlock your wallet" : "Create your wallet"}
            </h2>

            <label className="block text-sm mb-2">
              Wallet password
            </label>

            <input
              type="password"
              value={password}
              onChange={event => setPassword(event.target.value)}
              placeholder="At least 8 characters"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-4 py-3 mb-4 outline-none focus:border-blue-500"
            />

            <button
  onClick={handleWallet}
  disabled={loading || password.length < 8}
  className="w-full rounded-lg bg-blue-600 px-4 py-3 font-semibold hover:bg-blue-500 disabled:opacity-40"
>
  {loading
    ? "Please wait..."
    : hasWallet
      ? "Unlock Wallet"
      : "Create Wallet"}
</button>

<p className="text-xs text-zinc-400 mt-2">
  ⓘ Your wallet generates a Schnorr key pair. The private key
  is encrypted and stored in your browser, while the public key
  is used to identify you to the server.
</p>
          </>
        ) : (
          <>
            <div className="mb-6 rounded-lg bg-zinc-950 p-3">
              <p className="text-green-400 font-semibold text-sm">
                Wallet unlocked
              </p>

              <p className="text-xs text-zinc-400 mt-2">
                Public key
              </p>

              <p className="text-xs break-all text-zinc-300">
                {wallet.pk}
              </p>
            </div>

            {/* Lock Wallet button */}
            <button
              onClick={handleLockWallet}
              disabled={connecting || serverConnected}
              className="w-full mb-6 rounded-lg border border-amber-700 px-4 py-3 font-semibold text-amber-400 hover:bg-amber-950 disabled:opacity-40"
            >
              Lock Wallet
            </button>

            {/* Server connection */}
            <div className="mb-6 rounded-lg border border-zinc-700 bg-zinc-950 p-4">
              <div className="flex justify-between items-center mb-3">
                <span className="font-semibold">
                  Server Connection
                </span>

                <span className={`text-xs font-semibold ${
                  serverConnected ? "text-green-400" : "text-zinc-400"
                }`}>
                  {serverConnected ? "Connected" : "Not connected"}
                </span>
              </div>

              {!serverConnected ? (
                <>
                <button
                  onClick={handleConnect}
                  disabled={connecting || !wallet}
                  className="w-full rounded-lg bg-green-700 px-4 py-3 font-semibold hover:bg-green-600 disabled:opacity-40"
                >
                  {connecting ? "Authenticating..." : "Connect to Server"}
                </button>
                 <p className="mt-2 text-xs text-zinc-400">
      ⓘ The server sends a fresh nonce. Your browser signs it using
      your Schnorr private key to prove ownership. Your private key
      is never transmitted to the server.
    </p>
      </>
              ) : (
                <button
                  onClick={handleDisconnect}
                  className="w-full rounded-lg border border-red-700 px-4 py-3 font-semibold text-red-400 hover:bg-red-950"
                >
                  Disconnect
                </button>
              )}
            </div>

            {/* Multiplayer room */}
            {serverConnected && (
              <div className="mb-6 rounded-lg border border-zinc-700 bg-zinc-950 p-4">
                <h2 className="font-semibold mb-3">
                  Multiplayer Room
                </h2>

                <label className="block text-sm text-zinc-400 mb-2">
                  Room ID
                </label>

                <input
                  type="text"
                  value={roomId}
                  onChange={event => setRoomId(event.target.value)}
                  placeholder="Example: battle123"
                  maxLength={64}
                  disabled={Boolean(gameInfo)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-3 mb-3 outline-none focus:border-blue-500 disabled:opacity-50"
                />

                <button
                  onClick={handleJoinRoom}
                  disabled={!boardReady || !roomId.trim() || Boolean(gameInfo)}
                  className="w-full rounded-lg bg-purple-700 px-4 py-3 font-semibold hover:bg-purple-600 disabled:opacity-40"
                >
                  Join Room
                </button>

                <p className="mt-2 text-xs text-zinc-400">
  ⓘ Join a room using its Room ID. The server pairs two players
  and coordinates the game, including turns and shot submissions.
</p>

                {roomStatus && (
                  <p className="text-sm text-center text-zinc-300 mt-4">
                    {roomStatus}
                  </p>
                )}

                {gameInfo && (
                  <div className="mt-4 rounded-lg border border-zinc-700 p-3">
                    <p className="font-semibold">
                      Room joined — Player {gameInfo.playerIndex + 1}
                    </p>

                    <button
                      onClick={handleSubmitRoot}
                      disabled={rootAccepted || gameStarted}
                      className="w-full rounded-lg bg-blue-600 px-4 py-3 mt-4 font-semibold hover:bg-blue-500 disabled:opacity-40"
                    >
                      {rootAccepted
                        ? "Board Proof Verified"
                        : "Submit Board Commitment"}
                    </button>
                    <p className="mt-2 text-xs text-zinc-400">
  ⓘ Your browser sends the Merkle root and Groth16 setup proof
  to the server. The server verifies the proof before accepting
  your board commitment. Your ship positions and salts remain
  private during gameplay.
</p>
                  </div>
                )}

                {opponentRoot && (
                  <div className="mt-4 rounded-lg border border-green-800 p-3">
                    <p className="text-green-400 font-semibold">
                      Opponent commitment received
                    </p>
                    <p className="text-xs text-zinc-400 break-all mt-2">
                      {opponentRoot}
                    </p>
                  </div>
                )}

                {gameStarted && (
                  <div className="mt-4 rounded-lg border border-green-700 bg-green-950/30 p-4">
                    <p className="text-green-400 font-bold">
                      Both Boards Verified!
                    </p>
                    <p className="text-sm text-zinc-300 mt-2">
                      Game ID: {gameInfo?.gameId}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Your private board */}
            <div className="rounded-xl border border-zinc-700 bg-zinc-950 p-4 mb-6">
              <div className="flex justify-between items-center mb-4">
                <span className="font-semibold">Your board</span>
                <span className="text-sm text-blue-400">
                  {shipCount} / {REQUIRED_SHIPS} ships
                </span>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {ships.map((ship, index) => {
                  const incoming = incomingResults[index];

                  return (
                    <button
                      key={index}
                      type="button"
                      onClick={() => toggleCell(index)}
                      disabled={loading || boardReady}
                      aria-label={`Your cell ${index}`}
                      className={`aspect-square rounded-lg border text-lg font-bold ${
                        ship === 1
                          ? "bg-blue-700 border-blue-400"
                          : "bg-zinc-800 border-zinc-700"
                      }`}
                    >
                      {ship === 1 ? "🚢" : ""}
                      {incoming !== undefined && (
                        <span className="block text-xs">
                          {incoming === 1 ? "💥" : "○"}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {!boardReady && (
                <>
                  <div className="flex justify-between text-sm text-zinc-400 mt-4 mb-4">
                    <span>Selected: {shipCount}</span>
                    <span>Required: 5</span>
                  </div>

                  <button
                    onClick={handlePrepareBoard}
                    disabled={loading || shipCount !== REQUIRED_SHIPS}
                    className="w-full rounded-lg bg-blue-600 px-4 py-3 font-semibold hover:bg-blue-500 disabled:opacity-40"
                  >
                    {loading ? "Preparing board..." : "Commit Board"}
                  </button>
                  <p className="mt-2 text-xs text-zinc-400">
  ⓘ Your browser generates random salts, builds a Poseidon
  Merkle tree, and creates a cryptographic commitment to your
  board. A Groth16 setup proof demonstrates that your board
  contains exactly 5 ship cells without revealing their positions.
</p>
                </>
              )}

              {boardReady && (
                <div className="mt-4">
                  <p className="text-green-400 font-semibold">
                    Board committed successfully!
                  </p>

                  <p className="text-xs text-zinc-400 mt-2">
                    Merkle root
                  </p>

                  <p className="text-xs break-all text-zinc-300">
                    {root}
                  </p>

                  <p className="text-xs text-green-400 mt-3">
                    Encrypted board saved in IndexedDB.
                  </p>

                  <button
                    onClick={resetBoard}
                    disabled={loading || Boolean(gameInfo)}
                    className="w-full rounded-lg border border-zinc-700 px-4 py-2 mt-4 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    Reset Board
                  </button>
                </div>
              )}
            </div>

            {/* Actual game */}
            {gameStarted && (
              <div className="rounded-xl border border-blue-800 bg-zinc-950 p-4">
                <h2 className="text-xl font-bold mb-3">
                  Battle Arena
                </h2>
                 <p className="mb-4 text-xs text-zinc-400">
      ⓘ When your opponent shoots at a cell, your browser uses
      your private board and salts to generate a Groth16 proof
      showing whether the shot is a hit or miss. The server
      verifies this proof without learning your complete board.
    </p>

                <div className="rounded-lg bg-zinc-900 p-3 mb-4">
                  <p className="text-sm text-zinc-400">
                    Turn {turn}
                  </p>

                  <p className={`font-bold mt-1 ${
                    currentPlayer === gameInfo?.playerIndex
                      ? "text-green-400"
                      : "text-yellow-400"
                  }`}>
                    {gameOver
                      ? "Game finished"
                      : currentPlayer === gameInfo?.playerIndex
                        ? "Your turn — select a target!"
                        : "Opponent's turn"}
                  </p>

                  {generatingAnswer && (
                    <p className="text-sm text-blue-400 mt-2">
                      Generating zero-knowledge proof...
                    </p>
                  )}
                </div>

                <h3 className="font-semibold mb-2">
                  Opponent&apos;s board — select a cell
                </h3>

                <p className="text-xs text-zinc-400 mb-3">
                  Blue = hit, red = miss, dark = not targeted.
                </p>

                <div className="grid grid-cols-4 gap-2">
                  {Array.from({ length: 16 }, (_, index) => {
                    const result = targetedCells[index];
                    const alreadyTargeted = result !== undefined;

                    return (
                      <button
                        key={index}
                        type="button"
                        onClick={() => handleShoot(index)}
                        disabled={
                          !gameStarted ||
                          gameOver ||
                          currentPlayer !== gameInfo?.playerIndex ||
                          pendingShot ||
                          alreadyTargeted
                        }
                        className={`aspect-square rounded-lg border text-xl font-bold ${
                          result === 1
                            ? "bg-blue-700 border-blue-400"
                            : result === 0
                              ? "bg-red-900 border-red-500"
                              : "bg-zinc-800 border-zinc-700 hover:bg-zinc-700"
                        } disabled:opacity-70`}
                      >
                        {result === 1
                          ? "💥"
                          : result === 0
                            ? "○"
                            : index}
                      </button>
                    );
                  })}
                </div>

                {pendingShot && (
                  <p className="text-sm text-yellow-400 mt-4">
                    Waiting for the defender&apos;s verified answer...
                  </p>
                )}

                {gameOver && (
                  <div className="mt-5 rounded-lg border border-zinc-700 bg-zinc-900 p-4">
                    <h3 className="font-bold text-lg mb-2">Final Board Reveal</h3>
                    <p className="text-sm text-zinc-300 mb-3">
                      Reveal your ships and salts so the server can recompute your Merkle root and compare it with your original commitment.
                    </p>
                    <p className="text-xs text-zinc-400 mb-3">
      ⓘ This happens only after the game ends. The server rebuilds
      your Poseidon Merkle tree using the revealed ships and salts,
      then checks whether the resulting root matches your previously
      accepted commitment. This helps detect any attempt to change
      your board during the game.
    </p>
                    <button
                      onClick={handleReveal}
                      disabled={revealAccepted || !privateBoard}
                      className="w-full rounded-lg bg-purple-700 px-4 py-3 font-semibold hover:bg-purple-600 disabled:opacity-40"
                    >
                      {revealAccepted ? "Your Board Verified" : "Reveal My Board"}
                    </button>
                    <p className="text-xs text-zinc-400 mt-3">
                      Your reveal: {revealAccepted ? "Verified" : "Not submitted"}
                    </p>
                    <p className="text-xs text-zinc-400 mt-1">
                      Opponent reveal: {opponentRevealed ? "Submitted" : "Waiting"}
                    </p>
                    {revealedBoards && (
                      <div className="mt-4 border-t border-zinc-700 pt-4">
                        <p className="text-green-400 font-semibold mb-3">Both boards revealed successfully!</p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {revealedBoards.map((board, playerIndex) => (
                            <div key={playerIndex}>
                              <p className="text-sm font-semibold mb-2">Player {playerIndex + 1}</p>
                              <div className="grid grid-cols-4 gap-1">
                                {board.ships.map((ship, cell) => (
                                  <div
                                    key={cell}
                                    className={`aspect-square rounded border flex items-center justify-center text-sm ${
                                      Number(ship) === 1
  ? "bg-blue-700 border-blue-400"
  : "bg-zinc-800 border-zinc-700"
                                    }`}
                                  >
                                    {Number(ship) === 1 ? "🚢" : ""}
                                  </div>
                                ))}
                              </div>
                              <p className="text-xs text-zinc-500 break-all mt-2">Verified root: {board.root}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {gameOver && (
                  <div className="mt-5 rounded-lg border border-green-700 bg-green-950/30 p-4 text-center">
                    <h3 className="text-xl font-bold text-green-400">
                      {winner === gameInfo?.playerIndex
                        ? "YOU WON!"
                        : "YOU LOST!"}
                    </h3>
                    <p className="text-sm text-zinc-300 mt-2">
                      All five ship cells have been hit.
                    </p>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {status && (
          <p className="text-sm text-center mt-5 text-zinc-300">
            {status}
          </p>
        )}
      </section>
    </main>
  );
}
