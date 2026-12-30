"""One-shot replay is additive, Drive 1 only, and gated by full Drive 2 discovery."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

import groq_drive_transcribe as g
import groq_replay_drive1 as replay


class ReplayTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.file = self.base / "targets.json"
        self.state = self.base / g.REPLAY_BUCKET / "progress.json"
        env = patch.dict(os.environ, dict(DRIVE2_SCAN="no_pending_mp3", REPLAY_STEP="discover",
                         DRIVE1_REPLAY_V3="2026-12-30T01:00:00Z", TARGETS_FILE=str(self.file)), clear=True)
        env.start()
        self.addCleanup(env.stop)
        self.track = dict(id="mp3", name="EX-123.mp3", size="5", parents=["a"],
                          sha256Checksum=g.sha(b"audio"), createdTime="2026-01-01T00:00:00Z")
        self.old = dict(name="EX-123.ja.srt", parents=["a"], size="10")
        self.files = [self.track, self.old]
        settings = patch.multiple(g, DRIVE_ROOT_ID=g.DRIVE1_ROOT, OUT_DIR=self.base, auth=Mock(),
                                  load_groq_keys=Mock(return_value=["test"]),
                                  scan_library=Mock(return_value=(
                                      {"a": {"name": "EX-123"}}, [self.track], [self.old])))
        settings.start()
        self.addCleanup(settings.stop)

    def test_maintenance_skips_hls_even_when_forced_and_expires(self):
        with patch.dict(os.environ, DRIVE1_ONLY_UNTIL="2027-01-02T15:10:00Z"), \
                patch.object(g, "DRIVE_ROOT_ID", g.HLS_ROOT), \
                patch.object(g.sys, "argv", ["asr", "--discover", "--force"]), \
                patch.object(g, "run_discover") as scan, patch.object(g, "write_gh_outputs") as out:
            deadline = g.datetime.fromisoformat(os.environ["DRIVE1_ONLY_UNTIL"]).timestamp()
            with patch.object(g.time, "time", return_value=deadline - 1):
                g.main()
            scan.assert_not_called()
            self.assertEqual(out.call_args.args[0]["reason"], "drive2_paused")
            self.assertEqual(out.call_args.args[0]["should_run"], "false")
            with patch.object(g.time, "time", return_value=deadline):
                g.main()
            scan.assert_called_once()

    def test_pause_needs_active_deadline_and_respects_groq_cooldown(self):
        with patch.dict(os.environ, DRIVE2_SCAN="drive2_paused"):
            with self.assertRaises(ValueError):
                replay.run()
            with patch.dict(os.environ, DRIVE1_ONLY_UNTIL="2000-01-01T00:00:00Z"), self.assertRaises(ValueError):
                replay.run()
            with patch.dict(os.environ, DRIVE1_ONLY_UNTIL="2099-01-01T00:00:00Z"):
                with patch.object(g, "check_quota", side_effect=g.RateLimitRestError), self.assertRaises(g.RateLimitRestError):
                    replay.run()
                g.auth.assert_not_called()
                replay.run()
                self.assertTrue(self.file.exists())

    def test_priority_and_wrong_root(self):
        for reason in ("ready", "waiting", "rate_limit_rest", "other_run_active", ""):
            with patch.dict(os.environ, DRIVE2_SCAN=reason), self.assertRaises(ValueError):
                replay.run()
        with patch.object(g, "DRIVE_ROOT_ID", g.HLS_ROOT), self.assertRaises(ValueError):
            replay.run()
        with patch.dict(os.environ, ONLY_CODES="EX-123"), self.assertRaises(ValueError):
            replay.run()
        g.auth.assert_not_called()

    def test_legacy_ignored_and_new_audio_excluded(self):
        (self.base / "rerun_done").mkdir()
        (self.base / "rerun_done/EX-123.ok").touch()
        folders, tracks, srts = g.scan_library.return_value
        folders["b"] = {"name": "EX-124"}
        tracks.append(dict(self.track, parents=["b"], createdTime="2026-12-31T00:00:00Z"))
        srts.append(dict(self.old, name=f"EX-123.groq-{self.track['sha256Checksum'][:16]}.ja.srt"))
        replay.run()
        rows = json.loads(self.file.read_bytes())
        self.assertEqual(list(rows[0]["sources"]), ["a"])
        srts.append(dict(self.old, name=g.replay_name("EX-123", rows[0]["audio_sha"]), sha256Checksum="a"*64))
        replay.run()
        self.assertTrue(json.loads(self.state.read_bytes())["finished"])
        replay.run()
        self.assertEqual(g.scan_library.call_count, 2)

    def test_rate_limit_does_not_complete_and_bad_coverage_does_not_block_queue(self):
        replay.run()
        with patch.dict(os.environ, REPLAY_STEP="transcribe"), patch.object(
                g, "transcribe_movie", side_effect=[g.RateLimitRestError(), g.CoverageReview("tail")]):
            with self.assertRaises(g.RateLimitRestError):
                replay.run()
            self.assertFalse(json.loads(self.state.read_bytes())["review"])
            replay.run()
        self.assertEqual(json.loads(self.state.read_bytes())["verified"], 0)
        replay.run()
        self.assertTrue(json.loads(self.state.read_bytes())["finished"])

    def test_mirror_and_drive_delivery_do_not_touch_original(self):
        replay.run()
        pool = Mock(fallback_model="")
        pool.transcribe_chunk.return_value = [
            {"text": f"大丈夫です{i}", "start": i, "end": i + 0.8} for i in range(6)]
        with patch.dict(os.environ, REPLAY_STEP="transcribe"), patch.multiple(
                g, GroqPool=Mock(return_value=pool), folder_files=Mock(return_value=self.files),
                get_drive_token=Mock(), old_starts=Mock(return_value=[0]),
                download_drive_file=Mock(side_effect=lambda t, f, p: p.write_bytes(b"audio")),
                get_duration=Mock(return_value=10), create_verified=Mock(return_value={}),
                upload_srt_to_drive=Mock(side_effect=lambda f, a, n, d, r: {"sha256Checksum": g.sha(d)})), \
                patch.object(g.subprocess, "run"):
            replay.run()
            g.old_starts.assert_called_once_with(self.old)
            self.assertEqual(g.upload_srt_to_drive.call_args.args[2],
                             g.replay_name("EX-123", self.track["sha256Checksum"]))
        self.assertEqual(len(list(self.state.parent.glob("*.ja.srt"))), 1)
        self.assertEqual(json.loads(self.state.read_bytes())["verified"], 1)
        self.assertFalse((self.base / "rerun_done").exists())
