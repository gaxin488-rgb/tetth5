import unittest
from unittest.mock import patch, Mock
from scripts import groq_drive_transcribe as g


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.rows = [(i, i + 1, "sample") for i in range(0, 1600, 50)]
        self.cache = g.Parts("folder", [], "audio", {}, "none")

    def test_no_unneeded_requests(self):
        fail = Mock(side_effect=AssertionError)
        self.assertIs(g.recover_coverage(self.rows, 2000, {}, self.cache, fail), self.rows)
        self.assertEqual(g.recovery_intervals([(1200, 1201, "a")], 1801), [])

    def test_gap_and_tail(self):
        rows = [(1300, 1301, "a"), (2600, 2602, "b")]
        self.assertEqual(g.recovery_intervals(rows, 4000),
                         [(0, 1300), (1301, 2600), (2602, 4000)])

    def test_silence_does_not_pass(self):
        cache = Mock()
        cache.transcribe.return_value = [
            dict(start=10, end=13, text="test", no_speech_prob=0.99)]
        rows = g.recover_coverage(self.rows, 2600, {}, cache, None)
        self.assertEqual(rows, self.rows)
        with self.assertRaisesRegex(ValueError, "tail"):
            g.validate_cues(rows, 2600, [])

    def test_real_segments_and_resume(self):
        with self.assertRaisesRegex(ValueError, "tail"):
            g.validate_cues(self.rows, 2600, [])
        def store(folder, name, data, mime):
            return dict(name=name, sha256Checksum=g.sha(data), data=data)
        def infer(start, length):
            self.assertLessEqual(length, 106)
            return [dict(start=5, end=7, text="今日はここで待ちます")]
        with patch.object(g, "create_verified", store), patch.object(
                g, "checked_bytes", lambda f: f["data"]):
            rows = g.recover_coverage(self.rows, 2600, {}, self.cache, infer)
            self.assertTrue(g.validate_cues(rows, 2600, []))
            self.assertEqual(rows, g.recover_coverage(
                self.rows, 2600, {}, self.cache, Mock(side_effect=AssertionError)))

    def test_retry_delay(self):
        self.assertEqual(g.retry_delay("830"), 830)
        for bad in (None, "bad date", "-1", "nan"):
            self.assertEqual(g.retry_delay(bad), 45)
        with patch.object(g.time, "time", return_value=10):
            self.assertEqual(g.retry_delay("Thu, 01 Jan 1970 00:01:00 GMT"), 50)
