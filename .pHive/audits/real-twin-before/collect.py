"""collect.py <kit scratch> <out dir>: the small, committed part of the Ariadne runs: metrics, the measures as
Markdown, contrast per screen and theme, and what `ariadne check` found, counted per rule and screen."""
import collections, glob, json, os, shutil, sys

kit, out = sys.argv[1:3]
os.makedirs(out, exist_ok=True)
rows, checks = [], []
for way in ("hand", "timeline", "both", "one"):
    for vp in ("desktop", "mobile"):
        for run in sorted(glob.glob(f"{kit}/runs/sosia-{way}-owner-{vp}-*"))[-1:]:
            name = f"{way}-{vp}"
            shutil.copy(f"{run}/measures.md", f"{out}/{name}-measures.md")
            graph = json.load(open(f"{run}/graph.json"))
            states = {s["id"]: s for s in graph["states"]}
            con = json.load(open(f"{run}/contrast.json"))
            for sid, themes in con["states"].items():
                for theme, r in themes.items():
                    rows.append({"run": name, "screen": states[sid]["route"], "theme": theme, "status": r["status"] if r["status"] == "ok" else f"{r['status']}: {r['skip']}", "failures": r.get("failures", 0), "review": r.get("needsReview", 0),
                                 "worst": [{"target": n.get("target"), "ratio": n.get("ratio") or n.get("contrastRatio")} for n in r.get("nodes", [])[:5]]})
            f = json.load(open(f"{run}/findings.json"))
            seen = {}
            for x in f["findings"]:
                sid = x.get("state") or x.get("stateId")
                route = (states.get(sid) or {}).get("route", "")
                key = (x.get("check") or x.get("rule"), x.get("class"), x.get("severity"), route)
                e = seen.setdefault(key, {"n": 0, "what": collections.Counter()})
                e["n"] += 1
                e["what"][str(x.get("evidence", ""))[:160]] += 1
            for (rule, cls, sev, route), e in sorted(seen.items(), key=lambda k: (k[0][2] != "major", str(k[0]))):
                checks.append({"run": name, "rule": rule, "class": cls, "severity": sev, "route": route, "count": e["n"], "examples": [w for w, _ in e["what"].most_common(3)]})
json.dump(checks, open(f"{out}/checks.json", "w"), indent=1)
json.dump(rows, open(f"{out}/contrast.json", "w"), indent=0)
with open(f"{out}/contrast.md", "w") as md:
    md.write("# Contrast, as Ariadne measured it\n\nWCAG AA, axe-core's color-contrast rule, on every state Ariadne could open again by its address. `review` is text axe could not decide.\n\n")
    md.write("| Run | Screen | Theme | States checked | States skipped | Failures | Review |\n|---|---|---|---|---|---|---|\n")
    by = collections.OrderedDict()
    for r in rows:
        e = by.setdefault((r["run"], r["screen"].split("?")[0], r["theme"]), [0, 0, 0, 0])
        e[0 if r["status"] == "ok" else 1] += 1
        e[2] += r["failures"]
        e[3] += r["review"]
    for k, e in by.items():
        md.write("| " + " | ".join(map(str, (*k, *e))) + " |\n")
shutil.copy(f"{kit}/metrics.jsonl", f"{out}/metrics.jsonl")
print(len(rows), "contrast rows,", sum(r["failures"] for r in rows), "failures;", len(checks), "check rows")
