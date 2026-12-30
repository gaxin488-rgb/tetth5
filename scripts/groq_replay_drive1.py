"""Bounded Drive 1 replay while Drive 2 is idle or temporarily paused."""
import json
import os
import time
from datetime import datetime, timezone
from pathlib import Path

import groq_drive_transcribe as g


def pending(cutoff, state):
    folders, tracks, srts = g.scan_library({}, False, set())
    # Snapshot by source creation time, not modification time of old subtitles.
    tracks = [t for t in tracks if t.get("createdTime") and
              datetime.fromisoformat(t["createdTime"].replace("Z", "+00:00")) <= cutoff]
    rows = g.discover_targets(folders, tracks, srts, set(), True, replay=True)
    remaining = [r for r in rows if r["audio_sha"] not in state["review"]]
    print(f"[DRIVE1] {len(folders)} folders, {len(remaining)} pending unique MP3, "
          f"{sum(len(r['sources']) for r in remaining)} pending folders, "
          f"{len(state['review'])} for review", flush=True)
    return g.shard_targets(remaining, 0, 1)


def run():
    reason = os.getenv("DRIVE2_SCAN")
    allowed = reason == "no_pending_mp3" or (reason == "drive2_paused" and g.drive2_paused())
    if (g.DRIVE_ROOT_ID != g.DRIVE1_ROOT or not allowed
            or os.getenv("ONLY_CODES") or os.getenv("SKIP_RERUN_QUEUE")):
        raise ValueError("Requires idle or paused Drive 2 and the original Drive 1 root")
    cutoff = datetime.fromisoformat(os.environ["DRIVE1_REPLAY_V3"].replace("Z", "+00:00"))
    if cutoff.tzinfo is None or cutoff > datetime.now(timezone.utc):
        raise ValueError("Expected a fixed UTC cutoff in the past")
    path = g.OUT_DIR / g.REPLAY_BUCKET / "progress.json"
    state = json.loads(path.read_bytes()) if path.exists() else {
        "cutoff": cutoff.isoformat(), "verified": 0, "review": {}, "finished": False,
    }
    if state["cutoff"] != cutoff.isoformat():
        raise ValueError("Replay cutoff changed")
    if state["finished"]:
        print("[DRIVE1] Replay closed")
        return
    g.check_quota()
    g.auth()
    manifest = Path(os.environ["TARGETS_FILE"])
    path.parent.mkdir(parents=True, exist_ok=True)

    def save():
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(g.encode(state))
        tmp.replace(path)

    if os.environ["REPLAY_STEP"] == "discover":
        rows = pending(cutoff, state)
        state.setdefault("initial_unique", len(rows))
        state["pending_at_scan"] = len(rows)
        state["finished"] = not rows
        save()
        if not rows:
            return
        manifest.write_text(json.dumps(rows[:120], default=str), encoding="utf-8")
        g.write_gh_outputs({"count": str(len(rows)), "first": rows[0]["code"]})
        return
    if os.environ["REPLAY_STEP"] != "transcribe" or not path.is_file():
        raise ValueError("Missing Drive 1 discovery state")
    rows = g.shard_targets(json.loads(manifest.read_bytes()), 0, 1)
    keys = g.load_groq_keys()
    if not keys:
        raise g.BackendRejected("Missing Groq keys")
    pool = g.GroqPool(keys)
    # Yield to the next priority scan. Resume from verified chunks on timeout/429.
    pool.deadline = time.time() + 35 * 60
    failures = 0
    for row in rows:
        if time.time() >= pool.deadline:
            break
        try:
            if g.transcribe_movie(pool, row, replay=True):
                state["verified"] += 1
        except g.CoverageReview as exc:
            state["review"][row["audio_sha"]] = {"code": row["code"], "reason": str(exc)}
            print(f"::warning::[DRIVE1] {row['code']} requires review: {exc}", flush=True)
        except (g.BackendRejected, g.RateLimitRestError):
            raise
        except Exception as exc:
            # A corrupt track must not starve the rest. Transient errors stay pending.
            failures += 1
            print(f"::warning::[DRIVE1] {row['code']} pending retry: {type(exc).__name__}", flush=True)
            if failures >= 3:
                raise
        save()
    print(f"[DRIVE1] verified={state['verified']}, review={len(state['review'])}", flush=True)


if __name__ == "__main__":
    try:
        run()
    except g.RateLimitRestError as exc:
        g.report_pause(str(exc))
