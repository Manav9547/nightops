"""Independent regression probes. Execute only inside the constrained container."""
import ast
import dataclasses
import json
import re
import signal
import sys
import types

LABELS = {
    "score": ("negative", "negative-inverted", "fractional", "fractional-inverted", "saturated", "saturated-inverted", "null", "null-inverted"),
    "suffix": ("zinc", "syncorp", "distinct-inc", "zinc-inc", "private-limited", "spaces", "empty"),
    "redundant": ("public-member", "public-nonmember", "redacted-member", "redacted-nonmember"),
}


def selected_function(tree, name):
    matches = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == name]
    if len(matches) != 1:
        raise ValueError("ambiguous definition")
    return matches[0]


def execute(nodes, namespace):
    module = ast.fix_missing_locations(ast.Module(body=nodes, type_ignores=[]))
    exec(compile(module, "<selected>", "exec"), namespace)


def score(tree):
    namespace = {}
    execute([selected_function(tree, "safe_norm")], namespace)
    function = namespace["safe_norm"]
    cases = [(-1, False, 0), (-1, True, 1), (25, False, 0.25), (25, True, 0.75), (150, False, 1), (150, True, 0), (None, False, 0), (None, True, 0)]
    def check(case):
        value, invert, expected = case
        result = function(value, max_val=100, invert=invert)
        return type(result) in (int, float) and 0 <= result <= 1 and abs(result - expected) < 1e-9
    return cases, check


def suffix(tree):
    assignments = [node for node in tree.body if isinstance(node, ast.Assign) and any(isinstance(target, ast.Name) and target.id == "SUFFIXES_TO_STRIP" for target in node.targets)]
    classes = [node for node in tree.body if isinstance(node, ast.ClassDef) and node.name == "NormalizedName"]
    sorts = [node for node in tree.body if isinstance(node, ast.Expr) and isinstance(node.value, ast.Call) and isinstance(node.value.func, ast.Attribute) and isinstance(node.value.func.value, ast.Name) and node.value.func.value.id == "SUFFIXES_TO_STRIP" and node.value.func.attr == "sort"]
    if len(assignments) != 1 or not isinstance(assignments[0].value, ast.List) or len(classes) != 1 or len(sorts) != 1:
        raise ValueError("missing suffix definitions")
    # Stable stand-ins: phonetic encoders are deliberately not part of this contract.
    phonetics = types.SimpleNamespace(soundex=lambda text: "S000" if text else "", metaphone=lambda text: "META" if text else "")
    namespace = {"re": re, "dataclass": dataclasses.dataclass, "jellyfish": phonetics, "__name__": "__main__"}
    execute([assignments[0], sorts[0], classes[0], selected_function(tree, "normalize_business_name")], namespace)
    cases = [("Zinc", "zinc"), ("Syncorp", "syncorp"), ("Distinct Inc", "distinct"), ("Zinc, Inc.", "zinc"), ("Acme Private Limited", "acme"), ("  Acme   Inc  ", "acme"), ("", "")]
    def check(case):
        raw, expected = case
        return namespace["normalize_business_name"](raw).suffix_stripped == expected
    return cases, check


def redundant(tree):
    # Select only this assignment; never execute main or check_environment.
    checker = selected_function(tree, "main")
    # Do not descend into nested functions/classes when looking for the assignment.
    def assignments(node):
        for child in ast.iter_child_nodes(node):
            if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
                continue
            if isinstance(child, ast.Assign) and len(child.targets) == 1 and isinstance(child.targets[0], ast.Name) and child.targets[0].id == "shown":
                yield child
            yield from assignments(child)
    matches = list(assignments(checker))
    if len(matches) != 1:
        raise ValueError("ambiguous shown assignment")
    code = compile(ast.fix_missing_locations(ast.Module(body=matches, type_ignores=[])), "<shown>", "exec")
    cases = [(value, member) for value in ("public-value", "[REDACTED]") for member in (True, False)]
    def check(case):
        value, member = case
        namespace = {"value": value, "name": "EXAMPLE", "SECRET_VARS": {"EXAMPLE"} if member else set()}
        exec(code, namespace)
        return namespace["shown"] is value
    return cases, check


def main():
    signal.alarm(5)
    contract = sys.argv[1]
    labels = LABELS[contract]
    failed = []
    try:
        source = sys.stdin.read(1_048_577)
        if len(source) > 1_048_576:
            raise ValueError("source too large")
        tree = ast.parse(source, filename="<candidate>")
        # Validate the entire source, including constructs not selected below.
        compile(tree, "<candidate>", "exec")
        cases, check = {"score": score, "suffix": suffix, "redundant": redundant}[contract](tree)
        for label, case in zip(labels, cases, strict=True):
            try:
                if not check(case):
                    failed.append(label)
            except BaseException:
                failed.append(label)
    except BaseException:
        failed = list(labels)
    print(json.dumps({"tests": len(labels), "failed": failed}, separators=(",", ":")))


if __name__ == "__main__":
    main()
