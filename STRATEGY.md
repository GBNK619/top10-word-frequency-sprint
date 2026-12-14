# Strategy

## Problem shape

The input is a multi-megabyte ASCII stream. A word is a maximal run of
lowercase letters (bytes a-z); every other byte is a separator. The output
is the ten most frequent words, one per line as word plus count, ordered by
count descending with ties broken by ascending byte-wise lexicographic
order. Fewer than ten distinct words means all of them are printed, and an
input with no words produces empty output.

## Why not a Map of strings

The obvious approach slices or builds a string for every word occurrence
and keys a built-in Map with it. On a multi-megabyte stream that allocates
one string per occurrence — millions of short-lived objects for the garbage
collector — and pays for string hashing and interning on every lookup, even
though almost every occurrence is a repeat of a word already seen. The
counting loop is the hot path, so it should touch nothing but bytes and
flat typed arrays.

## Custom open-addressing hash table on raw bytes

The input file is read once into a single Buffer and scanned exactly once.
While scanning, the start offset of the current word is remembered and a
32-bit FNV-1a hash is accumulated byte by byte as the word is walked, so
hashing costs no extra pass. When a separator byte (or the end of the
buffer) ends a word, the word is looked up in a custom hash table:

- Capacity is a power of two, starting at 32768 slots, so the slot index is
  a mask operation rather than a modulo. The stored hash is mixed with its
  own high bits before masking so that similar hashes spread across slots.
- Four parallel typed arrays hold each slot: the offset of the word's first
  occurrence inside the input buffer, its length, its count, and its hash.
  An offset of -1 marks an empty slot. There are no per-entry objects.
- Collisions resolve by linear probing: step to the next slot until an
  empty slot or a matching entry is found. Linear probing keeps probes in
  the same cache lines as the first slot tried.
- When inserting a new distinct word would push the load factor past 0.7,
  the table doubles in size and every occupied slot is rehashed into the
  new arrays, keeping probe lengths short regardless of vocabulary size.

No string is created for any occurrence. The only strings ever built are
the at most ten output lines at the very end, sliced from the buffer.

## Full word comparison

A slot is only considered the same word when the hash matches, the length
matches, and every byte matches, compared byte by byte directly in the
input buffer between the stored first occurrence and the current
occurrence. Hash equality alone is never trusted: deliberately colliding
words, and very long words (thousands of letters), are distinguished by the
full comparison, and a mismatch simply continues the probe. Repeat
occurrences therefore cost one hash probe plus a byte comparison against
bytes already in memory, with zero allocation.

## Top-10 selection

After the scan, occupied slots are visited once and a bounded selection
keeps the best ten entries in small fixed-size parallel arrays, maintained
in final output order. A candidate first has to beat the current tenth
entry; most distinct words fail that single count comparison and are
discarded immediately. A candidate that passes is inserted at its ranked
position, shifting at most nine entries. This avoids sorting the whole
vocabulary — the work is linear in the number of distinct words with a
tiny constant, and the selection state never exceeds ten entries.

## Tie-breaking

Ranking compares count first, higher before lower. Equal counts fall back
to byte-wise lexicographic order over the word bytes in the buffer,
ascending, with the shorter word first when it is a prefix of the longer
one. The same comparison is used both when testing a candidate against the
tenth entry and when finding its insertion position, so the final order is
fully deterministic even when many words share a count, including at the
cutoff boundary.

## Edge cases

A word at the very end of the buffer with no trailing separator is counted
by flushing the pending word after the scan loop. Inputs with no lowercase
letters produce an empty output file. The output file mirrors the input
name with its extension swapped to the output extension, and the output
directory is created if needed.
# validation
