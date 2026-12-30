"""Turn boundaries shared by the Drive ASR pipeline and standalone notebooks."""
import math
import re


def local_segment(segment):
    return {
        "start": float(segment.start), "end": float(segment.end), "text": segment.text,
        "words": [
            {"word": w.word, "start": float(w.start), "end": float(w.end),
             "speaker": getattr(w, "speaker", None)}
            for w in getattr(segment, "words", None) or ()
        ],
    }


def attach_words(payload):
    """Groq returns a flat word track. Assign each word to at most one segment."""
    segments = payload["segments"]
    words = payload.get("words") or []
    i = 0
    for seg in segments:
        track = []
        while i < len(words):
            word = words[i]
            a, b = word.get("start"), word.get("end")
            if not all(isinstance(t, (float, int)) and math.isfinite(t) for t in (a, b)):
                i += 1
                continue
            mid = (a + b) / 2
            if mid >= seg["end"]:
                break
            if mid >= seg["start"]:
                track.append(word)
            i += 1
        if track and not seg.get("words"):
            seg["words"] = track
    return segments


def _anchors(text, words, start, end):
    # Match lexical characters, not whitespace or punctuation: JA often has
    # neither spaces nor identical punctuation on the word and segment tracks.
    positions = [i for i, c in enumerate(text) if c.isalnum()]
    letters = "".join(text[i] for i in positions)
    anchors = {}
    cursor = 0
    last = -1
    for word in words:
        token = "".join(c for c in (word.get("word") or "") if c.isalnum())
        if not token:
            continue
        a, b = word.get("start"), word.get("end")
        if (not letters.startswith(token, cursor)
                or not all(isinstance(t, (float, int)) and math.isfinite(t) for t in (a, b))
                or not (start <= a <= b <= end and a >= last)):
            return {}
        # Japanese sub-tokens can share an instant. Keep their text, but
        # never start another cue at the very same time.
        if a == last and a < end:
            key = next(reversed(anchors))
            anchors[key] = (a, max(b, anchors[key][1]), anchors[key][2])
        elif a < end:
            anchors[positions[cursor]] = (a, b, word.get("speaker"))
        cursor += len(token)
        last = a
    return anchors if cursor == len(letters) else {}


def _turns(seg, start, end, previous_end):
    text = str(seg.get("text") or "").strip()
    if not text:
        return
    anchors = _anchors(text, seg.get("words") or (), start, end)
    # Never concatenate segments. Explicit dialogue markers also work without
    # alignment; use proportional timing only for otherwise untimed turns.
    cuts = {0, len(text)}
    for marker in re.finditer(r"[—―]+|(?:^|\n)\s*[-–]\s+|\s+[-–]\s+", text):
        cuts.add(marker.end())
    last_end = speaker = None
    last_pos = 0
    for pos, (a, b, who) in anchors.items():
        if last_end is not None and (
            (speaker and who and who != speaker) or a - last_end >= 0.5
            or re.search(r"[。？！!?]", text[last_pos:pos])
        ):
            cuts.add(pos)
        last_end, speaker, last_pos = b, who or speaker, pos

    edges = sorted(cuts)
    parts = []
    for left, right in zip(edges, edges[1:]):
        line = text[left:right].strip(" \t\r\n—―–-")
        if not line:
            continue
        times = [v for i, v in anchors.items() if left <= i < right]
        parts.append((line, times))
    if not parts:
        return
    size = sum(len(line) for line, _ in parts)
    aligned = all(times for _, times in parts)
    used = 0
    for index, (line, times) in enumerate(parts):
        if aligned:
            a, b = times[0][0], end
            if index + 1 < len(parts):
                next_start = parts[index + 1][1][0][0]
                b = min(times[-1][1], next_start) if times[-1][1] > a else next_start
        else:
            a = start + (end - start) * used / size
            used += len(line)
            b = end if used == size else start + (end - start) * used / size
        # A measured first syllable wins unless it too sticks to the last cue.
        if (previous_end is not None and abs(round((a - previous_end) * 1000)) <= 150
                and round((b - a) * 1000) > 6000 and len(line) <= 24):
            a = b - min(5.5, max(2.5, 0.25 * len(line)))
        yield a, b, line
        previous_end = b


def timed_segments(segments, previous_end=None):
    for seg in segments:
        start = max(0.0, float(seg.get("start") or 0.0))
        end = float(seg.get("end") or start + 1.0)
        if end <= start:
            end = start + 0.1
        for a, b, line in _turns(seg, start, end, previous_end):
            yield seg, a, b, line
        previous_end = end
