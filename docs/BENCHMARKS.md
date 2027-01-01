# Benchmarks

Written by `make bench` and `make bench-trails`. Do not edit the numbers.

## Main results: 10 million payments, 20,000 accounts

Measured 2026-12-31 at commit aa95823 on Apple M4, 10 cores, 16.0 GB memory (8 cores and 6.3 GB given to Docker); internal SSD, logs on the Docker virtual disk; macOS 15.5, Linux containers in Docker Desktop.

| Measure | Result | Target | Met |
|---|---|---|---|
| Durable ingest, one engine | 285,656 payments/s | ≥ 50,000/s | yes |
| Durable ingest, four shards on one machine | 237,848 payments/s | record only |  |
| Recovery of 10 million payments | 5.0 s | ≤ 15 s | yes |
| Trace, victims_first, 20,000 accounts, p50 / p95 / p99 | 5.33 / 56.77 / 128.55 ms | p99 ≤ 5 ms | no |
| Trace, oldest_first, 20,000 accounts, p50 / p95 / p99 | 0.02 / 0.20 / 0.86 ms |  |  |
| Trace, proportional, 20,000 accounts, p50 / p95 / p99 | 10.39 / 305.58 / 898.20 ms |  |  |
| Ledger memory, 20,000 accounts | 98 bytes a payment |  |  |

- **Ingest:** `loadgen`, 4 streams, batches of 500, 60 seconds. Every batch is synced to the log before it is answered.
- **Recovery:** a log of 10,020,000 simulated payments, counting the opening balances, timed from start to ready, with the state hash checked.
- **Traces:** 1,000 traces per rule on 10,020,000 simulated payments, counting the opening balances, held in memory. Each reports one payment picked at random from the whole run, the same 1,000 for every rule. Steps taken (median / p99): victims_first 1,506 / 48,147, oldest_first 4 / 229, proportional 19,775 / 1,000,000. Traces cut off at the limit of 1,000,000 steps: 0, 0, 26.

## What makes a slow trace slow

Every trace in these two runs is `victims_first`, the rule with the target. Measured 2027-01-01 at commit 2b689eb on Apple M4, 10 cores, 16.0 GB memory (8 cores and 6.3 GB given to Docker); internal SSD, logs on the Docker virtual disk; macOS 15.5, Linux containers in Docker Desktop.

**10 million payments, 20,000 accounts.** In this run p50 was 4.933 ms and p99 118.585 ms.

| Traces | Time (median) | Payments followed | Accounts reached | Time per payment followed |
|---|---:|---:|---:|---:|
| Typical (the 10% around the median) | 4.997 ms | 1,538 | 1,203 | 3.21 µs |
| Slowest 1% | 132.184 ms | 55,691 | 13,608 | 2.42 µs |

**10 million payments, 2 million accounts.** In this run p50 was 0.014 ms and p99 0.150 ms.

| Traces | Time (median) | Payments followed | Accounts reached | Time per payment followed |
|---|---:|---:|---:|---:|
| Typical (the 10% around the median) | 0.014 ms | 2 | 2 | 6.38 µs |
| Slowest 1% | 0.193 ms | 35 | 35 | 6.01 µs |

## Second workload: 10 million payments, 2 million accounts

The same 1,000-trace measurement, on 12,000,000 payments (counting opening balances) among 2,000,000 accounts.

| Measure | Result | Target | Met |
|---|---|---|---|
| Trace, victims_first, 2 million accounts, p50 / p95 / p99 | 0.010 / 0.047 / 0.114 ms |  |  |
| Trace, oldest_first, 2 million accounts, p50 / p95 / p99 | 0.002 / 0.004 / 0.006 ms |  |  |
| Trace, proportional, 2 million accounts, p50 / p95 / p99 | 0.007 / 0.075 / 0.141 ms |  |  |
| Ledger memory, 2 million accounts | 146 bytes a payment |  |  |

## Why the trace target is missed

The target was a 99th percentile of 5 ms or less for `victims_first` on 10 million payments. The main results miss it, and that number stands.

**The slow traces are not slow at each step. They are long.** With 20,000 accounts, the slowest 1% follow many times more payments than a typical trace, and reach most of the accounts there are, while the time for each payment followed is no higher than in a typical trace. Ten million payments among 20,000 accounts is about 500 payments an account: money reported early in the run has passed through hands many times over, and `victims_first` keeps it moving until it leaves as cash.

So there is no slow step to speed up that would close a gap of this size. The time for each payment would have to fall by a factor of twenty or more.

**A second workload.** Real payment systems have far more accounts than that. With the same 10 million payments spread across 2 million accounts, each account pays only a few times, trails stay short, and the traces take well under a millisecond. That shows how much the result depends on the shape of the traffic. It does not mean the target was met: the target was set on the first workload, and both are published.

## An earlier fix

Profiling the first workload with `perf` (the `cpu-clock` event, on 2 million payments) showed the largest costs in the binary searches `Ledger::lowerBound` and `Ledger::upperBound`, then the walk itself and memory allocation. The tracer fetched 32 payments out of each account at a time and under `victims_first` usually used one. Under that rule it now fetches 4, doubling up to 32 while they keep being used. The answers are unchanged. Running `bench trace 10000000` twice before and after, `victims_first` went from a median of 7.4 to 7.5 ms down to 4.7 to 4.9 ms, and its 99th percentile from 158 to 159 ms down to 123 ms. The same small fetch made `proportional` slower (99th percentile 849 to 855 ms before, 895 to 1,130 ms after), because there an account keeps paying out tainted money, so that rule still fetches 32.

Bringing the first workload within the target would need fewer cache misses per step (keeping each entry's time and id beside it), no memory allocation per step, and above all shorter trails, which only a change in what is followed would give. That changes what a rule means, so it is not something to decide for speed.

## Read these with care

- Docker Desktop runs Linux in a virtual machine. A sync there may not force data all the way to the physical disk, so ingest on a real Linux server with its own disk would differ.
- The payments are simulated. Real traffic would have other account sizes and busier accounts.
- Each was measured on one machine, once. Run `make bench` to get your own.
