"""rebas.tw open data -> per-game replay timeline, with base runners reconstructed.

Usage: python pipeline/convert.py data/raw web/public/games [--write SUBSTRING]
All games are always validated; only file names containing SUBSTRING are written.

The source only says a runner "advanced", not where to. Runners never pass one
another, so the ordered list of surviving runners plus the occupied-base bitmask
(PA.bases before the final event, PA.endBases after it) fixes everyone's base.
Steals and pick-offs earlier in the plate appearance are walked forward one base
at a time from where the previous plate appearance left the runners.

Every event lists its runners, lead runner first: `on0` names, `at` their bases,
`to` where they went (4 = home), `on1` who is left. For a runner put out before the
final event, `to` is the base he was going for, or, if he was picked off, the one he
held; for one put out on the final event it is null, as the source does not say where.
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


class Runner:
    """Someone on base. His name can change (pinch runner) or be learnt late (tiebreak runner)."""

    def __init__(self, name, since):
        self.names = [(since, name)]
        self.guess = False

    @property
    def name(self):
        return self.names[-1][1]

    def rename(self, name, since):
        if self.name is None:
            self.names = [(self.names[0][0], name)]
        else:
            self.names.append((since, name))

    def at(self, when):
        return next((n for since, n in reversed(self.names) if since <= when), self.names[0][1])


def walk(evs, last, start, before, end, stats):
    """Fill in `at` and `to` of every event. start/before/end: bases at the start, before the final event, after it."""
    cur = {r: b for r, b in zip(evs[0]["_on0"], start)} if evs else {}
    goal = dict(zip(evs[last]["_on0"], before)) if last >= 0 else {}
    left = Counter(r for ev in evs[:max(last, 0)] for r, m in ev["_moves"] if r)
    for r in cur:   # moved, but no record of it: he was there all along
        if not left[r] and r in goal and cur[r] != goal[r]:
            stats["unrecorded-advance"] += 1
            cur[r] = goal[r]
    for i, ev in enumerate(evs):
        if i == last:
            for r in ev["_on0"]:
                if cur.get(r) != goal.get(r):
                    stats["mid-base-mismatch"] += 1
            cur = dict(goal)
        ev["at"] = [cur.get(r) for r in ev["_on0"]]
        if i == last:
            done = dict(zip(ev["_on1"], end))
            scored = {r for r, m in ev["_moves"] if m["run"]}
            ev["to"] = [4 if r in scored else done.get(r) for r in ev["_on0"]]
            continue
        nxt = dict(cur)
        for r, m in ev["_moves"]:
            if r is None or r not in nxt:
                continue
            left[r] -= 1
            if m["run"]:
                nxt[r] = 4
            elif m["t"] == "PO":
                pass
            elif m["out"]:
                nxt[r] = min(4, nxt[r] + 1)
            else:
                nxt[r] = goal[r] if not left[r] and goal.get(r, 0) > nxt[r] else min(3, nxt[r] + 1)
        ev["to"] = [nxt.get(r) for r in ev["_on0"]]
        cur = {r: nxt.get(r) for r in ev["_on1"]}


def convert(game, stats):
    out, half_key, on, outs, fresh = [], None, [], 0, False   # on: runners, lead runner first
    held, nine = [], {}   # bases they hold; last known line-up per half
    runs_for, seen = [], None   # substitutions that can only be a pinch runner; last (pitcher, catcher)
    rows = ordered_pas(game)
    # The box score lists every player under his place in the batting order, in the order they came in.
    order = [{b["playerName"]: b["order"] for b in game[side + "BatterBox"] or []} for side in ("away", "home")]
    played = [set(), set()]

    def heir(side, x):
        """The next man in the same place in the order, if he has not been in the game yet."""
        spot = order[side].get(x.name)
        line = [n for n, o in order[side].items() if o == spot] if spot is not None else []
        after = line[line.index(x.name) + 1:] if x.name in line else []
        return after[0] if after and after[0] not in played[side] else None

    for idx, (inning, half, _, p) in enumerate(rows):
        fixes = []
        if (inning, half) != half_key:
            half_key, on, outs, fresh, held = (inning, half), [], 0, True, []
            runs_for, seen = [], None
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
                held = bases_of(p["bases"])
                on = [Runner(None, (idx, -1)) for _ in held]
                fixes.append("tiebreak-runner")
        # The source calls the pitch that hits the batter a ball ("B"). It keeps that code here, but unlike in the source it is
        # not counted: he goes to first for being hit, and at three balls the scoreboard would show a fourth.
        struck_by = max((i for i, e in enumerate(events) if e["type"] == "PITCH"), default=-1) if p["result"] == "HBP" else -1
        balls = strikes = 0
        evs = []
        start = list(on)
        arrives = not p["isPH"] and p["batterName"] not in played[half]   # new to the game: one of the substitutions is his own
        for i, e in enumerate(events):
            rs = e.get("runners") or []
            want = len(bases_of(p["bases"]))
            battery = (e["pitcherName"], e["catcherName"])
            if e["type"] == "SUB" and on and battery == seen and not e.get("fielderNames"):
                same_nine = not p["fielderNames"] or p["fielderNames"] == nine.get(half, p["fielderNames"])
                if same_nine and arrives:
                    arrives = False
                    stats["batter-came-on"] += 1
                elif same_nine and not (p["isPH"] and not any(x["type"] == "PITCH" for x in events[:i])):
                    pairs = [(x, h) for x in on for h in [heir(half, x)] if h]
                    if len(pairs) == 1:   # only one man on base has somebody waiting to take his place
                        pairs[0][0].rename(pairs[0][1], (idx, i))
                        pairs[0][0].guess = True
                        played[half].add(pairs[0][1])
                        stats["pinch-runner-by-order"] += 1
                    else:
                        runs_for.append((idx, i))
            seen = battery
            if i == last and len(on) != want:
                stats["bad-before"] += 1
                fixes.append("bad-before")
                on = (on + [Runner(None, (idx, i)) for _ in range(3)])[:want]
            # Name unknown runners. Movers absent from `on` are pinch/tiebreak runners.
            movers = [r["runnerName"] for r in rs if r["type"] != "PA"]
            names = [x.name for x in on]
            sub = max((k for k in range(i) if events[k]["type"] == "SUB"), default=-1)
            for n in [n for n in dict.fromkeys(movers) if n not in names and n != p["batterName"]]:
                slot = next((k for k, x in enumerate(on) if x.name is None), None)
                spot = order[half].get(n)
                same = [k for k, x in enumerate(on) if x.name and x.name not in movers and spot is not None and order[half].get(x.name) == spot]
                if slot is None and len(same) == 1:
                    slot = same[0]
                if slot is None:
                    idle = [k for k, x in enumerate(on) if x.name not in movers]
                    slot = idle[0] if idle else None
                    if len(idle) > 1:
                        stats["ambiguous-pinch"] += 1
                if slot is None:
                    stats["orphan-runner"] += 1
                    fixes.append("orphan-runner")
                    continue
                fixes.append("pinch-runner" if on[slot].name else "named-runner")
                # He came on at the substitution, which can be well before he first moved.
                come = [w for w in runs_for if w >= on[slot].names[-1][0]]
                here = [w for w in come if w[0] == idx]
                when = (here or come or [(idx, sub)])[-1]
                if when in runs_for:
                    runs_for.remove(when)
                    stats["pinch-runner-dated"] += 1
                if on[slot].guess:   # the order pointed at the wrong man; he came on just the same
                    when = on[slot].names.pop()[0]
                    on[slot].guess = False
                    stats["order-guess-corrected"] += 1
                on[slot].rename(n, when)
                played[half].add(n)
            before = list(on)
            moves, who = [], []
            for r in rs:
                n = r["runnerName"]
                x = next((x for x in on if x.name == n), None) if r["type"] != "PA" else None
                if r["isOut"]:
                    outs += 1
                if r["type"] == "PA":
                    if not r["isOut"] and not r["scored"]:
                        on.append(Runner(n, (idx, i)))
                elif (r["isOut"] or r["scored"]) and x:
                    on.remove(x)
                moves.append({"n": n, "t": r["type"], "out": r["isOut"], "run": r["scored"]})
                who.append((x, moves[-1]))
            ev = {"t": e["type"], "pitcher": e["pitcherName"], "moves": moves,
                  "_on0": before, "_on1": list(on), "_moves": who, "outs": outs}
            if e["type"] == "PITCH":
                code = e["pitchCode"]
                stats["pitches"] += 1
                stats["no-velocity"] += not (e.get("velocity") or "").strip()
                stats["no-location"] += not (e.get("coordX") or "").strip()
                num = lambda k: float(e[k]) if (e.get(k) or "").strip() else None
                # Source bug: one strikeout has four balls. The fourth is inside the strike zone, so probably that was a called strike;
                # not certain, so it counts as neither.
                if code == "B" and p["result"] == "SO" and balls == 3:
                    fixes.append("fourth-ball")
                elif code == "B" and i != struck_by:
                    balls += 1
                elif code in ("S", "SW", "FT", "TRY_BUNT", "FOUL_BUNT") or (code == "F" and strikes < 2):
                    strikes += 1
                ev.update(code=code, type=e.get("pitchType") or None, kph=num("velocity"),
                          x=num("coordX"), y=num("coordY"), b=balls, s=strikes)
            if e.get("fielderNames"):
                ev["field"] = e["fielderNames"]
            evs.append(ev)
        # Fielders changed during the plate appearance: earlier pitches had the previous nine.
        change = next((i for i, ev in enumerate(evs) if "field" in ev), 0)
        if change and nine.get(half) and any(ev["t"] == "PITCH" for ev in evs[:change]):
            evs[0]["field"] = nine[half]
        if p["fielderNames"]:
            nine[half] = p["fielderNames"]
        played[half].add(p["batterName"])
        played[1 - half].update(n for n in p["fielderNames"] or [] if n)
        end = bases_of(end_mask)
        if len(on) != len(end):
            stats["bad-after"] += 1
            fixes.append("bad-after")
            on = (on + [Runner(None, (idx, 99)) for _ in range(3)])[: len(end)]
            if last >= 0:
                evs[last]["_on1"] = list(on)
        walk(evs, last, held, bases_of(p["bases"]), end, stats)
        held = end
        pitched = [ev for ev in evs if ev["t"] == "PITCH"]
        # Three balls at most, but for the pitch that makes it a walk.
        stats["bad-balls"] += any(ev["b"] > 3 for ev in (pitched[:-1] if p["result"] == "uBB" else pitched))
        if outs != p["endOuts"]:
            stats["bad-outs"] += 1
            outs = p["endOuts"]
        stats["PA"] += 1
        for f in fixes:
            stats["fix:" + f] += 1
        out.append({
            "i": idx, "inn": inning, "half": half, "batter": p["batterName"], "bh": p["batterHand"],
            "pitcher": p["pitcherName"], "ph": p["pitcherHand"], "field": p["fielderNames"],
            "bases0": p["bases"], "bases1": end_mask, "onStart": start, "onEnd": list(on),
            "score0": [p["awayScores"], p["homeScores"]], "score1": [p["endAwayScores"], p["endHomeScores"]],
            "outs0": p["outs"], "outs1": p["endOuts"], "result": p["result"], "rbi": p["RBI"],
            "loc": p["locationCode"] or None, "traj": p["trajectory"] or None, "hard": p["hardness"] or None,
            "homeWE": float(p["homeWE"] or 0), "wpa": float(p["WPA"] or 0), "events": evs,
        })
    hand = {o["pitcher"]: o["ph"] for o in out}
    for o in out:   # names last: some are only learnt innings later
        for i, ev in enumerate(o["events"]):
            ev["on0"], ev["on1"] = ([r.at((o["i"], i)) for r in ev.pop(k)] for k in ("_on0", "_on1"))
            del ev["_moves"]
            if ev["pitcher"] != o["pitcher"]:
                ev["ph"] = hand.get(ev["pitcher"], o["ph"])
        o["onStart"] = [r.at((o["i"], -1)) for r in o["onStart"]]
        o["onEnd"] = [r.at((o["i"], 99)) for r in o["onEnd"]]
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
