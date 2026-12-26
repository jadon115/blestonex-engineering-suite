#!/usr/bin/env python3
"""Second calculation of the Advisor's numbers, written separately from the app: exact fractions, and a plain search
for the number of modules instead of a division. Prints JSON; tests/unit/advisor.test.js holds the printed values.
    python3 tests/unit/advisor-reference.py
"""
from fractions import Fraction
import json


def channels(count, spare):
    need, target = 0, Fraction(count) * (1 + Fraction(str(spare)) / 100)
    while need < target:
        need += 1
    return need


def modules(need, onboard, per):
    n = 0
    while onboard + n * per < need:
        n += 1
    return n


# signals per item: DI, DO, AI, AO
JOB = {"blower VFD": (2, (3, 1, 1, 1)), "pump DOL": (2, (3, 1, 0, 0)), "DO analyser": (1, (0, 0, 1, 0)),
       "level transmitter": (1, (0, 0, 1, 0)), "panel": (1, (2, 0, 0, 0))}
counts = [sum(n * s[i] for n, s in JOB.values()) for i in range(4)]
out = {"counts": counts}
# (on-board DI, DO), channels per module DI DO AI AO
SYSTEMS = {"clx5380": ((0, 0), (16, 16, 8, 4)), "micro850": ((14, 10), (16, 16, 4, 4)),
           "s71200_1214C": ((14, 10), (16, 16, 4, 2)), "et200sp": ((0, 0), (16, 16, 4, None))}
for spare in (0, 10, 14, 15, 20, 25):
    need = [channels(c, spare) for c in counts]
    out[f"need_{spare}"] = need
    for name, (on, per) in SYSTEMS.items():
        out[f"{name}_{spare}"] = [modules(need[i], on[i] if i < 2 else 0, per[i]) if per[i] else None for i in range(4)]
out["sweep"] = [[c, s, channels(c, s)] for c in (1, 3, 5, 7, 10, 14, 25, 33, 40, 100, 111) for s in (0, 5, 7.5, 10, 12.5, 15, 20, 30, 33.3)]
print(json.dumps(out))
