# How Frostline works

Frostline follows stolen UPI-style money through simulated accounts and works out how much to hold in each one. This page explains the parts and how they fit. The reasons behind the main choices are in [DECISIONS.md](DECISIONS.md), and the measured speeds in [BENCHMARKS.md](BENCHMARKS.md).

```mermaid
flowchart LR
  subgraph Browser["Public site: everything runs in your tab"]
    UI[React pages] --> Worker[Web Worker] --> Wasm[C++ engine as WebAssembly]
    UI --> Parser[Statement parser in its own worker]
  end
  subgraph Server["Server edition: your own machine"]
    Lab[Lab page] --> API[Fastify API] --> Coord[Coordinator]
    Coord --> S0[Shard 0] & S1[Shard 1] & S2[Shard 2] & S3[Shard 3]
    S0 & S1 & S2 & S3 --> Log[(Append-only logs)]
  end
  Core[One C++ core: ledger and three rules] -.compiled into.-> Wasm
  Core -.compiled into.-> S0
```

The server also runs as a single engine, without the coordinator.

## Money and order

- Every amount is a 64-bit whole number of paise. Nothing is ever a floating-point number.
- Payments have one total order: time, then payment id. The order in which they arrive never changes an answer.
- Two accounts are special. Money sent to `CASH` has left the system, and money from `EXTERNAL` is where opening balances come from. A trail stops at either.

## The three rules

A report marks one payment as stolen from one victim. The trace then moves stolen amounts along later payments. Which rupees left an account is a convention, not a fact, so there are three:

- **victims_first** (the default): an outgoing payment takes victims' money first, shared between victims in proportion. The holder's own money moves only when no stolen money is left.
- **oldest_first:** money leaves in the order it arrived.
- **proportional:** each payment carries the same mix as the balance, including the holder's own money. A share under one rupee is not followed, unless the account would then hold more stolen money than it has.

Shares are split by largest remainder, so the parts always add up to the paisa. A trace can also be asked "as of" an earlier time, which answers "what if it had been reported sooner?"

## The ledger

Each account keeps two lists in time order: money in and money out. Each list is cut into blocks of at most 512 entries. Every entry stores the total of the entries before it in its block, and every block stores the total of the blocks before it.

- A new payment is appended.
- A late payment is inserted into its place. Only its own block is rewritten, and each later block has one number added to it.
- "Which payments used the rupees between 30,000 and 80,000 of this account?" is a binary search, not a sum.

Payments live in chunks of 65,536, so their addresses never move. See `engine/src/ledger.cpp`.

## Tracing

The tracer reads the ledger only through a small interface (`engine/include/frostline/reader.hpp`), so the same code runs on one ledger or on several shards.

**victims_first and proportional** walk payments in time order. A priority queue holds the next payment out of each account that currently holds stolen money. Accounts the money never reaches are never looked at.

**oldest_first** follows ranges. Each incoming payment owns a range of the account's running total, and each outgoing payment uses one up. Where they overlap, the payment carried that money. A range already claimed for an earlier victim stays theirs.

A trace stops after a million steps and says so. See `engine/src/trace.cpp`.

## Why the answers can be trusted

- The two official worked examples are reproduced to the paisa.
- A second, deliberately simple tracer replays every payment with full notes for every account. The fast one must give the same answer on thousands of random ledgers.
- For every report, what is still held plus what was taken out as cash equals what was followed.
- Fuzzers feed the tracer and the log reader random input.
- A script makes twelve deliberate mistakes in the engine, one at a time, and requires a test to fail for each.

## The browser edition

The public site needs no server. The C++ core is compiled to WebAssembly and runs in a Web Worker, so the page never freezes. A test asks the WebAssembly build and the native build the same several hundred questions and requires identical JSON.

The Try it page runs the engine on payments the visitor types. It can also check it: a second tracer in TypeScript, which replays every payment one by one, works out the same random ledgers, and every account must come out the same under all three rules.

The site keeps itself for offline use with a service worker, and its content security policy forbids talking to any other site.

## The statement checker

Someone whose account is frozen over a disputed payment can load their own statement (CSV, Excel or pasted rows). It is parsed in a worker in the page: columns are guessed and can be corrected, and every balance must follow from the one before. The statement becomes a small ledger, the disputed credit is the report, and the engine says how much of it is still there under each rule. Nothing is uploaded or stored.

## The server edition

### The log

Every batch is written to an append-only log before anyone can see it.

- Files are named `wal-<first record number, 20 digits>.log`, and a new one starts at 256 MiB.
- A file starts with a 32-byte header: the magic `PTWAL001`, the first record number and a CRC-32C.
- A record holds its length, a CRC-32C, the payment count, the record number, the ledger's fingerprint after it, and the payments at 40 bytes each.

One writer thread groups waiting batches (up to 1 MiB or 2 ms), writes a record, syncs it, applies it to the ledger, and only then answers. If the sync fails the engine exits: the operating system may already have dropped the data, so trying again could claim something is safe when it is gone. If the disk is full, the file is cut back to its last good end, that batch fails, and reads carry on.

### Recovery

The log is read back and every checksum verified. A half-written record at the very end is cut off; damage anywhere else stops the engine with an error. The account lists are rebuilt on several threads, and the ledger's fingerprint (an XOR of payment hashes) is compared with the one in the last record.

### Shards

Each account belongs to one shard, chosen by a hash of its number. A payment is stored on the sender's shard and on the receiver's, so each shard has complete lists for its own accounts. A coordinator splits each batch, sends the parts in parallel, and answers only when all are saved, retrying a missing shard for 30 seconds. Traces use the same tracing code with a reader that asks the owning shard. If a shard it needs is down, the trace is refused. It never returns part of an answer.

### API and Lab

A Fastify service checks every request, names the field that is wrong, and streams the engine's figures to the Lab page, which can kill the engine and report what came back.

## Testing

| What | How |
|---|---|
| Engine | GoogleTest under gcc and clang, with address and thread sanitizers; coverage limits of 95% of lines and 90% of branches |
| Durability | The server is killed with `kill -9` twenty times while it is being loaded, and nothing acknowledged may be missing |
| Shards | 200,000 payments into one engine and into four must give identical traces; a shard is killed mid-load |
| Web | Vitest, then Playwright in Chromium, Firefox and WebKit: the whole journey, offline, keyboard only, accessibility, colours and screenshots |
| Limits | Size of the JavaScript and WebAssembly, and Lighthouse scores for speed and accessibility |

`make check` runs what CI runs. A nightly run does the long versions.
