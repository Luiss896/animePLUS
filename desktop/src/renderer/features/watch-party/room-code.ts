/**
 * The code that opens a room over the internet: eight digits, because digits can be
 * dictated over a call without spelling anything out.
 *
 * The code never leaves the two computers. What the relay sees is a topic name and
 * encrypted bytes, both derived from it, so the relay's operator cannot read the
 * room and nobody can list open rooms.
 */
const CODE_DIGITS = 8;

/** Makes guessing the code from the topic name slow. About a tenth of a second here. */
const DERIVATION_ROUNDS = 300_000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function generateRoomCode(): string {
  const [value] = crypto.getRandomValues(new Uint32Array(1));
  return String(value % 10 ** CODE_DIGITS).padStart(CODE_DIGITS, "0");
}

/** Keeps the digits and drops spaces, dashes and anything else that was pasted. */
export function normalizeRoomCode(text: string): string {
  return text.replace(/\D/g, "").slice(0, CODE_DIGITS);
}

export function isCompleteRoomCode(code: string): boolean {
  return code.length === CODE_DIGITS;
}

/** "48271930" as "4827 1930", the way it is read aloud. */
export function formatRoomCode(code: string): string {
  return code.length > 4 ? `${code.slice(0, 4)} ${code.slice(4)}` : code;
}

export interface RoomSecrets {
  hostTopic: string;
  guestTopic: string;
  encrypt: (text: string) => Promise<Uint8Array>;
  /** Null for anything that was not written with this room's code. */
  decrypt: (bytes: Uint8Array) => Promise<string | null>;
}

const IV_BYTES = 12;

export async function deriveRoomSecrets(code: string): Promise<RoomSecrets> {
  const material = await crypto.subtle.importKey("raw", encoder.encode(code), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: encoder.encode("animePLUS watch party v2"),
        iterations: DERIVATION_ROUNDS,
      },
      material,
      384
    )
  );
  const key = await crypto.subtle.importKey("raw", bits.slice(0, 32), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
  const room = Array.from(bits.slice(32), (byte) => byte.toString(16).padStart(2, "0")).join("");

  return {
    hostTopic: `animeplus/${room}/host`,
    guestTopic: `animeplus/${room}/guests`,
    async encrypt(text) {
      const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
      const sealed = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        encoder.encode(text)
      );
      const out = new Uint8Array(IV_BYTES + sealed.byteLength);
      out.set(iv);
      out.set(new Uint8Array(sealed), IV_BYTES);
      return out;
    },
    async decrypt(bytes) {
      try {
        const opened = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: bytes.slice(0, IV_BYTES) },
          key,
          bytes.slice(IV_BYTES)
        );
        return decoder.decode(opened);
      } catch {
        return null;
      }
    },
  };
}
