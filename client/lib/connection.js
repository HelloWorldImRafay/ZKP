
import { prove } from "./schnorr.js";

const SERVER_HTTP =
  process.env.NEXT_PUBLIC_SERVER_HTTP || "http://localhost:8080";

const SERVER_WS =
  process.env.NEXT_PUBLIC_SERVER_WS || "ws://localhost:8080";

export async function connectAndLogin({ pk, sk }) {
  if (!pk || !sk) {
    throw new Error("Wallet public and private keys are required");
  }

  const response = await fetch(`${SERVER_HTTP}/api/nonce`);

  if (!response.ok) {
    throw new Error("Could not obtain login nonce");
  }

  const data = await response.json();

  if (typeof data.nonce !== "string") {
    throw new Error("Invalid nonce received from server");
  }

  const proof = prove(sk, data.nonce);
  const socket = new WebSocket(SERVER_WS);

  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error("WebSocket connection failed"));
    socket.onclose = () => reject(new Error("WebSocket closed before authentication"));
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.close();
      reject(new Error("Login response timed out"));
    }, 10000);

    const handleMessage = event => {
      let message;

      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }

      if (message.type !== "login") return;

      clearTimeout(timeout);
      socket.removeEventListener("message", handleMessage);

      if (message.ok) {
        resolve(message);
      } else {
        socket.close();
        reject(new Error(message.reason || "Authentication failed"));
      }
    };

    socket.addEventListener("message", handleMessage);

    socket.send(JSON.stringify({
      type: "login",
      pk,
      nonce: data.nonce,
      proof
    }));
  });

  return {
    socket,
    authenticated: true,
    publicKey: pk
  };
}

// Join an existing room or create a new waiting room.
export function joinRoom(socket, roomId) {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    throw new Error("Not connected to the server");
  }

  if (!roomId || !/^[a-zA-Z0-9_-]{1,64}$/.test(roomId.trim())) {
    throw new Error("Room ID must contain 1-64 letters, numbers, hyphens or underscores");
  }

  socket.send(JSON.stringify({
    type: "join",
    roomId: roomId.trim()
  }));
}
