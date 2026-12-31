# Frostline

**Follows stolen UPI-style money through simulated accounts and works out how much to hold in each one, instead of freezing them whole.**

**Try it: [siddhanth-sethi.github.io/frostline](https://siddhanth-sethi.github.io/frostline/)**

![The demo: a scam, the money moving through mule accounts and a shop, the report, and what to hold](docs/demo.gif)

## The problem

Money has no label. A shop with ₹18,000 of its own takes ₹900 of stolen money, then pays its supplier ₹10,000.
How much of the ₹8,900 left is stolen? Depending on the rule: ₹0, ₹900 or about ₹424.
Someone has to pick a rule and apply it across many accounts before the thief takes out the cash.
The government's own procedure shows this being done by hand, and its worked example begins with all three first holds wrong.

## The official example

Three victims (A, B, C) pay into one account. These are the figures from the [Home Ministry SOP for NCRP-CFCFRMS, Annexure V (PDF)](https://cdnbbsr.s3waas.gov.in/s3ec03936824c0191953647ec609b4f49b/uploads/2026/06/2026061955.pdf), recomputed by the engine:

| Left in the account for | A | B | C |
|---|---:|---:|---:|
| First holds, in complaint order | ₹97,000 | ₹58,000 | ₹3,873 |
| **Official answer, and this engine (victims' money leaves first)** | **₹0** | **₹8,000** | **₹1,50,000** |
| Oldest money leaves first | ₹0 | ₹8,873 | ₹1,50,000 |
| Every payment carries the same mix | ₹130.40 | ₹8,741.43 | ₹1,50,000 |

Both official examples match to the paisa. The [Proof page](https://siddhanth-sethi.github.io/frostline/proof) recomputes them in your browser.

## How it fits together

```mermaid
flowchart LR
  subgraph Browser["Public site: everything runs in your tab"]
    UI[React pages] --> Worker[Web Worker] --> Wasm[C++ engine as WebAssembly]
    UI --> Parser[Statement parser]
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

## How it works

- **The ledger** keeps each account's money in and money out in time order, in blocks with running totals, so a late payment fixes one block and "who spent which rupees?" is a search, not a sum: `engine/src/ledger.cpp`.
- **Tracing** follows a reported payment forward under one of three rules, touching only accounts the money reached: `engine/src/trace.cpp`.
- **A slow tracer** that replays everything must give the same answer on thousands of random ledgers: `engine/tests/slow_checker.cpp`.
- **The server** writes each batch to a checksummed log and syncs it before answering, and checks a fingerprint of the ledger after every restart: `engine/src/durable.cpp`, `engine/src/wal.cpp`.
- **Shards** each hold their own accounts; the same tracing code asks whichever one has them, and never returns part of an answer: `engine/src/cluster.cpp`.
- **The checker** reads your own bank statement in the page and sends it nowhere: `web/src/checker/calc.ts`.

## Benchmarks

<!-- benchmarks: written from web/public/benchmarks.json -->
| Measure | Result | Target |
|---|---|---|
| Durable ingest, one engine | 285,656 payments/s | ≥ 50,000/s |
| Durable ingest, four shards on one machine | 237,848 payments/s | record only |
| Recovery of 10 million payments | 5.0 s | ≤ 15 s |
| Trace, victims_first, p50 / p95 / p99 | 5.33 / 56.77 / 128.55 ms | p99 ≤ 5 ms (missed) |
| Trace, oldest_first, p50 / p95 / p99 | 0.02 / 0.20 / 0.86 ms |  |
| Trace, proportional, p50 / p95 / p99 | 10.39 / 305.58 / 898.20 ms |  |
| Ledger memory | 98 bytes a payment |  |

Measured 2026-12-31 at commit aa95823 on Apple M4, 10 cores, 16.0 GB memory (8 cores and 6.3 GB given to Docker); internal SSD, logs on the Docker virtual disk; macOS 15.5, Linux containers in Docker Desktop.
<!-- end benchmarks -->

How each number was measured, and why to read them with care: [docs/BENCHMARKS.md](docs/BENCHMARKS.md).

## Limits

- **The data is simulated.** Frostline is not connected to UPI or any bank, and no bank uses it.
- **It is not the first tracing system.** The government already has one, CFCFRMS. This automates the share calculation that officers do by hand.
- **The default rule is our reading.** The procedure does not name a rule. Victims' money leaving first is the one that reproduces both official examples.
- **Payments still in flight may be missed.** A trace sees every payment acknowledged before it started.
- A hold is a suggestion. A person must approve anything that blocks someone's money.
- The checker is a calculation, not legal advice. The bank and the police decide.

## Run it

You need Docker, and Node 26 for the web parts.

```sh
make setup          # build the images, install packages
make web-dev        # the site on http://localhost:5173
make test-engine    # C++ tests, gcc and clang
make up             # the server edition on http://localhost:8787
make up-cluster     # the same with four shards
make down
make check          # everything CI runs
```

`docs/ENGINE.md`, `docs/SERVER.md` and `docs/APP.md` are the specifications. `docs/EXPLAIN.md` explains each part in plain words.

## Licence

[MIT](LICENSE)
