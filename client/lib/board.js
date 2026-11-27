
const BOARD_SIZE = 16;
const REQUIRED_SHIPS = 5;

// Create a board containing 16 water cells.
export function createEmptyBoard() {
  return Array(BOARD_SIZE).fill(0);
}

// Generate a separate cryptographically random salt for every cell.
export function generateSalts() {
  const salts = [];

  for (let i = 0; i < BOARD_SIZE; i++) {
    const randomBytes = crypto.getRandomValues(new Uint8Array(31));

    const hex = Array.from(randomBytes)
      .map(byte => byte.toString(16).padStart(2, "0"))
      .join("");

    salts.push(BigInt("0x" + hex).toString());
  }

  return salts;
}

// Validate the board before generating its commitment.
export function validateBoard(ships) {
  if (!Array.isArray(ships) || ships.length !== BOARD_SIZE) {
    return {
      valid: false,
      reason: "Board must contain exactly 16 cells"
    };
  }

  if (!ships.every(cell => cell === 0 || cell === 1)) {
    return {
      valid: false,
      reason: "Every cell must be either 0 or 1"
    };
  }

  const shipCount = ships.reduce(
    (total, cell) => total + cell,
    0
  );

  if (shipCount !== REQUIRED_SHIPS) {
    return {
      valid: false,
      reason: "Board must contain exactly 5 ship cells"
    };
  }

  return {
    valid: true,
    reason: "Board is valid"
  };
}
