import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

const files = readdirSync(inputDir).sort();
const name = files[0];
const buf = readFileSync(join(inputDir, name));
const n = buf.length;

// Custom open-addressing hash table over raw bytes.
// A slot stores the offset/length of the first occurrence of a word in
// the input buffer, its count, and its hash. No string is ever created
// for a word occurrence; equality is decided by comparing bytes in buf.
let cap = 1 << 15;
let starts = new Int32Array(cap).fill(-1);
let lens = new Int32Array(cap);
let counts = new Int32Array(cap);
let hashes = new Uint32Array(cap);
let used = 0;

function grow() {
  const oldStarts = starts;
  const oldLens = lens;
  const oldCounts = counts;
  const oldHashes = hashes;
  const oldCap = cap;
  cap *= 2;
  starts = new Int32Array(cap).fill(-1);
  lens = new Int32Array(cap);
  counts = new Int32Array(cap);
  hashes = new Uint32Array(cap);
  const mask = cap - 1;
  for (let i = 0; i < oldCap; i++) {
    const s = oldStarts[i];
    if (s === -1) continue;
    const h = oldHashes[i];
    let idx = ((h ^ (h >>> 16)) >>> 0) & mask;
    while (starts[idx] !== -1) idx = (idx + 1) & mask;
    starts[idx] = s;
    lens[idx] = oldLens[i];
    counts[idx] = oldCounts[i];
    hashes[idx] = h;
  }
}

function addWord(start, len, hash) {
  const mask = cap - 1;
  let idx = ((hash ^ (hash >>> 16)) >>> 0) & mask;
  for (;;) {
    const s = starts[idx];
    if (s === -1) {
      if ((used + 1) * 10 > cap * 7) {
        grow();
        addWord(start, len, hash);
        return;
      }
      starts[idx] = start;
      lens[idx] = len;
      counts[idx] = 1;
      hashes[idx] = hash;
      used++;
      return;
    }
    if (hashes[idx] === hash && lens[idx] === len) {
      let equal = true;
      for (let k = 0; k < len; k++) {
        if (buf[s + k] !== buf[start + k]) {
          equal = false;
          break;
        }
      }
      if (equal) {
        counts[idx]++;
        return;
      }
    }
    idx = (idx + 1) & mask;
  }
}

// Single scan: a word is a maximal run of bytes 97..122 (a-z).
// FNV-1a hash accumulated while scanning.
let wordStart = -1;
let hash = 0;
for (let i = 0; i < n; i++) {
  const b = buf[i];
  if (b >= 97 && b <= 122) {
    if (wordStart === -1) {
      wordStart = i;
      hash = 2166136261;
    }
    hash ^= b;
    hash = Math.imul(hash, 16777619);
  } else if (wordStart !== -1) {
    addWord(wordStart, i - wordStart, hash >>> 0);
    wordStart = -1;
  }
}
// Flush a trailing word that has no separator after it.
if (wordStart !== -1) {
  addWord(wordStart, n - wordStart, hash >>> 0);
}

// Byte-wise lexicographic comparison of two words in the buffer.
// A word that is a prefix of the other sorts first.
function compareWords(s1, l1, s2, l2) {
  const m = l1 < l2 ? l1 : l2;
  for (let k = 0; k < m; k++) {
    const d = buf[s1 + k] - buf[s2 + k];
    if (d !== 0) return d;
  }
  return l1 - l2;
}

// Bounded top-10 selection: count descending, ties by byte order ascending.
const topStarts = new Int32Array(10);
const topLens = new Int32Array(10);
const topCounts = new Int32Array(10);
let topLen = 0;

for (let i = 0; i < cap; i++) {
  const s = starts[i];
  if (s === -1) continue;
  const len = lens[i];
  const count = counts[i];
  if (topLen === 10) {
    const lastCount = topCounts[9];
    if (count < lastCount) continue;
    if (
      count === lastCount &&
      compareWords(s, len, topStarts[9], topLens[9]) >= 0
    ) {
      continue;
    }
  }
  let pos = topLen < 10 ? topLen : 9;
  while (pos > 0) {
    const prevCount = topCounts[pos - 1];
    if (count < prevCount) break;
    if (
      count === prevCount &&
      compareWords(s, len, topStarts[pos - 1], topLens[pos - 1]) >= 0
    ) {
      break;
    }
    pos--;
  }
  const shiftFrom = topLen < 10 ? topLen : 9;
  for (let j = shiftFrom; j > pos; j--) {
    topStarts[j] = topStarts[j - 1];
    topLens[j] = topLens[j - 1];
    topCounts[j] = topCounts[j - 1];
  }
  topStarts[pos] = s;
  topLens[pos] = len;
  topCounts[pos] = count;
  if (topLen < 10) topLen++;
}

const lines = [];
for (let i = 0; i < topLen; i++) {
  lines.push(
    buf.subarray(topStarts[i], topStarts[i] + topLens[i]).toString("latin1") +
      " " +
      topCounts[i]
  );
}

mkdirSync(outputDir, { recursive: true });
const outName = name.endsWith(".in") ? name.slice(0, -3) + ".out" : name + ".out";
writeFileSync(join(outputDir, outName), lines.length ? lines.join("\n") + "\n" : "");
