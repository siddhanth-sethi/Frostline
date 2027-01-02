# Design decisions

The choices that shape Frostline, and why.

## The whole system

| Decision | Why |
|---|---|
| One C++20 core, compiled natively and to WebAssembly | One set of money rules, tested once, used everywhere |
| The demo runs in the browser | The link keeps working, costs nothing and cannot be taken down by a server fault |
| An append-only log of our own, with no database and no message queue | The payments are the data. Fewer parts to run, and each one can be explained |
| No snapshots | A snapshot would be as large as the log. Replay is made parallel instead |
| A hold is only a suggestion | A person must approve anything that blocks someone's money |
| `victims_first` is the default rule | It reproduces both official worked examples. This is our reading; the procedure names no rule |

## Money rules

- **Largest amount.** Amounts above 9,007,199,254,740,991 paise (2^53 - 1) are refused, so every value stays exact in JavaScript. A payment that would overflow an account's 64-bit total is refused too.
- **"Freeze every account" under `oldest_first`.** The total covers the accounts the stolen money reached. Under this rule it may reach fewer of them, so the total can be smaller.

## Server

- **The writer goes first.** Traces share a lock with the single writer. The standard shared lock favours readers on Linux: eight readers tracing without a pause kept one write waiting for over nine minutes under the thread sanitizer. Readers now pass a turnstile that the writer holds while it waits, and a test fails without it.
- **What counts as a half-written record.** A bad record in the last log file is cut off only if no whole record follows it. Otherwise startup stops, even if a damaged length field makes the record seem to run past the end.
- **A coordinator's "ready".** It reports ready only when every shard does. Otherwise its totals would leave part of the ledger out while claiming to be whole.
- **Reused ids.** An engine recognises a duplicate by its id. A client that reused an id for a different payment would be refused by a single engine, but could be accepted by shards that never saw the first. Keeping ids unique is the client's job.
- **Naming the unknown report.** When a trace names a payment that doesn't exist, the error says which entry of the request it was.

## Simulator

- Opening balances use their own range of ids, so they never clash with payment ids. Amounts are whole rupees.
- A restarted simulator carries on from where the ledger shows it got to, rather than sending the same ids again.

## Statement checker

- **Guessing the delimiter.** The one that appears most wins. In pasted tables the commas inside `1,23,000` can outnumber the tabs, so those are not counted when another delimiter is present.
- **Numbering the other side.** Each incoming and outgoing payment gets its own made-up account, in two ranges a million apart, so that no long statement can join unrelated payments.
- **Blank fields.** Anything left blank is left out of the request letter, sentence and all.
- **Nothing to release.** When the whole balance is within the disputed amount, no letter is offered, because it would ask for nothing. The page says why.

## Site

- **One colour for stolen money.** Orange means stolen money and nothing else, and it is never the only signal. Red, amber and green appear only in messages, with an icon and words.
- **Light, dark or the system's.** The security policy blocks inline scripts, so a small script of its own sets the theme before the page is drawn. The choice is the only thing the site saves.
- **Anyone can check the engine.** The Try it page runs it on payments typed by the visitor, and compares it on random ledgers with a second tracer, written in TypeScript from the three rules, that does the obvious thing slowly.
- **The Lab recording is one real run.** The public site has no server, so it shows a recording of one: converted to MP4, with nothing cut or edited.
- **A file for each page.** GitHub Pages answers a deep link with a 404 status unless the file exists, so each page has its own copy of the entry page.
- **The Lab without a server.** The public site has no API, and asking for one would log an error. Only the server edition's build asks; the public page says how to run it.

## Benchmarks

- Each trace in the benchmark reports one payment chosen uniformly from the whole simulated run, the same ones for every rule.
- A missed target is published with the number that missed it. See [BENCHMARKS.md](BENCHMARKS.md).
