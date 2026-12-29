"""Exercise provider limits without contacting Groq, GitHub or Drive."""
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, call, patch

import groq_drive_transcribe as g


def reply(status, after=None, body=None):
    headers = {} if after is None else {"Retry-After": str(after)}
    r = Mock(status_code=status, headers=headers)
    r.json.return_value = body
    return r


class Limits(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.path = root / "state.json"
        self.output = root / "outputs"
        self.summary = root / "summary"
        self.audio = root / "chunk.mp3"
        self.audio.write_bytes(b"test")
        for p in (
            patch.dict(os.environ, ASR_QUOTA_FILE=str(self.path), GITHUB_OUTPUT=str(self.output),
                       GITHUB_STEP_SUMMARY=str(self.summary)),
            patch.object(g, "MAX_GROQ_WAIT_SEC", 180),
            patch.object(g, "DRIVE_ROOT_ID", g.HLS_ROOT),
            patch.object(g.time, "time", return_value=1000),
        ):
            p.start()
            self.addCleanup(p.stop)
        self.sleep = self.enterContext(patch.object(g.time, "sleep"))
        self.enterContext(patch("builtins.print"))
        self.post = self.enterContext(patch.object(g.requests, "post"))
        self.pool = g.GroqPool(["test-A", "test-B"])

    def test_long_429_shared_with_other_workflows_and_force(self):
        self.post.return_value = reply(429, 900)
        with self.assertRaises(g.RateLimitRestError):
            self.pool.transcribe_chunk(self.audio)
        self.post.assert_called_once()
        self.sleep.assert_not_called()
        self.assertEqual(json.loads(self.path.read_text()), {"groq": 1901})
        self.assertIn("quota_changed=true", self.output.read_text())
        with patch.object(g, "DRIVE_ROOT_ID", "main"), patch.object(
                g.sys, "argv", ["asr", "--discover", "--force"]), patch.object(
                g, "get_drive_token", side_effect=AssertionError):
            g.main()
        self.assertIn("should_run=false", self.output.read_text())
        self.assertIn("ASR deferred", self.summary.read_text(encoding="utf-8"))
        with patch.object(g.time, "time", return_value=1901):
            g.check_quota()

    def test_small_retry_after_and_success(self):
        self.post.side_effect = [reply(429, 32.2), reply(200, body={"segments": []})]
        self.assertEqual(self.pool.transcribe_chunk(self.audio), [])
        self.sleep.assert_called_once_with(34)
        self.assertFalse(self.path.exists())

    def test_repeated_short_waits_have_total_budget(self):
        self.post.return_value = reply(429, 85)
        with self.assertRaises(g.RateLimitRestError):
            self.pool.transcribe_chunk(self.audio)
        self.assertEqual(self.sleep.call_args_list, [call(86), call(86)])
        self.assertEqual(self.post.call_count, 3)

    def test_missing_retry_after_backs_off(self):
        self.post.return_value = reply(429)
        with self.assertRaises(g.RateLimitRestError):
            self.pool.transcribe_chunk(self.audio)
        self.assertEqual(self.sleep.call_args_list, [call(46), call(91)])
        self.assertEqual(g.quota_state()["groq"], 1181)

    def test_deadline_before_sleep(self):
        self.pool.deadline = 1010
        self.post.return_value = reply(429, 45)
        with self.assertRaises(g.RateLimitRestError):
            self.pool.transcribe_chunk(self.audio)
        self.sleep.assert_not_called()

    def test_explicit_local_fallback_keeps_network_paused(self):
        self.pool.fallback_model = "fixture"
        self.post.return_value = reply(429, 800)
        with patch.object(self.pool, "_transcribe_local", return_value=[]) as local:
            for _ in range(2):
                self.assertEqual(self.pool.transcribe_chunk(self.audio), [])
        self.assertEqual(local.call_count, 2)
        self.post.assert_called_once()
        self.assertEqual(g.quota_state()["groq"], 1801)

    def test_auth_is_not_rate_limit(self):
        self.post.return_value = reply(401)
        with self.assertRaises(g.BackendRejected):
            self.pool.transcribe_chunk(self.audio)
        self.post.assert_called_once()
        self.assertFalse(self.path.exists())

    def test_drive_403_not_all_permission_errors_are_quota(self):
        denied = reply(403, body={"error": {"errors": [{"reason": "forbidden"}]}})
        self.assertIs(g.drive_request(Mock(return_value=denied), "test"), denied)
        self.sleep.assert_not_called()
        for reason in ["userRateLimitExceeded", "rateLimitExceeded"]:
            limited = reply(403, 490, {"error": {"errors": [{"reason": reason}]}})
            with self.assertRaises(g.RateLimitRestError):
                g.drive_request(Mock(return_value=limited), "test")
        self.assertEqual(g.quota_state(), {"drive2": 1491})
        with patch.object(g, "DRIVE_ROOT_ID", "main"):
            g.check_quota()

    def test_drive_upload_429_preserves_id_and_body(self):
        self.post.side_effect = [reply(429, 8), reply(201)]
        with patch.object(g, "auth", return_value={}), patch.object(
                g.requests, "get", return_value=reply(200, body={"ids": ["fixed"]})) as ids, \
                patch.object(g, "verify_file") as verify:
            g.create_verified("folder", "track", b"ok", "text/plain")
        ids.assert_called_once()
        self.sleep.assert_called_once_with(9)
        self.assertEqual(self.post.call_args_list[0], self.post.call_args_list[1])
        verify.assert_called_once_with("fixed", "folder", "track", b"ok")

    def test_limit_stops_batch_without_marking_anything_done(self):
        rows = [dict(code="EX-123"), dict(code="EX-234")]
        with patch.object(g.sys, "argv", ["asr", "--targets-file", str(self.audio)]), \
                patch.object(g, "shard_targets", return_value=rows), \
                patch.object(g, "load_groq_keys", return_value=["test"]), \
                patch.object(g, "auth"), patch.object(
                g, "transcribe_movie", side_effect=g.RateLimitRestError("test")) as convert:
            self.audio.write_text("[]")
            g.main()
        convert.assert_called_once()
        self.assertIn("EX-123", self.summary.read_text(encoding="utf-8"))
        self.assertFalse(list(self.audio.parent.glob("*.srt")))

    def test_corrupt_cache_does_not_authorize_retry(self):
        self.path.write_text('{"groq":"not a time"}')
        with self.assertRaises(ValueError):
            g.check_quota()


if __name__ == "__main__":
    unittest.main()
