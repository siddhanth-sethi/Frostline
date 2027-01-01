## Why the trace target is missed

The target was a 99th percentile of 5 ms or less for `victims_first` on 10 million payments. The main results miss it, and that number stands.

**The slow traces are not slow at each step. They are long.** With 20,000 accounts, the slowest 1% follow many times more payments than a typical trace, and reach most of the accounts there are, while the time for each payment followed is no higher than in a typical trace. Ten million payments among 20,000 accounts is about 500 payments an account: money reported early in the run has passed through hands many times over, and `victims_first` keeps it moving until it leaves as cash.

So there is no slow step to speed up that would close a gap of this size. The time for each payment would have to fall by a factor of twenty or more.

**A second workload.** Real payment systems have far more accounts than that. With the same 10 million payments spread across 2 million accounts, each account pays only a few times, trails stay short, and the traces take well under a millisecond. That shows how much the result depends on the shape of the traffic. It does not mean the target was met: the target was set on the first workload, and both are published.

## An earlier fix

Profiling the first workload with `perf` (the `cpu-clock` event, on 2 million payments) showed the largest costs in the binary searches `Ledger::lowerBound` and `Ledger::upperBound`, then the walk itself and memory allocation. The tracer fetched 32 payments out of each account at a time and under `victims_first` usually used one. Under that rule it now fetches 4, doubling up to 32 while they keep being used. The answers are unchanged. Running `bench trace 10000000` twice before and after, `victims_first` went from a median of 7.4 to 7.5 ms down to 4.7 to 4.9 ms, and its 99th percentile from 158 to 159 ms down to 123 ms. The same small fetch made `proportional` slower (99th percentile 849 to 855 ms before, 895 to 1,130 ms after), because there an account keeps paying out tainted money, so that rule still fetches 32.

Bringing the first workload within the target would need fewer cache misses per step (keeping each entry's time and id beside it), no memory allocation per step, and above all shorter trails, which only a change in what is followed would give. That changes what a rule means, so it is not something to decide for speed.
