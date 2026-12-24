"""rebas.tw open data -> per-game replay timeline, with base runners reconstructed.

Usage: python pipeline/convert.py data/raw web/public/games [--write SUBSTRING]
All games are always validated; only file names containing SUBSTRING are written.

The source only says a runner "advanced", not where to. Runners never pass one
another, so the ordered list of surviving runners plus the occupied-base bitmask
(PA.bases before the final event, PA.endBases after it) fixes everyone's base.
"""
import glob, json, os, sys
from collections import Counter

sys.stdout.reconfigure(encoding="utf-8")


def bases_of(mask):
    """Occupied bases, lead runner first."""
    return [b for b in (3, 2, 1) if mask & (1 << (b - 1))]


def ordered_pas(game):
    rows = []
    for half, side in ((0, "away"), (1, "home")):
        rows += [(p["inning"], half, i, p) for i, p in enumerate(game[side + "PAList"])]
    rows.sort(key=lambda r: r[:3])
    return rows


def convert(game, stats):
    out, half_key, on, outs, fresh = [], None, [], 0, False   # on: runner names, lead runner first
    rows = ordered_pas(game)
    for idx, (inning, half, _, p) in enumerate(rows):
        fixes = []
        if (inning, half) != half_key:
            half_key, on, outs, fresh = (inning, half), [], 0, True
        end_mask = p["endBases"]
        if p["result"] in ("HR", "IHR") and end_mask:   # source bug: HR leaves "runner on first"
            end_mask = 0
            fixes.append("hr-end-bases")

        events = p["events"] or []
        last = max((i for i, e in enumerate(events) if e["type"] != "SUB"), default=-1)
        # Extra innings open with tiebreak runners the data never announces. The half may
        # start with a SUB-only pseudo PA, so wait for the first one with real events.
        if fresh and last >= 0:
            fresh = False
            if inning > 9 and p["bases"]:
                on = [None] * len(bases_of(p["bases"]))
                fixes.append("tiebreak-runner")
        balls = strikes = 0
        evs = []
        start_names = list(on)
        for i, e in enumerate(events):
            rs = e.get("runners") or []
            if i == last and len(on) != len(bases_of(p["bases"])):
                stats["bad-before"] += 1
                fixes.append("bad-before")
                on = (on + [None] * 3)[: len(bases_of(p["bases"]))]
            before = list(on)
            # Name unknown runners. Movers absent from `on` are pinch/tiebreak runners.
            movers = [r["runnerName"] for r in rs if r["type"] != "PA"]
            new = [n for n in dict.fromkeys(movers) if n not in on and n != p["batterName"]]
            for n in new:
                slot = next((k for k, x in enumerate(on) if x is None), None)
                if slot is None:
                    idle = [k for k, x in enumerate(on) if x not in movers]
                    slot = idle[0] if len(idle) == 1 else None
                    if slot is None and idle:
                        slot = idle[0]
                        stats["ambiguous-pinch"] += 1
                if slot is None:
                    stats["orphan-runner"] += 1
                    fixes.append("orphan-runner")
                    continue
                fixes.append("pinch-runner" if on[slot] else "named-runner")
                on[slot] = n
            before = list(on)
            moves = []
            for r in rs:
                n = r["runnerName"]
                if r["isOut"]:
                    outs += 1
                if r["type"] == "PA":
                    if not r["isOut"] and not r["scored"]:
                        on.append(n)
                elif (r["isOut"] or r["scored"]) and n in on:
                    on.remove(n)
                moves.append({"n": n, "t": r["type"], "out": r["isOut"], "run": r["scored"]})
            ev = {"t": e["type"], "pitcher": e["pitcherName"], "moves": moves,
                  "on0": before, "on1": list(on), "outs": outs}
            if e["type"] == "PITCH":
                code = e["pitchCode"]
                stats["pitches"] += 1
                stats["no-velocity"] += not (e.get("velocity") or "").strip()
                stats["no-location"] += not (e.get("coordX") or "").strip()
                num = lambda k: float(e[k]) if (e.get(k) or "").strip() else None
                if code == "B":
                    balls += 1
                elif code in ("S", "SW", "FT", "TRY_BUNT", "FOUL_BUNT") or (code == "F" and strikes < 2):
                    strikes += 1
                ev.update(code=code, type=e.get("pitchType") or None, kph=num("velocity"),
                          x=num("coordX"), y=num("coordY"), b=balls, s=strikes)
            if e.get("fielderNames"):
                ev["field"] = e["fielderNames"]
            evs.append(ev)
        if len(on) != len(bases_of(end_mask)):
            stats["bad-after"] += 1
            fixes.append("bad-after")
            on = (on + [None] * 3)[: len(bases_of(end_mask))]
        if outs != p["endOuts"]:
            stats["bad-outs"] += 1
            outs = p["endOuts"]
        stats["PA"] += 1
        for f in fixes:
            stats["fix:" + f] += 1
        out.append({
            "i": idx, "inn": inning, "half": half, "batter": p["batterName"], "bh": p["batterHand"],
            "pitcher": p["pitcherName"], "ph": p["pitcherHand"], "field": p["fielderNames"],
            "bases0": p["bases"], "bases1": end_mask, "onStart": start_names, "onEnd": list(on),
            "score0": [p["awayScores"], p["homeScores"]], "score1": [p["endAwayScores"], p["endHomeScores"]],
            "outs0": p["outs"], "outs1": p["endOuts"], "result": p["result"], "rbi": p["RBI"],
            "loc": p["locationCode"] or None, "traj": p["trajectory"] or None, "hard": p["hardness"] or None,
            "homeWE": float(p["homeWE"] or 0), "wpa": float(p["WPA"] or 0), "events": evs,
        })
    for k, side in enumerate(("away", "home")):
        total = sum(int(s) for s in game[side + "Scores"] if str(s).isdigit())
        if out[-1]["score1"][k] != total:
            stats["bad-final-score"] += 1
    # Key moments: every scoring PA, topped up with the largest win-probability swings.
    keys = {o["i"] for o in out if o["score1"] != o["score0"]}
    for o in sorted(out, key=lambda o: -abs(o["wpa"])):
        if len(keys) >= 14:
            break
        keys.add(o["i"])
    numbers = {side: {b["playerName"]: b["playerNumber"]
                      for box in ("BatterBox", "PitcherBox") for b in game[side + box] or []}
               for side in ("away", "home")}
    return {"id": game["_file"][:-5], "season": game["season"], "seq": game["seq"], "date": game["date"],
            "stadium": game["stadium"], "away": game["awayTeam"], "home": game["homeTeam"],
            "awayScores": game["awayScores"], "homeScores": game["homeScores"], "numbers": numbers,
            "source": "野球革命 rebas.tw Open Data (ODC-By)", "key": sorted(keys), "pas": out}


def main():
    src, dst = sys.argv[1:3]
    want = sys.argv[sys.argv.index("--write") + 1] if "--write" in sys.argv else None
    os.makedirs(dst, exist_ok=True)
    stats = Counter()
    for f in sorted(glob.glob(src + "/*/*.json")):
        with open(f, encoding="utf-8-sig") as fh:
            game = json.load(fh)
        game["_file"] = os.path.basename(f)
        res = convert(game, stats)
        stats["games"] += 1
        if want and want in game["_file"]:
            path = os.path.join(dst, game["_file"])
            with open(path, "w", encoding="utf-8") as fh:
                json.dump(res, fh, ensure_ascii=False, separators=(",", ":"))
            print("wrote", path, os.path.getsize(path) // 1024, "KB")
    for k, v in sorted(stats.items()):
        print(f"{k:22}{v}")


main()
