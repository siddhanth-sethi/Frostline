#!/usr/bin/env python3
"""Testing the tests: make each deliberate mistake alone and expect the tests to fail.

Runs inside the dev image, on a copy of engine/, so the repo is never touched.
"""
import pathlib
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
WORK = pathlib.Path("/build/mutate")


class Edit:
    """Replace `old` with `new` in `file`. `within` limits it to one function."""

    def __init__(self, file, old, new, within=None, count=1):
        self.file, self.old, self.new, self.within, self.count = file, old, new, within, count

    def apply(self, root):
        path = root / self.file
        text = path.read_text()
        start, end = 0, len(text)
        if self.within:
            start = text.index(self.within)
            end = text.index("\n}\n", start)
        part = text[start:end]
        found = part.count(self.old)
        if found != self.count:
            raise SystemExit(f"cannot apply: {self.old!r} appears {found} times in {self.file}")
        path.write_text(text[:start] + part.replace(self.old, self.new) + text[end:])


LEDGER, TRACE = "src/ledger.cpp", "src/trace.cpp"
WAL, WRITER = "src/wal.cpp", "src/durable.cpp"

MUTATIONS = [
    ("findByCum uses < instead of <=",
     [Edit(LEDGER, "return en.cum <= within;", "return en.cum < within;")]),
    ("upperBound uses >= instead of >",
     [Edit(LEDGER, "return !(k < keyAt(bl.e.back().pay));", "return keyAt(bl.e.back().pay) < k;",
           within="Pos Ledger::upperBound"),
      Edit(LEDGER, "return !(k < keyAt(en.pay));", "return keyAt(en.pay) < k;",
           within="Pos Ledger::upperBound")]),
    ("later blocks are not shifted after a late payment",
     [Edit(LEDGER, "s.blocks[b].base += amt;", ";")]),
    ("ties in a split go to the higher index",
     [Edit(TRACE, ": a.i < b.i;", ": a.i > b.i;")]),
    ("leftover paise are dropped",
     [Edit(TRACE, "++out[rems[k].i];", "(void)rems[k];")]),
    ("a report is processed before an outflow with the same key",
     [Edit(TRACE, "return a.kind > b.kind;", "return a.kind < b.kind;")]),
    ("asOf excludes its own millisecond",
     [Edit(LEDGER, "if (pays_[idx].ts > asOf) break;", "if (pays_[idx].ts >= asOf) break;"),
      Edit(LEDGER, "if (cum >= hi || pays_[idx].ts > asOf) break;",
           "if (cum >= hi || pays_[idx].ts >= asOf) break;"),
      Edit(TRACE, "if (reports_[i].pay.ts <= req_.asOf)", "if (reports_[i].pay.ts < req_.asOf)"),
      Edit(TRACE, "if (r.pay.ts > req_.asOf) continue;", "if (r.pay.ts >= req_.asOf) continue;")]),
    ("claimed ranges are not subtracted",
     [Edit(TRACE, "if (found == claimed_.end()) return {whole};", "return {whole};")]),
    ("cash is treated as a normal account",
     [Edit("include/frostline/types.hpp", "return a == kCash || a == kExternal;",
           "return a == kExternal;")]),
    ("the one-rupee rule also applies to victims_first",
     [Edit(TRACE, ": splitWithOwn(a, o);",
           ": splitWithOwn(a, o);\n"
           "    if (req_.rule == Rule::VictimsFirst && sum(moved) < 100) moved.assign(moved.size(), 0);")]),
    ("recovery ignores a bad checksum",
     [Edit(WAL, "if (crc32c(bytes.data() + at + kRecordPrefix, length) != get<uint32_t>(bytes, at + 4)) return 0;",
           ";")]),
    ("the answer is sent before the data is synced",
     [Edit(WRITER, "    if (!log_->sync()) {", "    answer(group);\n    if (!log_->sync()) {"),
      Edit(WRITER, "  answer(group);  // only after the data is synced and applied", "  ;")]),
]


def run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True)


def build_and_test(src, build):
    built = run(["cmake", "--build", str(build), "--target", "engine_tests"])
    if built.returncode:
        return "did not build", built.stdout[-3000:]
    tests = run([str(build / "engine_tests"), "--gtest_fail_fast", "--gtest_brief=1"])
    return ("failed" if tests.returncode else "passed"), tests.stdout[-2000:]


def main():
    src, build = WORK / "engine", WORK / "build"
    shutil.rmtree(src, ignore_errors=True)
    shutil.copytree(ROOT / "engine", src, copy_function=shutil.copy)
    configured = run(["cmake", "-S", str(src), "-B", str(build), "-G", "Ninja", "-DCMAKE_CXX_COMPILER=g++"])
    if configured.returncode:
        raise SystemExit(configured.stderr)
    outcome, log = build_and_test(src, build)
    if outcome != "passed":
        raise SystemExit(f"the tests {outcome} before any change:\n{log}")

    only = int(sys.argv[1]) if len(sys.argv) > 1 else None
    survivors = []
    for number, (name, edits) in enumerate(MUTATIONS, 1):
        if only and number != only:
            continue
        originals = {e.file: (src / e.file).read_text() for e in edits}
        for edit in edits:
            edit.apply(src)
        outcome, log = build_and_test(src, build)
        for file, text in originals.items():
            (src / file).write_text(text)
        verdict = {"failed": "caught", "passed": "SURVIVED", "did not build": "DID NOT BUILD"}[outcome]
        print(f"{number:2}. {verdict:13} {name}", flush=True)
        if outcome != "failed":
            survivors.append(name)
            print(log)
    if survivors:
        raise SystemExit(f"{len(survivors)} mistake(s) went unnoticed")
    print("every deliberate mistake was caught")


if __name__ == "__main__":
    main()
