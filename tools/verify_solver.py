#!/usr/bin/env python3
"""Cross-check the game solver of Penalty Arena against SciPy.

The game's "equilibrium" comes from a small simplex solver written in JavaScript
(js/core.js, PA.solveZeroSum). This script asks Node for the answer of every pitch and
solves the very same zero-sum game again with SciPy's linear programming. The two must
agree on the value of the game and on how often to shoot at / dive to each zone.

    python3 tools/verify_solver.py          (needs: node, numpy, scipy)
"""
import json
import subprocess
import sys
from pathlib import Path

try:
    import numpy as np
    from scipy.optimize import linprog
except ImportError:
    sys.exit("This check needs numpy and scipy:  pip install numpy scipy")

ROOT = Path(__file__).resolve().parent.parent

DUMP = r"""
const lib = require('./tools/node-env.js');
const out = {};
lib.rulesets.ids().forEach((id) => {
  const rules = lib.rulesets.get(id);
  const eq = lib.equilibrium(rules);
  out[id] = { goal: rules.goal, value: eq.value, kick: eq.kick, dive: eq.dive };
});
process.stdout.write(JSON.stringify(out));
"""


def solve(goal):
    """Kicker's optimal mix and the value of the game (kicker maximises, keeper minimises)."""
    g = np.array(goal)                      # g[k][d]: chance of a goal
    n, m = g.shape
    # variables: p_0..p_{n-1}, v      maximise v  ->  minimise -v
    c = np.zeros(n + 1)
    c[-1] = -1
    # for every keeper choice d:  v - sum_k p_k g[k][d] <= 0
    a_ub = np.hstack([-g.T, np.ones((m, 1))])
    b_ub = np.zeros(m)
    a_eq = np.hstack([np.ones((1, n)), np.zeros((1, 1))])
    res = linprog(c, A_ub=a_ub, b_ub=b_ub, A_eq=a_eq, b_eq=[1.0], bounds=[(0, None)] * n + [(None, None)], method="highs")
    assert res.success, res.message
    kick = res.x[:n]
    value = res.x[-1]
    # the keeper's mix is the dual of the same problem
    dive = -res.ineqlin.marginals
    return value, kick, dive / dive.sum()


def main():
    dumped = subprocess.run(["node", "-e", DUMP], cwd=ROOT, check=True, capture_output=True, text=True).stdout
    pitches = json.loads(dumped)
    worst = 0.0
    for pid, p in pitches.items():
        value, kick, dive = solve(p["goal"])
        d_value = abs(value - p["value"])
        d_kick = float(np.max(np.abs(kick - np.array(p["kick"]))))
        d_dive = float(np.max(np.abs(dive - np.array(p["dive"]))))
        worst = max(worst, d_value, d_kick, d_dive)
        print(f"{pid:8s} value  js {p['value']:.6f}  scipy {value:.6f}   max |diff| kick {d_kick:.1e}  dive {d_dive:.1e}")
    ok = worst < 1e-6
    print("OK: the two solvers agree" if ok else f"MISMATCH (largest difference {worst:.2e})")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
