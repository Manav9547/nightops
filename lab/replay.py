"""Offline, stdlib-only replay of the pinned upstream unittest suites."""

import contextlib
import hashlib
import inspect
import json
import os
from pathlib import Path
import signal
import sys
import unittest


FILES = (
    "more_itertools/__init__.py",
    "more_itertools/more.py",
    "more_itertools/recipes.py",
    "tests/__init__.py",
    "tests/test_more.py",
    "tests/test_recipes.py",
)
ROOT = Path("/work")
MORE = str(ROOT / "more_itertools/more.py")
sys.dont_write_bytecode = True


def summary(exc):
    try:
        text = f"{type(exc).__name__}: {exc}"
    except BaseException:
        text = type(exc).__name__
    return " ".join(text.split())[:280]


def unique_object(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError("duplicate JSON key")
        obj[key] = value
    return obj


def flatten(suite):
    for item in suite:
        if isinstance(item, unittest.TestSuite):
            yield from flatten(item)
        else:
            yield item


class Result(unittest.TestResult):
    def __init__(self):
        super().__init__()
        self.seen = []
        self.failed_ids = set()
        self.evidence = []

    def startTest(self, test):
        self.seen.append(test.id())
        super().startTest(test)

    def record(self, test, err=None, message=None, source_test=None):
        ident = test.id()
        self.failed_ids.add(ident)
        if len(self.evidence) >= 8:
            return
        body = ""
        try:
            owner = source_test if source_test is not None else test
            method = getattr(owner, owner._testMethodName)
            body = inspect.getsource(method)[:1100]
        except (AttributeError, OSError, TypeError):
            pass
        lines = set()
        if err is not None:
            tb = err[2]
            while tb is not None:
                if tb.tb_frame.f_code.co_filename == MORE:
                    lines.add(tb.tb_lineno)
                tb = tb.tb_next
        self.evidence.append({
            "id": ident,
            "test": body,
            "error": summary(err[1]) if err is not None else message,
            "lines": sorted(lines),
        })

    # Do not call the base implementations: they format and buffer tracebacks.
    def addFailure(self, test, err):
        self.record(test, err)
        self.failures.append((test, ""))

    def addError(self, test, err):
        self.record(test, err)
        self.errors.append((test, ""))

    def addUnexpectedSuccess(self, test):
        self.record(test, message="Unexpected success")
        self.unexpectedSuccesses.append(test)

    def addExpectedFailure(self, test, err):
        self.expectedFailures.append((test, ""))

    def addSubTest(self, test, subtest, err):
        if err is not None:
            self.record(subtest, err, source_test=test)
            # Keep unittest's failfast/stop behavior without formatting errors.
            target = self.failures if issubclass(err[0], test.failureException) else self.errors
            target.append((subtest, ""))
            if self.failfast:
                self.stop()


result = Result()
inventory = hashlib.sha256(b"").hexdigest()
output = sys.stdout


def report():
    return {
        "tests": result.testsRun,
        "skipped": len(result.skipped),
        "inventory": inventory,
        "failed": sorted(result.failed_ids),
        "evidence": result.evidence,
    }


def emit():
    output.write(json.dumps(report(), separators=(",", ":"), ensure_ascii=True) + "\n")
    output.flush()


def lab_failure(ident, message):
    result.failed_ids.add(ident)
    if len(result.evidence) < 8:
        result.evidence.append({"id": ident, "test": "", "error": message[:280], "lines": []})


def timeout(signum, frame):
    lab_failure("lab.timeout", "Replay exceeded 150 seconds")
    try:
        emit()
    finally:
        os._exit(1)


def main():
    global inventory
    signal.signal(signal.SIGALRM, timeout)
    signal.setitimer(signal.ITIMER_REAL, 150)
    try:
        with open(os.devnull, "w", encoding="utf-8") as quiet:
            with contextlib.redirect_stdout(quiet), contextlib.redirect_stderr(quiet):
                payload = json.load(sys.stdin, object_pairs_hook=unique_object)
                if not isinstance(payload, dict) or set(payload) != set(FILES):
                    raise ValueError("input must contain exactly the six pinned filenames")
                if any(not isinstance(payload[name], str) for name in FILES):
                    raise ValueError("all file contents must be strings")
                encoded = {name: payload[name].encode("utf-8") for name in FILES}
                for name in FILES:
                    path = ROOT / name
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_bytes(encoded[name])
                sys.path.insert(0, str(ROOT))
                loader = unittest.TestLoader()
                suite = loader.discover(str(ROOT / "tests"), "test_*.py", str(ROOT))
                if loader.errors:
                    raise ValueError("unittest loader errors")
                cases = list(flatten(suite))
                ids = [test.id() for test in cases]
                if len(set(ids)) != len(ids):
                    raise ValueError("duplicate discovered test IDs")
                inventory = hashlib.sha256("\n".join(sorted(ids)).encode("utf-8")).hexdigest()
                if not ids or suite.countTestCases() != len(ids):
                    raise ValueError("discovery count mismatch")
                suite.run(result)
                if sorted(result.seen) != sorted(ids) or result.testsRun != len(ids):
                    raise ValueError("executed tests do not match discovery inventory")
    except BaseException as exc:
        lab_failure("lab.replay", summary(exc))
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
    emit()


if __name__ == "__main__":
    main()
