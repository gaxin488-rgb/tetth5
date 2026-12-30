"""Offline checks: no real ASR, Drive or quota requests."""
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import groq_drive_transcribe as g


def segment(start, end, text, *words):
    return dict(start=start, end=end, text=text, words=list(words))


def word(text, start, end, speaker=None):
    return dict(word=text, start=start, end=end, speaker=speaker)


def cues(*segments, offset=0, **kwargs):
    return g.filter_chunk_segments(segments, offset, 600, 1200, {}, **kwargs)[0]


class Timing(unittest.TestCase):
    def test_separate_segments_and_dashed_dialogue(self):
        rows = cues(segment(0, 1, "今日は"), segment(1, 2, "晴れだね"),
                    segment(2, 5, "— 行く？ — はい", word("行く", 2.1, 2.9),
                            word("はい", 4.1, 4.8)))
        self.assertEqual(rows, [(0, 1, "今日は"), (1, 2, "晴れだね"),
                                (2.1, 2.9, "行く？"), (4.1, 5, "はい")])

    def test_unaligned_dashes_do_not_drop_text(self):
        rows = cues(segment(0, 4, "はい—いいえ\n- 待って", word("違う", 0, 1)))
        self.assertEqual([t for _, _, t in rows], ["はい", "いいえ", "待って"])
        self.assertEqual(rows[0][0], 0)
        self.assertEqual(rows[-1][1], 4)
        self.assertTrue(all(a < b <= c for (a, b, _), (c, _, _) in zip(rows, rows[1:])))

    def test_speakers_and_silence_split_before_trimming(self):
        rows = cues(segment(0, 1, "早く"), segment(1, 12, "行くよはい待って",
                    word("行くよ", 1, 2, "A"), word("はい", 2, 2.6, "B"),
                    word("待って", 11, 12, "B")))
        self.assertEqual(rows[1:], [(1, 2, "行くよ"), (2, 2.6, "はい"), (11, 12, "待って")])

    def test_sticky_short_line_before_duration_filter(self):
        rows = cues(segment(0, 2, "早く"), segment(2, 20, "待って"),
                    segment(20.04, 28, "明日の朝には駅前の喫茶店で一緒に朝ご飯を食べよう"))
        self.assertEqual(rows[1], (17.5, 20, "待って"))
        self.assertEqual(rows[2][:2], (22.5, 28))

    def test_exact_six_seconds_gap_first_and_long_text_unchanged(self):
        rows = cues(segment(0, 7, "行くよ"), segment(7, 13, "待って"),
                    segment(14, 22, "本当に"), segment(22, 31, "今日はとても天気がいいから駅前の公園まで一緒に歩いて行こうよ"))
        self.assertEqual([(a, b) for a, b, _ in rows], [(0, 7), (7, 13), (14, 22), (22, 31)])

    def test_chunk_boundary_and_relaxed_path(self):
        for relaxed in (False, True):
            self.assertEqual(cues(segment(0, 9, "待って"), offset=600, previous_end=599.98,
                                  relaxed=relaxed), [(606.5, 609, "待って")])

    def test_word_sticking_to_previous_end_and_short_cue_end(self):
        rows = cues(segment(0, 1, "早く"), segment(1, 12, "待って", word("待って", 1, 12)),
                    segment(12, 12.08, "はい"))
        self.assertEqual(rows[1:], [(9.5, 12, "待って"), (12, 12.08, "はい")])

    def test_simultaneous_subtokens_keep_text(self):
        rows = cues(segment(1, 5, "行く？はい", word("行", 2, 2), word("く", 2, 3),
                            word("はい", 3.1, 5)))
        self.assertEqual(rows, [(2, 3, "行く？"), (3.1, 5, "はい")])

    def test_groq_multipart_and_flat_words(self):
        payload = {"segments": [segment(0, 1, "早く"), segment(1, 10, "もう行くよ")],
                   "words": [word("早く", 0, 1), word("もう", 8.9, 9.2), word("行くよ", 9.2, 10)]}
        with patch.object(g.requests, "post") as post:
            post.return_value.status_code = 200
            post.return_value.json.return_value = payload
            raw = g.GroqPool(["test"]).transcribe_chunk(Path(__file__))
            args = post.call_args.kwargs
            body = g.requests.Request("POST", g.GROQ_URL, data=args["data"],
                                      files={"file": ("test.mp3", b"test")}).prepare().body
            self.assertEqual(body.count(b'name="timestamp_granularities[]"'), 2)
            self.assertEqual(args["data"]["timestamp_granularities[]"], ["word", "segment"])
        self.assertEqual(cues(*raw), [(0, 1, "早く"), (8.9, 10, "もう行くよ")])

    def test_local_primary_and_rescue_pass_word_timing(self):
        model = Mock()
        sample = SimpleNamespace(start=1, end=18, text="待って",
                                 words=[SimpleNamespace(word="待って", start=17.1, end=18)])
        model.transcribe.side_effect = [([], None), ([sample], None)]
        pool = g.GroqPool([], "tiny")
        pool._local_model = model
        with patch.object(g, "get_duration", return_value=240):
            raw = pool.transcribe_chunk(Path("stub.mp3"))
        self.assertEqual(cues(*raw), [(17.1, 18, "待って")])
        self.assertEqual(model.transcribe.call_count, 2)
        for call in model.transcribe.call_args_list:
            self.assertTrue(call.kwargs["word_timestamps"])
            self.assertTrue(call.kwargs["vad_filter"])
            self.assertIn(call.kwargs["vad_parameters"]["min_silence_duration_ms"], range(300, 501))
        self.assertTrue(all(p["min_silence_ms"] == 400 for p in g.PROFILES.values()))
