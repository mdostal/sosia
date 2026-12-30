// Minimal zero-dependency QR Code SVG (ISO/IEC 18004, Byte mode, EC level L, Versions 1-6).
// Uses currentColor on a light/dark-safe quiet zone so it fits both themes without extra packages.

const EC_CODEWORDS_L = [0, 7, 10, 15, 20, 26, 18];
const TOTAL_CODEWORDS = [0, 26, 44, 70, 100, 134, 172];
const NUM_BLOCKS_L = [0, 1, 1, 1, 1, 1, 2];
const ALIGNMENT_POS: Record<number, number[]> = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34] };

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]!;
}

const gfMul = (a: number, b: number): number => (a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!);

function rsGenPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j++) {
      next[j]! ^= poly[j]!;
      next[j + 1]! ^= gfMul(poly[j]!, factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGenPoly(ecLen);
  const res = new Uint8Array(ecLen);
  for (const byte of data) {
    const factor = byte ^ res[0]!;
    res.copyWithin(0, 1);
    res[ecLen - 1] = 0;
    for (let j = 0; j < ecLen; j++) res[j]! ^= gfMul(gen[j + 1]!, factor);
  }
  return res;
}

function pickVersion(byteLen: number): number {
  for (let v = 1; v <= 6; v++) {
    const dataCap = TOTAL_CODEWORDS[v]! - EC_CODEWORDS_L[v]! * NUM_BLOCKS_L[v]!;
    if (byteLen + 2 <= dataCap) return v;
  }
  return 6;
}

function encodeData(bytes: Uint8Array, version: number): Uint8Array {
  const blocks = NUM_BLOCKS_L[version]!;
  const ecPerBlock = EC_CODEWORDS_L[version]!;
  const dataCap = TOTAL_CODEWORDS[version]! - ecPerBlock * blocks;

  const bits: number[] = [];
  const push = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  push(0b0100, 4); // Byte mode
  push(bytes.length, 8);
  for (const b of bytes) push(b, 8);
  for (let i = 0; i < 4 && bits.length < dataCap * 8; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(dataCap);
  for (let i = 0; i < bits.length / 8; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i * 8 + b]!;
    data[i] = byte;
  }
  const pad = [0xec, 0x11];
  for (let i = bits.length / 8, p = 0; i < dataCap; i++, p = 1 - p) data[i] = pad[p]!;

  const blockSize = Math.floor(dataCap / blocks);
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  for (let i = 0; i < blocks; i++) {
    const slice = data.subarray(i * blockSize, (i + 1) * blockSize);
    dataBlocks.push(slice);
    ecBlocks.push(rsRemainder(slice, ecPerBlock));
  }

  const out = new Uint8Array(TOTAL_CODEWORDS[version]!);
  let idx = 0;
  for (let i = 0; i < blockSize; i++) for (const b of dataBlocks) out[idx++] = b[i]!;
  for (let i = 0; i < ecPerBlock; i++) for (const b of ecBlocks) out[idx++] = b[i]!;
  return out;
}

export function qrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const version = pickVersion(bytes.length);
  const size = version * 4 + 17;
  const grid: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const set = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    grid[r]![c] = dark;
    reserved[r]![c] = true;
  };

  const finder = (tr: number, tc: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const inside = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const border = r === 0 || r === 6 || c === 0 || c === 6;
        const center = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        set(tr + r, tc + c, inside && (border || center));
      }
    }
  };
  finder(0, 0);
  finder(0, size - 7);
  finder(size - 7, 0);

  for (let i = 8; i < size - 8; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  set(size - 8, 8, true);

  const align = ALIGNMENT_POS[version] ?? [];
  for (const r of align) {
    for (const c of align) {
      if (reserved[r]![c]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
        }
      }
    }
  }

  // Reserve format info bits (mask 0, EC level L -> format bits 111011111000100).
  const formatBits = 0b111011111000100;
  for (let i = 0; i <= 5; i++) set(8, i, Boolean((formatBits >>> (14 - i)) & 1));
  set(8, 7, Boolean((formatBits >>> 8) & 1));
  set(8, 8, Boolean((formatBits >>> 7) & 1));
  set(7, 8, Boolean((formatBits >>> 6) & 1));
  for (let i = 0; i <= 5; i++) set(5 - i, 8, Boolean((formatBits >>> (5 - i)) & 1));
  for (let i = 0; i <= 6; i++) set(size - 1 - i, 8, Boolean((formatBits >>> (14 - i)) & 1));
  for (let i = 0; i <= 7; i++) set(8, size - 8 + i, Boolean((formatBits >>> (7 - i)) & 1));

  // Place data bits with mask 0 ((r + c) % 2 === 0).
  const codewords = encodeData(bytes, version);
  let bitIdx = 0;
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < size; step++) {
      const r = up ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (reserved[r]![c]) continue;
        const bit = bitIdx < codewords.length * 8 ? Boolean((codewords[bitIdx >>> 3]! >>> (7 - (bitIdx & 7))) & 1) : false;
        bitIdx++;
        grid[r]![c] = (r + c) % 2 === 0 ? !bit : bit;
      }
    }
    up = !up;
  }
  return grid;
}

export function QrCode({ value, label }: { value: string; label?: string }) {
  const matrix = qrMatrix(value);
  const quiet = 4;
  const total = matrix.length + quiet * 2;
  const cells: string[] = [];
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix.length; c++) {
      if (matrix[r]![c]) cells.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
    }
  }
  return (
    <svg
      className="qr-code"
      viewBox={`0 0 ${total} ${total}`}
      width={168}
      height={168}
      role="img"
      aria-label={label ?? `QR code for ${value}`}
    >
      <rect width={total} height={total} fill="#ffffff" />
      <path d={cells.join("")} fill="#111111" />
    </svg>
  );
}
