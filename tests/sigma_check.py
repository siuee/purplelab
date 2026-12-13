"""Validates PURPLELAB Sigma exports with pySigma. Usage: python -I sigma_check.py exports.json
Input: JSON list of {"name", "yaml", "expect": {field|mods: value}}. Prints one line per rule; exit 1 on any failure."""
import json, sys
from sigma.rule import SigmaRule
from sigma.collection import SigmaCollection
from sigma.validators.core import validators as core_validators

items = json.load(open(sys.argv[1]))
validators = [cls() for name, cls in core_validators.items() if name in {
    "identifier_existence", "identifier_uniqueness", "duplicate_tag", "invalid_modifier_combinations", "dangling_detection", "all_of_them_condition", "number_as_string"}]
failed = 0
for it in items:
    try:
        rule = SigmaRule.from_yaml(it["yaml"])
        for cond in rule.detection.parsed_condition:
            cond.parse()
        issues = [str(i) for v in validators for i in v.validate(rule)]
        # check literal values survived wildcard escaping
        for sel_name, expected in it.get("expect", {}).items():
            det = rule.detection.detections[sel_name]
            item = det.detection_items[0]
            got = item.value[0]
            # literal characters only; wildcards may come only from the modifier (endswith adds one leading *)
            literal = "".join(p for p in got.s if isinstance(p, str))
            wildcards = sum(1 for p in got.s if not isinstance(p, str))
            allowed = {"equals": 0}.get(expected_mode := it.get("modes", {}).get(sel_name, "equals"), 1)
            if literal != expected or wildcards != allowed:
                issues.append(f"{sel_name}: literal {literal!r} (+{wildcards} wildcards) != {expected!r} (+{allowed})")
        if issues:
            failed += 1
            print("FAIL", it["name"], "; ".join(issues))
        else:
            print("ok  ", it["name"], "| condition:", rule.detection.condition[0])
    except Exception as e:
        failed += 1
        print("FAIL", it["name"], type(e).__name__, e)
sys.exit(1 if failed else 0)
