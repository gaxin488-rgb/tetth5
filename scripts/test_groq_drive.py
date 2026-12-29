"""Offline regressions for both Drive stores. Never contacts Drive or Groq."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import Mock, patch

import groq_drive_transcribe as g


def file(fid, parent, name, data):
    return dict(id=fid, parents=[parent], name=name, size=str(len(data)),
                sha256Checksum=g.sha(data), trashed=False)


def mp3(parent, data=b"audio"):
    return file("m" + parent, parent, "EX-123.mp3", data)


def segs(n=6):
    return [{"start": i, "end": i + 0.7, "text": f"いいですね{i}"} for i in range(n)]


def response(data, code=200):
    r = Mock(status_code=code)
    r.json.return_value = data
    return r


class Safety(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name)
        self.env = patch.dict(os.environ, {"NEW_SRTS_DIR": str(self.base / "artifacts")})
        self.env.start()
        for name in ("RERUN_ONLY", "SKIP_RERUN_QUEUE", "GITHUB_OUTPUT", "MAX_SHARDS"):
            os.environ.pop(name, None)
        self.addCleanup(self.env.stop)
        self.setup_mock = patch.multiple(g, DRIVE_ROOT_ID=g.HLS_ROOT, OUT_DIR=self.base / "mirror")
        self.setup_mock.start()
        self.addCleanup(self.setup_mock.stop)

    def test_disabled_legacy_even_when_forced(self):
        for root in ("main", g.HLS_ROOT):
            with patch.object(g, "DRIVE_ROOT_ID", root), patch.dict(os.environ, {"RERUN_ONLY": "true"}), \
                    patch.object(g, "get_drive_token", side_effect=AssertionError):
                g.run_discover(force=True, dry_run=True)
        with patch.dict(os.environ, {"RERUN_ONLY": "true", "SKIP_RERUN_QUEUE": "true"}), \
                patch.object(g, "legacy_plan", side_effect=AssertionError):
            g.run_discover(force=True, dry_run=True, only_codes_raw="EX-123")

    def test_drive2_discovery_isolated(self):
        folders = [{"id": "actor", "name": "A", "parents": [g.HLS_ROOT]},
                   {"id": "movie", "name": "EX-123", "parents": ["actor"]},
                   {"id": "elsewhere", "name": "EX-124", "parents": ["other"]}]
        out = self.base / "targets.json"
        g.OUT_DIR.mkdir()
        (g.OUT_DIR / "EX-123.ja.srt").write_bytes(b"other store" * 100)
        with patch.object(g, "get_drive_token", return_value="mock"), \
                patch.object(g, "legacy_plan", side_effect=AssertionError), \
                patch.object(g, "drive_list_all", side_effect=[folders, [mp3("movie"), mp3("elsewhere")]]), \
                patch.object(g, "upload_srt_to_drive", side_effect=AssertionError):
            g.run_discover(force=True, dry_run=True, out_targets_file=out)
        rows = json.loads(out.read_bytes())
        self.assertEqual(len(rows), 1)
        self.assertEqual(list(rows[0]["sources"]), ["movie"])
        self.assertFalse(rows[0]["overwrite"])

    def test_old_library_excluded_even_if_missing_srt(self):
        root = "main"
        folders = [{"id": "actor", "name": "Actor", "parents": [root]},
                   {"id": "movie", "name": "EX-123", "parents": ["actor"]}]
        out = self.base / "targets.json"
        with patch.object(g, "DRIVE_ROOT_ID", root), patch.object(g, "get_drive_token", return_value="mock"), \
                patch.object(g, "legacy_plan", return_value=({"actor/ex-123": "EX-123"}, g.datetime(2026, 1, 1, tzinfo=g.timezone.utc))), \
                patch.object(g, "drive_list_all", side_effect=[folders, folders, [mp3("movie")]]):
            g.run_discover(force=True, dry_run=True, out_targets_file=out)
            self.assertFalse(out.exists())
            with patch.dict(os.environ, {"RERUN_ONLY": "true"}):
                g.run_discover(force=True, dry_run=True, out_targets_file=out, only_codes_raw="EX-123")
            self.assertTrue(json.loads(out.read_bytes())[0]["overwrite"])

    def test_manual_legacy_skips_colab_updates(self):
        folders = [{"id": "actor", "name": "Actor", "parents": ["main"]},
                   {"id": "movie", "name": "EX-123", "parents": ["actor"]}]
        out = self.base / "targets.json"
        ja = dict(file("s", "movie", "EX-123.ja.srt", b"colab"), modifiedTime="2026-03-01T00:00:00Z")
        queue = self.base / "legacy.json"
        queue.write_bytes(g.encode({"created_utc": "2026-01-01T00:00:00Z",
                                    "items": [{"code": "EX-123", "folder": "Actor/EX-123"}]}))
        with patch.multiple(g, DRIVE_ROOT_ID="main", RERUN_QUEUE_FILE=queue), \
                patch.dict(os.environ, {"RERUN_ONLY":"true"}), patch.object(g, "get_drive_token", return_value="mock"), \
                patch.object(g, "drive_list_all", side_effect=[folders, [mp3("movie"), ja]]):
            g.run_discover(force=True, dry_run=True, out_targets_file=out, only_codes_raw="EX-123")
            self.assertFalse(out.exists())

    def test_skip_old_srt_and_missing_manifest(self):
        for name in ("EX-123.srt", "EX-123.JA.SRT", "EX-123.ja.clean.srt"):
            self.assertFalse(g.discover_targets({"a": {"name": "EX-123"}}, [mp3("a")],
                                               [file("j", "a", name, b"old")], set(), False))
        with patch.object(g.sys, "argv", ["asr", "--targets-file", str(self.base / "absent")]), \
                patch.object(g.sys, "stderr"), patch.object(g, "load_groq_keys", side_effect=AssertionError):
            with self.assertRaises(SystemExit):
                g.main()

    def test_checkpoint_bound_to_audio_and_settings(self):
        files = []
        part = g.Parts("a", files, g.sha(b"audio"), {}, "")
        data = g.encode({"key": part.key, "tag": "0001", "segments": segs()})
        meta = file("c", "a", f"groq-{part.key}-0001-{g.sha(data)}.json", data)
        files.append(meta)
        with patch.object(g, "checked_bytes", return_value=data) as read:
            self.assertIsNone(g.Parts("a", files, g.sha(b"other"), {}, "").load("0001"))
            self.assertIsNone(g.Parts("a", files, g.sha(b"audio"), {"af": "x"}, "").load("0001"))
            self.assertIsNone(part.load("0002"))
            read.assert_not_called()
            self.assertEqual(part.load("0001"), segs())
            meta["sha256Checksum"] = g.sha(b"broken")
            self.assertIsNone(part.load("0001"))

    def test_manifest_shards_and_duplicates(self):
        folders = {k: {"name": "EX-123"} for k in "abc"}
        rows = g.discover_targets(folders, [mp3("a"), mp3("b"), mp3("c", b"other")], [], set(), False)
        self.assertEqual(len(rows), 2)
        self.assertEqual(sorted(len(r["sources"]) for r in rows), [1, 2])
        self.assertEqual(g.shard_targets(rows, 0, 2) + g.shard_targets(rows, 1, 2), rows)
        for invalid in [rows * 2, [dict(rows[0], root="other")], [dict(rows[0], overwrite=True)]]:
            with self.assertRaises(ValueError):
                g.shard_targets(invalid, 0, 2)
        self.assertEqual(g.extract_movie_code("1PON-021019-809 Example"), "1PON-021019-809")

    def test_never_patch_other_subtitles_or_changed_audio(self):
        audio = mp3("a")
        other = file("v", "a", "EX-123.vi.srt", b"old")
        ja = file("j", "a", "another.ja.srt", b"japanese")
        with patch.object(g, "folder_files", side_effect=[[audio, other], [audio, ja], [mp3("a", b"diff")]]), \
                patch.object(g, "create_verified") as create, patch.object(g.requests, "patch", side_effect=AssertionError):
            g.upload_srt_to_drive("a", audio, "EX-123.ja.srt", b"new", False)
            for _ in range(2):
                with self.assertRaises(RuntimeError):
                    g.upload_srt_to_drive("a", audio, "EX-123.ja.srt", b"new", False)
            create.assert_called_once()

    def test_retry_same_id_and_readback(self):
        meta = file("id", "a", "test", b"good")
        with patch.object(g, "auth", return_value={}), patch.object(g.time, "sleep"), \
                patch.object(g.requests, "get", side_effect=[response({"ids":["id"]}), response(meta), response(meta)]), \
                patch.object(g.requests, "post", side_effect=[g.requests.Timeout(), response({}, 409)]) as post:
            self.assertEqual(g.create_verified("a", "test", b"good", "text/plain"), meta)
            self.assertEqual(post.call_args_list[0].kwargs["data"], post.call_args_list[1].kwargs["data"])
            with self.assertRaises(ValueError):
                g.verify_file("id", "a", "test", b"oops")

    def test_quality_not_capped_at_forty(self):
        rows = [(i, i + .8, "test") for i in range(1000)]
        with self.assertRaises(ValueError):
            g.validate_cues(rows[:40], 1000, [list(range(1000))])
        with self.assertRaises(ValueError):
            g.validate_cues(rows[:120] + rows[180:], 1000, [list(range(1000))])
        with self.assertRaises(ValueError):
            g.validate_cues(rows[:-40], 1000, [list(range(1000))])
        self.assertEqual(g.validate_cues(rows, 1000, [list(range(1000))]).count(b"-->"), 1000)
        kept, *_ = g.filter_chunk_segments(segs(), 600, 600, 1200, {})
        self.assertEqual(kept[0][0], 600)

    def test_rejected_or_failed_upload_has_no_marker(self):
        g.DRIVE_ROOT_ID = "main"
        audio = mp3("a")
        target = g.discover_targets({"a":{"name":"EX-123"}}, [audio], [], set(), True)[0]
        pool = Mock(fallback_model="")
        pool.transcribe_chunk.side_effect = [segs(2), segs(), segs()]
        with patch.object(g, "folder_files", side_effect=lambda fid: [audio]), \
                patch.object(g, "get_drive_token", return_value="mock"), \
                patch.object(g, "download_drive_file", side_effect=lambda t, f, p: p.write_bytes(b"audio")), \
                patch.object(g, "get_duration", return_value=15), patch.object(g.subprocess, "run"), \
                patch.object(g, "create_verified", return_value={}), \
                patch.object(g, "upload_srt_to_drive", side_effect=RuntimeError("upload failed")) as up:
            with self.assertRaises(ValueError):
                g.transcribe_movie(pool, target)
            up.assert_not_called()
            with self.assertRaises(RuntimeError):
                g.transcribe_movie(pool, target)
            self.assertFalse(list(self.base.rglob("*.ok")))
            self.assertFalse(list(self.base.rglob("*.srt")))
            up.side_effect = lambda fid, audio, name, data, rerun: file("verified", fid, name, data)
            self.assertTrue(g.transcribe_movie(pool, target))
            self.assertEqual(len(list(self.base.rglob("*.ok"))), 2)

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "requires ffmpeg")
    def test_real_mp3_resume_after_rate_limit(self):
        path = self.base / "test.mp3"
        # 19s sits exactly on 2 * 8s + 3s overlap; encoder padding varies by FFmpeg.
        # Use three unambiguous chunks (8 + 8 + 6) on both Linux and Windows.
        subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i","sine=frequency=440:duration=22",str(path)],check=True)
        data = path.read_bytes()
        files = [mp3("a",data)]
        store = {}
        target = g.discover_targets({"a":{"name":"EX-123"}}, files, [], set(), False)[0]
        def save(parent, name, payload, mime):
            store[name] = payload
            meta = file(str(len(files)),parent,name,payload)
            files.append(meta)
            return meta
        pool = Mock(fallback_model="")
        pool.transcribe_chunk.side_effect = [segs(), g.RateLimitRestError("429"), segs(), segs()]
        with patch.object(g, "folder_files", side_effect=lambda fid:list(files)), \
                patch.object(g, "get_drive_token", return_value="mock"), \
                patch.object(g, "download_drive_file", side_effect=lambda t, f, p: p.write_bytes(data)), \
                patch.object(g, "CHUNK_SEC", 8), patch.object(g, "create_verified", side_effect=save), \
                patch.object(g, "checked_bytes", side_effect=lambda meta:store[meta["name"]]):
            with self.assertRaises(g.RateLimitRestError):
                g.transcribe_movie(pool, target)
            self.assertEqual(len(store), 1)
            self.assertTrue(g.transcribe_movie(pool, target))
            self.assertEqual(pool.transcribe_chunk.call_count, 4)
            self.assertFalse(g.transcribe_movie(pool, target))
            self.assertEqual(pool.transcribe_chunk.call_count, 4)
            self.assertIn("EX-123.ja.srt", store)
            # A later duplicate uses the completed copy's checkpoints, not Groq.
            new_folder = [mp3("b", data)]
            rows = g.discover_targets({"a": {"name": "EX-123"}, "b": {"name": "EX-123"}},
                                      [files[0], *new_folder], g.japanese(files), set(), False)
            self.assertEqual(rows[0]["previous_copies"], ["a"])
            self.assertEqual(list(rows[0]["sources"]), ["b"])
            with patch.object(g, "folder_files", side_effect=lambda fid: list(files if fid == "a" else new_folder)):
                self.assertTrue(g.transcribe_movie(pool, rows[0]))
            self.assertEqual(pool.transcribe_chunk.call_count, 4)


if __name__ == "__main__":
    unittest.main()
