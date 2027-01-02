# Frostline

**Freeze the stolen money, not the whole account.**

In winter, the frost line is how deep the ground freezes. Here, it's how much of an account to freeze.

Frostline follows stolen UPI-style money through simulated accounts and works out how much to hold in each one, instead of freezing them whole.

**[Try it in your browser](https://siddhanth-sethi.github.io/Frostline/)**. It runs on simulated payments and needs no account.

![The demo: a scam, the money moving through mule accounts and a shop, the report, and what to hold](assets/demo.gif)

## The problem

Money has no label. A shop with ₹18,000 of its own takes ₹900 of stolen money, then pays its supplier ₹10,000.
How much of the ₹8,900 left is stolen? Depending on the rule: ₹0, ₹900 or about ₹424.
Someone has to pick a rule and apply it across many accounts before the thief takes out the cash.
The government's own procedure shows this being done by hand, and its worked example begins with all three first holds wrong.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/home-dark.png">
  <img src="assets/home.png" alt="The home page: a block standing for the money in the accounts a scam touched, with the stolen 30,000 rupees pulled out of the middle">
</picture>

## The official example

Three victims (A, B, C) pay into one account. These are the figures from the [Home Ministry SOP for NCRP-CFCFRMS, Annexure V (PDF)](https://cdnbbsr.s3waas.gov.in/s3ec03936824c0191953647ec609b4f49b/uploads/2026/06/2026061955.pdf), recomputed by the engine:

| Left in the account for | A | B | C |
|---|---:|---:|---:|
| First holds, in complaint order | ₹97,000 | ₹58,000 | ₹3,873 |
| **Official answer, and this engine (victims' money leaves first)** | **₹0** | **₹8,000** | **₹1,50,000** |
| Oldest money leaves first | ₹0 | ₹8,873 | ₹1,50,000 |
| Every payment carries the same mix | ₹130.40 | ₹8,741.43 | ₹1,50,000 |

Both official examples match to the paisa. The [Proof page](https://siddhanth-sethi.github.io/Frostline/proof) recomputes them in your browser.

## Check it yourself

You do not have to take the numbers on trust.

- **[Try it page](https://siddhanth-sethi.github.io/Frostline/try)**: type your own payments, and run 1,000 random checks that compare the C++ engine with a second, much simpler version in TypeScript that replays every payment one by one (`web/src/tryit/replay.ts`).
- **[Proof page](https://siddhanth-sethi.github.io/Frostline/proof)**: the two official examples, recomputed in your browser.
- **[Test runs](https://github.com/siddhanth-sethi/Frostline/actions)**: every push is tested in public.
- **On your machine**, with Docker:

```sh
git clone https://github.com/siddhanth-sethi/Frostline.git && cd Frostline
make test-engine    # the engine's C++ tests, with gcc and clang
make crash-test     # kill the server 20 times mid-write and check nothing it confirmed is lost
make setup check    # everything CI runs (also needs Node 26)
make up             # the server edition on http://localhost:8787
make down           # stop it
```

## How it works

The full picture is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and the reasons in [docs/DECISIONS.md](docs/DECISIONS.md).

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
| Trace, victims_first, 20,000 accounts, p50 / p95 / p99 | 5.33 / 56.77 / 128.55 ms | p99 ≤ 5 ms (missed) |
| Trace, oldest_first, 20,000 accounts, p50 / p95 / p99 | 0.02 / 0.20 / 0.86 ms |  |
| Trace, proportional, 20,000 accounts, p50 / p95 / p99 | 10.39 / 305.58 / 898.20 ms |  |
| Ledger memory, 20,000 accounts | 98 bytes a payment |  |

Measured 2026-12-31 at commit aa95823 on Apple M4, 10 cores, 16.0 GB memory (8 cores and 6.3 GB given to Docker); internal SSD, logs on the Docker virtual disk; macOS 15.5, Linux containers in Docker Desktop.

A second workload, with 10 million payments across 2 million accounts:

| Measure | Result | Target |
|---|---|---|
| Trace, victims_first, 2 million accounts, p50 / p95 / p99 | 0.010 / 0.047 / 0.114 ms |  |
| Trace, oldest_first, 2 million accounts, p50 / p95 / p99 | 0.002 / 0.004 / 0.006 ms |  |
| Trace, proportional, 2 million accounts, p50 / p95 / p99 | 0.007 / 0.075 / 0.141 ms |  |
| Ledger memory, 2 million accounts | 146 bytes a payment |  |

Measured 2027-01-01 at commit 2b689eb on Apple M4, 10 cores, 16.0 GB memory (8 cores and 6.3 GB given to Docker); internal SSD, logs on the Docker virtual disk; macOS 15.5, Linux containers in Docker Desktop.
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

## Licence

[MIT](LICENSE)
