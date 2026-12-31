import argparse
import hashlib
import math
import uuid
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request as GoogleAuthRequest

if __package__:
    from .groq_cue_timing import attach_words, local_segment, timed_segments
else:
    from groq_cue_timing import attach_words, local_segment, timed_segments

GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
MODELS = ["whisper-large-v3", "whisper-large-v3-turbo"]
CHUNK_SEC = 600
OVERLAP_SEC = 3
OUT_DIR = Path("subtitles/ja-groq")
COOLDOWN_FALLBACK_SEC = float(os.environ.get("COOLDOWN_FALLBACK_SEC", "8"))
MAX_GROQ_WAIT_SEC = float(os.environ.get("MAX_GROQ_WAIT_SEC", "180"))

# Per-series audio normalization, confidence filtering, and local VAD profiles
DRAMA_SOFT_PREFIXES = {
    "JUQ", "JUY", "JUL", "JUR", "JUX", "JUFD", "JUFE", "ADN", "SHKD", "RBD", "ATID",
    "NSPS", "MDON", "ROE", "ACHJ", "VENU", "URE", "PRED", "IPX", "IPZ", "IPZZ",
    "MEYD", "MDYD", "MIAA", "MIAB", "MIAD", "MIDD", "MIDE", "MIDV", "MIDA", "MIMK", "MIRD",
    "SONE", "SSIS", "SSNI", "SNIS", "SNOS", "STARS", "START", "STAR", "DLDSS", "FSDSS",
    "ABW", "ABP", "ABF", "ABS", "CAWD", "CAWB", "EBOD", "EBWH", "DASD", "DASS",
    "PPPD", "PPPE", "WAAA", "DPMI", "SOE", "ONED", "MNGS", "DSOD", "CJOD", "VAGU",
    "KAWD", "PGD", "RKI", "WANZ", "BBI", "HND", "MIKR", "XVSR", "LULU", "NGOD",
    "FNS", "PFES", "MVSD",
}
TALK_AMATEUR_PREFIXES = {
    "390JAC", "200GANA", "GANA", "259LUXU", "SIRO", "MIUM", "FC2", "GVG", "GVH", "DANDY",
    "NHDTC", "SVFLA", "CLUB", "HMN", "DVMM", "PRWF", "AARM", "AVSA", "HAWA",
    "1PON", "CARIB", "CARIBPR", "PACO", "10MU", "HEYZO", "SDDE", "MRSS", "JYMA",
}
LOW_DIALOGUE_PREFIXES = {
    "ANKK", "MISM", "DNJR", "DDFF", "TYSF", "HUBLK", "MDHR", "DMDG", "HMGL",
    "BONU", "BRK", "FP", "KV", "INU", "VDD", "REAL", "DDT", "SORA", "PKPR",
    "CND", "DCOL", "DGL", "GNI", "BDD", "BF", "FCT", "MNSE", "MVG", "VICD",
}

AUDIO_AF_STANDARD = "highpass=f=80,dynaudnorm=f=150:g=15:p=0.9:m=12:s=8"

PROFILES = {
    "drama_soft": {
        "af": AUDIO_AF_STANDARD,
        "vad_threshold": 0.25,
        "rescue_vad_threshold": 0.12,
        "min_silence_ms": 400,
        "speech_pad_ms": 250,
        "no_speech_max": 0.65,
        "log_prob_min": -1.00,
        "compression_max": 2.4,
        "min_cues_per_min": 1.1,
        "min_cues_floor": 40,
    },
    "talk_amateur": {
        "af": AUDIO_AF_STANDARD,
        "vad_threshold": 0.25,
        "rescue_vad_threshold": 0.12,
        "min_silence_ms": 400,
        "speech_pad_ms": 250,
        "no_speech_max": 0.65,
        "log_prob_min": -1.00,
        "compression_max": 2.4,
        "min_cues_per_min": 1.0,
        "min_cues_floor": 40,
    },
    "low_dialogue": {
        "af": AUDIO_AF_STANDARD,
        "vad_threshold": 0.25,
        "rescue_vad_threshold": 0.12,
        "min_silence_ms": 400,
        "speech_pad_ms": 250,
        "no_speech_max": 0.65,
        "log_prob_min": -1.00,
        "compression_max": 2.4,
        "min_cues_per_min": 0.7,
        "min_cues_floor": 30,
    },
    "default": {
        "af": AUDIO_AF_STANDARD,
        "vad_threshold": 0.25,
        "rescue_vad_threshold": 0.12,
        "min_silence_ms": 400,
        "speech_pad_ms": 250,
        "no_speech_max": 0.65,
        "log_prob_min": -1.00,
        "compression_max": 2.4,
        "min_cues_per_min": 1.0,
        "min_cues_floor": 40,
    },
}
BOOST_FALLBACK_AF = "highpass=f=100,lowpass=f=7500,afftdn,dynaudnorm=f=150:g=15:p=0.90:m=10:s=8"

HARD_HALLUCINATION_SUBS = [
    r"ご視聴ありがとうございました[。!！?？]*",
    r"ご視聴ありがとうございます[。!！?？]*",
    r"ご視聴いただきありがとうございました[。!！?？]*",
    r"最後までご覧いただきありがとうございました[。!！?？]*",
    r"ご覧いただきありがとうございました[。!！?？]*",
    r"チャンネル登録(?:を)?よろしくお願(?:い)?します[。!！?？]*",
    r"高評価(?:を)?よろしくお願(?:い)?します[。!！?？]*",
    r"次の動画でお会いしましょう[。!！?？]*",
    r"また見てね[~〜!！。]*",
    r"作詞・作曲(?:・編曲)?[^\n]{0,25}",
    r"JR東日本[^\n]{0,25}",
    r"東京都交通局[^\n]{0,25}",
    r"地震発生時[^\n]{0,30}",
    r"あなたはあなた(?:を愛しています|のために)[。!！?？]*",
    r"あなたのおめでとうございます[。!！?？]*",
    r"字幕(?:作成|制作)[^\n]{0,20}",
    r"MBC 뉴스[^\n]{0,20}",
    r"시청해 주셔서 감사합니다[。!！?？]*",
]
HARD_SUB_RE = re.compile("|".join(HARD_HALLUCINATION_SUBS))
SOFT_HALLUCINATION_EXACT_RE = re.compile(
    r"^(?:おやすみなさい|おやすみ|音楽|BGM|早送り|おわり|エンディング|母親の声|"
    r"私はあなたを愛しています|"
    r"お腹がいっぱいになったので|お腹が空いたら|字幕)[。!！?？\s]*$"
)
JA_CHAR_RE = re.compile(r"[\u3040-\u30ff\u4e00-\u9fff]")
LATIN_ONLY_RE = re.compile(r"^[A-Za-z0-9\s.,!?'\"’\-_:;()♪~]+$")
PURE_MOAN_RE = re.compile(r"^[\sあぁうぅえぇおぉんっー〜…・、。,.!?！？♥♡♪♫]+$")
BREATH_RE = re.compile(
    r"^(?:はぁ+っ?|はっ|ふぅ+|あぁ+|んっ?|うっ|あっ|おっ|いっ|ふっ|はー+)"
    r"(?:[\s、。…・,!?！？]*(?:はぁ+っ?|はっ|ふぅ+|あぁ+|んっ?|うっ|あっ|おっ|いっ|ふっ|はー+))*$"
)
INTERNAL_LOOP_RE = re.compile(r"(.{3,15}?)\1{3,}")
SHORT_CHAR_LOOP_RE = re.compile(r"(.{1,2})\1{5,}")


def detect_profile(code: str) -> tuple[str, dict]:
    m = re.match(r"^([A-Z0-9]+?)-", (code or "").strip().upper())
    pref = m.group(1) if m else ""
    if pref in DRAMA_SOFT_PREFIXES:
        return "drama_soft", PROFILES["drama_soft"]
    if pref in TALK_AMATEUR_PREFIXES:
        return "talk_amateur", PROFILES["talk_amateur"]
    if pref in LOW_DIALOGUE_PREFIXES:
        return "low_dialogue", PROFILES["low_dialogue"]
    return "default", PROFILES["default"]


def clean_text(raw: str, dur: float = 0.0) -> str:
    text = re.sub(r"\s+", " ", str(raw or "")).strip()
    if not text:
        return ""
    text = HARD_SUB_RE.sub("", text).strip(" 、。…・")
    text = re.sub(r"^(?:[あうえんっー〜]{4,}|(?:はぁ|はっ){3,})\s*", "", text).strip()
    if not text:
        return ""
    if SOFT_HALLUCINATION_EXACT_RE.match(text):
        return ""
    if (dur >= 28.0 and len(text) < 25) or (dur >= 15.0 and len(text) < 12):
        return ""
    if not JA_CHAR_RE.search(text) and LATIN_ONLY_RE.match(text):
        return ""
    if PURE_MOAN_RE.match(text) or BREATH_RE.match(text):
        return ""
    if INTERNAL_LOOP_RE.search(text):
        return ""
    if SHORT_CHAR_LOOP_RE.search(text):
        cleaned = SHORT_CHAR_LOOP_RE.sub("", text).strip(" 、。…・")
        if len(cleaned) < 2:
            return ""
        text = cleaned
    return text


def filter_chunk_segments(
    raw_segs: list[dict],
    offset: float,
    chunk_sec: float,
    duration: float,
    prof: dict,
    *,
    relaxed: bool = False,
    prev_text: str = "",
    repeat_cnt: int = 0,
    last_st: float = -999.0,
    previous_end: float | None = None,
) -> tuple[list[tuple[float, float, str]], str, int, float]:
    no_speech_max = 0.80 if relaxed else float(prof.get("no_speech_max", 0.65))
    log_prob_min = None if relaxed else float(prof.get("log_prob_min", -1.00))
    compression_max = float(prof.get("compression_max", 2.4))
    cutoff = offset + chunk_sec

    kept: list[tuple[float, float, str]] = []
    cur_prev = prev_text
    cur_rep = repeat_cnt
    cur_last_st = last_st

    prior = None if previous_end is None else previous_end - offset
    for seg, seg_start, seg_end, line in timed_segments(raw_segs, prior):
        text = clean_text(line, dur=seg_end - seg_start)
        if not text:
            continue
        no_speech = seg.get("no_speech_prob")
        if no_speech is not None and float(no_speech) > no_speech_max:
            continue
        avg_lp = seg.get("avg_logprob")
        if log_prob_min is not None and avg_lp is not None and float(avg_lp) < log_prob_min:
            continue
        comp = seg.get("compression_ratio")
        if comp is not None and float(comp) > compression_max:
            continue

        st = offset + seg_start
        en = offset + seg_end
        if st >= duration:
            continue
        if cutoff < duration - 1e-6 and st >= cutoff:
            continue

        if text == cur_prev:
            if abs(st - cur_last_st) < 0.3:
                continue
            cur_rep += 1
            if cur_rep >= 2 and st - cur_last_st < 2.0:
                continue
        else:
            cur_rep = 0
            cur_prev = text

        cur_last_st = st
        kept.append((st, en, text))

    return kept, cur_prev, cur_rep, cur_last_st


def retry_delay(header, default=45.0):
    from email.utils import parsedate_to_datetime
    try:
        value = float(header)
        if math.isfinite(value) and value >= 0:
            return value
    except (TypeError, ValueError):
        if header:
            try:
                return max(0, parsedate_to_datetime(header).timestamp() - time.time())
            except (TypeError, ValueError, OverflowError):
                pass
    return default


class RateLimitRestError(RuntimeError):
    """Stop before a partial result can be treated as a finished subtitle."""


class BackendRejected(RuntimeError):
    """Permanent credentials/configuration errors must not trigger more requests."""


class CoverageReview(ValueError):
    """Retain verified checkpoints, but never deliver a failed subtitle."""


def drive_scope():
    return "drive2" if DRIVE_ROOT_ID == HLS_ROOT else "drive1"


def quota_path():
    # The three serialized workflows restore the same small timestamp-only cache.
    raw = os.getenv("ASR_QUOTA_FILE")
    return Path(raw) if raw else None


def quota_state():
    path = quota_path()
    if not path or not path.is_file():
        return {}
    state = json.loads(path.read_bytes())
    if not isinstance(state, dict) or any(
        k not in ("groq", "drive1", "drive2") or type(v) is not int or v < 0
        for k, v in state.items()
    ):
        raise ValueError("Invalid quota checkpoint; refusing automatic retry")
    return state


def save_limit(scope, until):
    path = quota_path()
    if not path:
        return
    state = quota_state()
    if state.get(scope, 0) >= until:
        return
    state[scope] = until
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(encode(state))
    tmp.replace(path)
    write_gh_outputs({"quota_changed": "true"})


def limit_message(scope, until):
    stamp = datetime.fromtimestamp(until, timezone.utc).isoformat()
    return f"{scope}: retry no earlier than {stamp}"


def check_quota():
    state = quota_state()
    scope = max(("groq", drive_scope()), key=lambda k: state.get(k, 0))
    if state.get(scope, 0) > time.time():
        raise RateLimitRestError(limit_message(scope, state[scope]))


def report_pause(reason):
    print(f"[RATE_LIMIT_REST] {reason}", flush=True)
    summary = os.getenv("GITHUB_STEP_SUMMARY")
    if summary:
        print(f"::warning::ASR deferred: {reason}", flush=True)
        with open(summary, "a", encoding="utf-8") as f:
            f.write(f"\n**ASR deferred** — {reason}. Verified chunks retained; "
                    "unfinished movies remain pending.\n")


class WaitBudget:
    def __init__(self, scope):
        self.scope = scope
        self.spent = self.attempts = 0

    def pause(self, response, deadline=math.inf, local=None):
        # Never shorten Retry-After or keep trying other keys on the same quota.
        raw = response.headers.get("Retry-After") or response.headers.get("retry-after")
        delay = retry_delay(raw, default=45 * 2 ** self.attempts)
        delay = max(30 if self.scope == "groq" else 1, math.ceil(delay)) + 1
        now = time.time()
        until = math.ceil(now + delay)
        if local is not None and delay > COOLDOWN_FALLBACK_SEC:
            local(until)
            return
        if self.attempts >= 3 or self.spent + delay > MAX_GROQ_WAIT_SEC or until >= deadline:
            save_limit(self.scope, until)
            raise RateLimitRestError(limit_message(self.scope, until))
        self.spent += delay
        self.attempts += 1
        print(f"[WAIT] {self.scope} quota: {delay}s (total {self.spent}s)", flush=True)
        time.sleep(delay)


def drive_request(send, url, **kwargs):
    # Retry the same request, including the pre-generated upload ID and body.
    budget = WaitBudget(drive_scope())
    while True:
        response = send(url, **kwargs)
        if response.status_code == 403:
            try:
                errors = response.json()["error"]["errors"]
                reasons = {e["reason"] for e in errors}
            except (KeyError, TypeError, ValueError):
                reasons = set()
            if not reasons.intersection({"userRateLimitExceeded", "rateLimitExceeded"}):
                return response
        elif response.status_code != 429:
            return response
        response.close()
        budget.pause(response)


def fmt_ts(sec: float) -> str:
    ms = int(round(max(0.0, sec) * 1000))
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


_OAUTH_CACHE = {"token": "", "expires_at": 0.0}
DRIVE1_ROOT = "1BM7KFeV_FiPlGG8KyYK9fOPmYGXroFxi"
DRIVE_ROOT_ID = os.environ.get("DRIVE_ROOT_ID", "").strip() or DRIVE1_ROOT
REPLAY_BUCKET = "drive1-v3"
DEFAULT_MIN_BATCH = 10
DEFAULT_MAX_WAIT_HOURS = 12.0
RERUN_QUEUE_FILE = Path(__file__).with_name("rerun_clean_queue.json")
MAX_RERUN_PER_RUN = int(os.environ.get("MAX_RERUN_PER_RUN", "120") or "120")


def get_drive_upload_token() -> str | None:
    raw = os.environ.get("GDRIVE_OAUTH_JSON", "").strip()
    if not raw:
        return None
    now = time.time()
    if _OAUTH_CACHE["token"] and now < _OAUTH_CACHE["expires_at"] - 60:
        return _OAUTH_CACHE["token"]
    info = json.loads(raw)
    r = drive_request(requests.post,
        info.get("token_uri") or "https://oauth2.googleapis.com/token",
        data={
            "client_id": info["client_id"],
            "client_secret": info["client_secret"],
            "refresh_token": info["refresh_token"],
            "grant_type": "refresh_token",
        },
        timeout=30,
    )
    r.raise_for_status()
    data = r.json()
    _OAUTH_CACHE["token"] = data["access_token"]
    _OAUTH_CACHE["expires_at"] = now + float(data.get("expires_in") or 3600)
    return _OAUTH_CACHE["token"]


def get_drive_token() -> str:
    oauth_tok = get_drive_upload_token()
    if oauth_tok:
        return oauth_tok
    raw = os.environ.get("DRIVE_SERVICE_JSON", "").strip()
    if raw:
        info = json.loads(raw)
        creds = service_account.Credentials.from_service_account_info(
            info, scopes=["https://www.googleapis.com/auth/drive.readonly"]
        )
        creds.refresh(GoogleAuthRequest())
        return creds.token
    sys.exit("Missing GDRIVE_OAUTH_JSON and DRIVE_SERVICE_JSON secrets")


API = "https://www.googleapis.com/drive/v3/files"
FILE_FIELDS = "id,name,parents,size,sha256Checksum,trashed"
HLS_ROOT = "1xNA_YTARNRGk8_DqzYFeibHcaQ1jQ0PG"


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def encode(data) -> bytes:
    return json.dumps(data, sort_keys=True, ensure_ascii=False, allow_nan=False).encode()


def auth():
    token = get_drive_upload_token()
    if not token:
        raise RuntimeError("Writable Drive OAuth required for verified checkpoints")
    return {"Authorization": f"Bearer {token}"}


def checked_bytes(meta: dict) -> bytes:
    r = drive_request(requests.get, f"{API}/{meta['id']}", headers=auth(),
                     params={"alt": "media", "supportsAllDrives": "true"}, timeout=90)
    r.raise_for_status()
    if len(r.content) != int(meta["size"]) or sha(r.content) != meta["sha256Checksum"]:
        raise ValueError("Drive content checksum mismatch")
    return r.content


def verify_file(fid: str, parent: str, name: str, data: bytes) -> dict:
    r = drive_request(requests.get, f"{API}/{fid}", headers=auth(),
                     params={"fields": FILE_FIELDS, "supportsAllDrives": "true"}, timeout=30)
    r.raise_for_status()
    meta = r.json()
    if (meta.get("id") != fid or meta.get("trashed") or meta.get("name") != name
            or parent not in meta.get("parents", []) or int(meta["size"]) != len(data)
            or meta.get("sha256Checksum") != sha(data)):
        raise ValueError("Drive readback mismatch: " + name)
    return meta


def create_verified(parent: str, name: str, data: bytes, mime: str) -> dict:
    # One pre-generated ID for all attempts: a lost response must not create a second copy.
    r = drive_request(requests.get, API + "/generateIds", headers=auth(), params={"count": 1}, timeout=30)
    r.raise_for_status()
    fid = r.json()["ids"][0]
    boundary = "groq-" + uuid.uuid4().hex
    meta = encode({"id": fid, "parents": [parent], "name": name})
    body = (f"--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n".encode()
            + meta + f"\r\n--{boundary}\r\nContent-Type: {mime}\r\n\r\n".encode()
            + data + f"\r\n--{boundary}--\r\n".encode())
    for attempt in range(5):
        try:
            r = drive_request(requests.post, "https://www.googleapis.com/upload/drive/v3/files",
                              headers={**auth(), "Content-Type": f"multipart/related; boundary={boundary}"},
                              params={"uploadType": "multipart", "supportsAllDrives": "true", "fields": "id"},
                              data=body, timeout=90)
            if r.status_code not in (200, 201, 409):
                r.raise_for_status()
                raise RuntimeError(f"Unexpected Drive status {r.status_code}")
            return verify_file(fid, parent, name, data)
        except requests.RequestException as exc:
            status = exc.response.status_code if exc.response is not None else 0
            if attempt == 4 or (status and status < 500 and status not in (404, 408)):
                raise
            time.sleep(2 ** attempt)
    raise RuntimeError("Unverified Drive upload")


def folder_files(fid: str) -> list[dict]:
    if not re.fullmatch(r"[\w-]+", fid):
        raise ValueError("Invalid Drive folder ID")
    return drive_list_all(get_drive_token(), f"'{fid}' in parents and trashed=false and mimeType != 'video/mp2t'", FILE_FIELDS)


def source(files: list[dict]) -> dict:
    tracks = [x for x in files if x["name"].lower().endswith(".mp3") and int(x.get("size", 0)) > 0]
    if not tracks:
        raise RuntimeError("No MP3 in target folder")
    return max(tracks, key=lambda x: (int(x["size"]), x["id"]))


def japanese(files: list[dict]) -> list[dict]:
    return [x for x in files if x["name"].lower().endswith((".ja.srt", ".ja.clean.srt"))]


def completed(files, audio, code):
    # Legacy outputs may be named after the track without a language suffix.
    plain = {Path(audio["name"]).stem.casefold() + ".srt", code.casefold() + ".srt"}
    return bool(japanese(files)) or any(x["name"].casefold() in plain for x in files)


def upload_srt_to_drive(fid: str, audio: dict, name: str, data: bytes, rerun: bool) -> dict:
    files = folder_files(fid)
    current = source(files)
    if (current["id"], current.get("sha256Checksum")) != (audio["id"], audio["sha256Checksum"]):
        raise RuntimeError("MP3 changed during transcription")
    exact = [f for f in files if f["name"].casefold() == name.casefold()]
    if len(exact) == 1:
        return verify_file(exact[0]["id"], fid, name, data)
    if exact or (not rerun and completed(files, audio, name[:-len(".ja.srt")])):
        raise RuntimeError("Conflicting SRT appeared; leaving all originals untouched")
    return create_verified(fid, name, data, "text/plain; charset=UTF-8")


class Parts:
    """Immutable, verified checkpoints on the same Drive as the MP3; not Git artifacts."""

    def __init__(self, folder, files, audio_sha, profile, fallback):
        self.folder = folder
        self.key = sha(encode(["asr-v3-words", DRIVE_ROOT_ID, audio_sha, profile, MODELS, fallback,
                               CHUNK_SEC, OVERLAP_SEC, BOOST_FALLBACK_AF]))
        self.files = files

    def load(self, tag):
        prefix = f"groq-{self.key}-{tag}-"
        for f in self.files:
            checksum = f.get("sha256Checksum")
            if not checksum or f["name"] != prefix + checksum + ".json":
                continue
            entry = json.loads(checked_bytes(f))
            if entry["key"] == self.key and entry["tag"] == tag and isinstance(entry["segments"], list):
                return entry["segments"]
        return None

    def transcribe(self, tag, infer):
        segments = self.load(tag)
        if segments is not None:
            print(f"  [RESUME] {tag}", flush=True)
            return segments
        segments = infer()
        if not isinstance(segments, list) or not all(
            isinstance(x, dict) and isinstance(x.get("text"), str)
            and all(isinstance(x.get(k), (int, float)) and math.isfinite(x[k]) for k in ("start", "end"))
            for x in segments
        ):
            raise ValueError("Malformed ASR response")
        data = encode({"key": self.key, "tag": tag, "segments": segments})
        name = f"groq-{self.key}-{tag}-{sha(data)}.json"
        self.files.append(create_verified(self.folder, name, data, "application/json"))
        return segments


def load_groq_keys() -> list[str]:
    raw = "\n".join(
        os.environ.get(name, "")
        for name in ("GROQ_API_KEYS", "GROQ_API_KEYS_EXTRA", "GROQ_API_KEYS_2", "GROQ_API_KEYS_3")
    )
    return list(dict.fromkeys(re.findall(r"gsk_[A-Za-z0-9]+", raw)))


class GroqPool:
    def __init__(self, keys: list[str], fallback_model: str = ""):
        self.slots = [(k, m) for m in MODELS for k in keys]
        self.local_until = 0
        self.idx = 0
        self.fallback_model = (fallback_model or "").strip()
        if self.fallback_model.lower() in ("none", "off", "false", "0"):
            self.fallback_model = ""
        self._local_model = None
        self._local_failed = False

    def enable_local(self, until):
        self.local_until = until
        save_limit("groq", until)
        print("[FALLBACK]", limit_message("groq", until), flush=True)

    def _get_local_model(self):
        if self._local_model is None and not self._local_failed:
            try:
                from faster_whisper import WhisperModel

                threads = os.cpu_count() or 4
                print(
                    f"  [LOCAL INIT] Loading faster-whisper '{self.fallback_model}' (int8, cpu_threads={threads})...",
                    flush=True,
                )
                self._local_model = WhisperModel(
                    self.fallback_model,
                    device="cpu",
                    compute_type="int8",
                    cpu_threads=threads,
                )
            except Exception as e:
                self._local_failed = True
                print(f"  [LOCAL INIT FAIL] {e}", flush=True)
        return self._local_model

    def _transcribe_local(self, mp3_path: Path, prof: dict | None = None) -> list[dict] | None:
        if not self.fallback_model:
            return None
        model = self._get_local_model()
        if model is None:
            return None
        p = prof or PROFILES["default"]
        t0 = time.time()

        def _run(rescue: bool) -> list[dict]:
            kwargs = {
                "language": "ja",
                "beam_size": 1,
                "condition_on_previous_text": False,
                "repetition_penalty": 1.15,
                "no_repeat_ngram_size": 3,
                "compression_ratio_threshold": 2.0,
                "word_timestamps": True,
                "hallucination_silence_threshold": 1.5,
                "temperature": 0.0,
                "vad_filter": True,
            }
            if not rescue:
                kwargs.update(
                    vad_parameters={
                        "threshold": float(p.get("vad_threshold", 0.42)),
                        "min_silence_duration_ms": int(p.get("min_silence_ms", 400)),
                        "min_speech_duration_ms": 250,
                        "speech_pad_ms": int(p.get("speech_pad_ms", 250)),
                    },
                    no_speech_threshold=0.60,
                    log_prob_threshold=-0.80,
                )
            else:
                kwargs.update(
                    vad_parameters={
                        "threshold": float(p.get("rescue_vad_threshold", 0.28)),
                        "min_silence_duration_ms": 450,
                        "min_speech_duration_ms": 250,
                        "speech_pad_ms": 250,
                    },
                    no_speech_threshold=0.65,
                    log_prob_threshold=-1.00,
                )
            segments_iter, _ = model.transcribe(str(mp3_path), **kwargs)
            out_segs = []
            for s in segments_iter:
                # Keep raw turn markers and word times until the common filter.
                if clean_text(s.text):
                    out_segs.append({
                        **local_segment(s),
                        "no_speech_prob": float(getattr(s, "no_speech_prob", 0.0) or 0.0),
                        "avg_logprob": float(getattr(s, "avg_logprob", 0.0) or 0.0),
                        "compression_ratio": float(getattr(s, "compression_ratio", 1.0) or 1.0),
                    })
            return out_segs

        segs = _run(rescue=False)
        try:
            dur_min = get_duration(mp3_path) / 60.0
        except Exception:
            dur_min = CHUNK_SEC / 60.0
        min_local = max(4, int(dur_min * float(p.get("min_cues_per_min", 1.0)) * 0.6))
        if dur_min >= 3.0 and len(segs) < min_local:
            print(
                f"    [LOCAL RESCUE VAD] {mp3_path.name}: {len(segs)} < {min_local} cues ({dur_min:.1f}m)",
                flush=True,
            )
            segs2 = _run(rescue=True)
            if len(segs2) > len(segs):
                segs = segs2
        print(
            f"    [LOCAL {self.fallback_model}] {mp3_path.name} -> {len(segs)} segs in {time.time()-t0:.1f}s",
            flush=True,
        )
        return segs

    def transcribe_chunk(self, mp3_path: Path, prof: dict | None = None) -> list[dict]:
        if not self.slots:
            local_segs = self._transcribe_local(mp3_path, prof=prof)
            if local_segs is not None:
                return local_segs
            raise RuntimeError("No GROQ_API_KEYS and no local faster-whisper fallback available")

        error_attempts = 0
        budget = WaitBudget("groq")
        deadline = getattr(self, "deadline", math.inf)
        while error_attempts < 12:
            if time.time() >= deadline:
                raise RateLimitRestError("Batch deadline; resume verified chunks next run")
            if self.local_until > time.time():
                local_segs = self._transcribe_local(mp3_path, prof=prof)
                if local_segs is not None:
                    return local_segs
                raise RateLimitRestError(limit_message("groq", self.local_until))
            key, model = self.slots[self.idx % len(self.slots)]
            self.idx += 1
            try:
                with mp3_path.open("rb") as f:
                    resp = requests.post(
                        GROQ_URL,
                        headers={"Authorization": f"Bearer {key}"},
                        data={
                            "model": model,
                            "language": "ja",
                            "response_format": "verbose_json",
                            "timestamp_granularities[]": ["word", "segment"],
                            "temperature": "0",
                        },
                        files={"file": (mp3_path.name, f, "audio/mpeg")},
                        timeout=180,
                    )
                if resp.status_code == 200:
                    payload = resp.json()
                    return attach_words(payload)
                if resp.status_code == 429:
                    fallback = self.enable_local if self.fallback_model and not self._local_failed else None
                    budget.pause(resp, deadline, fallback)
                    continue
                if resp.status_code in (401, 403):
                    raise BackendRejected(f"Groq credentials rejected (HTTP {resp.status_code})")
                if resp.status_code == 400:
                    raise ValueError("Invalid Groq audio request (HTTP 400)")
                error_attempts += 1
                print(f"    [HTTP {resp.status_code}] retry {error_attempts}", flush=True)
                time.sleep(min(5 * error_attempts, 30))
            except (requests.RequestException, KeyError) as e:
                error_attempts += 1
                print(f"    [ERR] retry {error_attempts}: {type(e).__name__}", flush=True)
                time.sleep(min(5 * error_attempts, 30))

        local_segs = self._transcribe_local(mp3_path, prof=prof)
        if local_segs is not None:
            return local_segs
        raise RuntimeError(f"Failed to transcribe chunk {mp3_path.name} after retries")


def download_drive_file(token: str, file_id: str, dest: Path):
    with drive_request(requests.get,
        f"https://www.googleapis.com/drive/v3/files/{file_id}",
        headers={"Authorization": f"Bearer {token}"},
        params={"alt": "media", "supportsAllDrives": "true"},
        stream=True,
        timeout=120,
    ) as r:
        r.raise_for_status()
        with dest.open("wb") as f:
            for chunk in r.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    f.write(chunk)


def get_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1", str(path),
        ],
        text=True,
    ).strip()
    return float(out)


def drive_list_all(token: str, q: str, fields: str) -> list[dict]:
    out = []
    pt = None
    while True:
        params = {
            "q": q,
            "fields": f"nextPageToken,incompleteSearch,files({fields})",
            "supportsAllDrives": "true",
            "includeItemsFromAllDrives": "true",
            "pageSize": "1000",
        }
        if pt:
            params["pageToken"] = pt
        r = drive_request(requests.get,
            "https://www.googleapis.com/drive/v3/files",
            headers={"Authorization": f"Bearer {token}"},
            params=params,
            timeout=30,
        )
        r.raise_for_status()
        d = r.json()
        out.extend(d.get("files", []))
        pt = d.get("nextPageToken")
        if d.get("incompleteSearch"):
            raise RuntimeError("Incomplete Drive listing")
        if not pt:
            break
    return out


def extract_movie_code(folder_name: str, mp3_name: str = "") -> str:
    for candidate in (folder_name, mp3_name):
        m = re.match(r"^([0-9A-Z]{2,10}-\d{2,6}(?:-\d{2,6})?)\b", candidate.strip().upper())
        if m:
            return m.group(1)
    stem = Path(mp3_name or folder_name).stem.strip()
    stem = re.sub(r"-UC$", "", stem, flags=re.IGNORECASE)
    return (stem.split()[0] if stem else folder_name.strip().split()[0]).upper()


def has_other_active_github_run() -> bool:
    gh_token = os.environ.get("GITHUB_TOKEN", "").strip()
    gh_repo = os.environ.get("GITHUB_REPOSITORY", "").strip()
    gh_run_id = os.environ.get("GITHUB_RUN_ID", "").strip()
    if not (gh_token and gh_repo and gh_run_id):
        return False
    hdr = {"Authorization": f"Bearer {gh_token}", "Accept": "application/vnd.github+json"}
    # Queued workflows are waiting for this concurrency group, not competing workers.
    status = "in_progress"
    for wf_name in ("groq-transcribe-drive.yml", "rerun-clean-2-6.yml", "groq-transcribe-drive2.yml"):
        try:
            r = requests.get(
                f"https://api.github.com/repos/{gh_repo}/actions/workflows/{wf_name}/runs",
                headers=hdr,
                params={"status": status, "per_page": 20},
                timeout=15,
            )
            if r.status_code != 200:
                continue
            for run in r.json().get("workflow_runs", []):
                if str(run.get("id")) != gh_run_id:
                    print(f"[DISCOVER] Another run is active ({wf_name} {status}: id={run.get('id')}); skipping.", flush=True)
                    return True
        except Exception as e:
            print(f"[DISCOVER] Active run check warning ({wf_name}): {e}", flush=True)
    return False


def write_gh_outputs(outputs: dict[str, str]):
    out_path = os.environ.get("GITHUB_OUTPUT", "").strip()
    if not out_path:
        return
    with open(out_path, "a", encoding="utf-8") as f:
        for k, v in outputs.items():
            f.write(f"{k}={v}\n")


def legacy_plan():
    # Only the original root has a legacy queue. The HLS store never reads it.
    if DRIVE_ROOT_ID == HLS_ROOT or not RERUN_QUEUE_FILE.is_file():
        return {}, None
    queue = json.loads(RERUN_QUEUE_FILE.read_bytes())
    folders = {item["folder"].strip().casefold(): item["code"].upper() for item in queue["items"]}
    return folders, datetime.fromisoformat(queue["created_utc"].replace("Z", "+00:00"))


def replay_name(code, checksum):
    return f"{code}.groq-v3-{checksum[:16]}.ja.srt"


def discover_targets(movie_folders, mp3s, srts, only, rerun, *, replay=False):
    if replay and (DRIVE_ROOT_ID != DRIVE1_ROOT or not rerun):
        raise ValueError("Full replay requires Drive 1")
    # The same catalogue code is not proof of the same audio. Only identical bytes
    # may share one inference. The directory and source ID are rechecked on publish.
    tracks = {}
    for f in mp3s:
        for parent in f.get("parents", []):
            if parent in movie_folders:
                tracks.setdefault(parent, []).append(f)
    existing = {}
    for f in srts:
        for parent in f.get("parents", []):
            existing.setdefault(parent, []).append(f)
    groups = {}
    copies = {}
    for fid, files in sorted(tracks.items()):
        audio = source(files)
        code = extract_movie_code(movie_folders[fid]["name"], audio["name"])
        if only and code not in only:
            continue
        if not re.fullmatch(r"[A-Z0-9][A-Z0-9._-]{0,119}", code):
            print("[REVIEW] Unrecognized code; skipping ambiguous folder", flush=True)
            continue
        checksum = audio.get("sha256Checksum", "")
        if not re.fullmatch(r"[a-f0-9]{64}", checksum):
            print(f"[REVIEW] Missing Drive SHA256: {code}", flush=True)
            continue
        if rerun and not replay and any((OUT_DIR / "rerun_done" / marker).is_file()
                         for marker in (f"{code}.ok", f"{code}-{checksum}.ok")):
            continue
        copies.setdefault(checksum, []).append(fid)
        if not rerun and completed(existing.get(fid, []), audio, code):
            continue
        if replay and any(f["name"].casefold() == replay_name(code, checksum).casefold()
                          and int(f.get("size", 0)) > 0 and f.get("sha256Checksum")
                          for f in existing.get(fid, [])):
            continue
        if rerun and not replay and any(f["name"].endswith(f".groq-{checksum[:16]}.ja.srt")
                         for f in existing.get(fid, [])):
            continue
        stamp = audio.get("createdTime") or audio.get("modifiedTime")
        date = datetime.fromisoformat(stamp.replace("Z", "+00:00")) if stamp else datetime.now(timezone.utc)
        row = groups.setdefault(checksum, dict(code=code, sources={}, oldest_ts=date,
                                              audio_sha=checksum, root=DRIVE_ROOT_ID, overwrite=rerun))
        row["sources"][fid] = {"id": audio["id"], "code": code}
        row["oldest_ts"] = min(row["oldest_ts"], date)
    for checksum, row in groups.items():
        row["previous_copies"] = [fid for fid in copies[checksum] if fid not in row["sources"]]
    return sorted(groups.values(), key=lambda x: (x["oldest_ts"], x["audio_sha"]))


def scan_library(legacy, rerun, only):
    token = get_drive_token()
    all_folders = drive_list_all(token, "mimeType = 'application/vnd.google-apps.folder' and trashed = false", "id, name, parents")
    by_parent = {}
    for f in all_folders:
        for p in f.get("parents", []):
            by_parent.setdefault(p, []).append(f)
    movie_folders = {}
    visible = False
    for af in by_parent.get(DRIVE_ROOT_ID, []):
        if af["name"].strip().lower() != "yosuga no sora":
            for mf in by_parent.get(af["id"], []):
                visible = True
                path = f"{af['name']}/{mf['name']}".strip().casefold()
                if (rerun and legacy.get(path) not in only) or (not rerun and path in legacy):
                    continue
                movie_folders[mf["id"]] = mf
    if not visible:
        raise RuntimeError("No movie folders visible under configured Drive root; check workflow OAuth")
    if not movie_folders:
        return {}, [], []
    # Drive's 'name contains' is prefix-only. Filter extensions locally, including
    # application/octet-stream media. Exclude HLS transport segments by MIME.
    files = drive_list_all(token, "trashed=false and mimeType != 'application/vnd.google-apps.folder' "
                           "and mimeType != 'video/mp2t' and mimeType != 'application/json'",
                           "id,name,parents,size,createdTime,modifiedTime,sha256Checksum")
    mp3s = [x for x in files if x["name"].lower().endswith(".mp3") and int(x.get("size", 0)) > 0]
    srts = [x for x in files if x["name"].lower().endswith(".srt")]
    return movie_folders, mp3s, srts


def run_discover(
    min_batch: int = DEFAULT_MIN_BATCH,
    max_wait_hours: float = DEFAULT_MAX_WAIT_HOURS,
    force: bool = False,
    dry_run: bool = False,
    only_codes_raw: str = "",
    out_targets_file: Path | None = None,
):
    def idle(reason):
        print("[DISCOVER]", reason, flush=True)
        write_gh_outputs({"should_run": "false", "pending_count": "0", "reason": reason,
                          "shard_matrix": "[0]", "shard_total": "1"})

    only = {c.upper() for c in re.split(r"[\s,]+", only_codes_raw) if c}
    rerun = os.getenv("RERUN_ONLY", "").lower() in ("1", "true", "yes")
    legacy, cutoff = legacy_plan() if DRIVE_ROOT_ID != HLS_ROOT else ({}, None)
    if rerun:
        # A timer, --force or a missing dispatch input must never enqueue the old library.
        if (DRIVE_ROOT_ID == HLS_ROOT or os.getenv("SKIP_RERUN_QUEUE", "").lower() in ("1", "true", "yes")
                or not only):
            return idle("legacy_queue_disabled")
        only &= set(legacy.values())
        if not only:
            return idle("no_explicit_rerun_codes")
    if not dry_run and has_other_active_github_run():
        return idle("other_run_active")

    movie_folders, mp3s, srts = scan_library(legacy, rerun, only)
    if not movie_folders:
        return idle("no_eligible_folders")
    if rerun:
        # Even a manual legacy selection must not reprocess Colab fixes or completed items.
        for f in srts:
            stamp = f.get("modifiedTime")
            if stamp and datetime.fromisoformat(stamp.replace("Z", "+00:00")) >= cutoff:
                for fid in f.get("parents", []):
                    movie_folders.pop(fid, None)
    pending_list = discover_targets(movie_folders, mp3s, srts, only, rerun)
    if rerun:
        pending_list = pending_list[:MAX_RERUN_PER_RUN]
    count = len(pending_list)
    if not count:
        return idle("no_pending_mp3")
    age = (datetime.now(timezone.utc) - pending_list[0]["oldest_ts"]).total_seconds()/3600
    should_run = bool(force or only or count >= min_batch or age >= max_wait_hours)
    reason = "ready" if should_run else "waiting"
    # All workflows share the provider quota, including manual and legacy runs.
    shard_total = 1
    print(f"[DISCOVER] {count} unique MP3, {reason}, rerun={rerun}, shards={shard_total}", flush=True)
    if out_targets_file and should_run:
        out_targets_file.parent.mkdir(parents=True, exist_ok=True)
        out_targets_file.write_text(json.dumps(pending_list, default=str, indent=2), encoding="utf-8")
    write_gh_outputs({
        "should_run": "true" if should_run else "false", "pending_count": str(count),
        "reason": reason, "shard_matrix": json.dumps(list(range(shard_total))), "shard_total": str(shard_total),
    })


def old_starts(meta):
    text = checked_bytes(meta).decode("utf-8-sig").replace("\r", "")
    starts = []
    for block in re.split(r"\n\s*\n", text.strip()):
        match = re.search(r"(?m)^(\d+):(\d\d):(\d\d)[,.](\d{3})\s*-->", block)
        if match:
            h, m, s, ms = map(int, match.groups())
            starts.append(h*3600 + m*60 + s + ms/1000)
    if not starts:
        raise CoverageReview("Cannot validate previous Japanese SRT")
    return starts


def recovery_intervals(rows, duration):
    """Intervals not covered by previous cues that trigger the coverage guards."""
    if not rows:
        return []
    gaps = []
    last_start = last_end = 0.0
    for start, end, _ in rows:
        if start - last_start > 1200 and start > last_end:
            gaps.append((last_end, start))
        last_start, last_end = start, max(end, last_end)
    if duration >= 1200 and last_end < duration - max(600, duration * 0.2):
        gaps.append((last_end, duration))
    return gaps


def recover_coverage(rows, duration, prof, cache, recognize):
    # Do not repeat failed ten-minute requests. Short windows isolate quiet
    # dialogue from long music/noise sections. Never add synthetic filler.
    extra = []
    for left, right in recovery_intervals(rows, duration):
        print(f"[RECOVER] retry uncovered audio {left:.3f}..{right:.3f}", flush=True)
        pos = left
        while pos < right:
            stop = min(pos + 90.0, right)
            if right - stop < 12.0:
                stop = right
            offset = max(left, pos - 2.0)
            length = min(right, stop + 2.0) - offset
            tag = f"gap-v1-{round(offset*1000)}-{round(length*1000)}"
            raw = cache.transcribe(tag, lambda: recognize(offset, length))
            kept, *_ = filter_chunk_segments(raw, offset, length, duration, prof)
            if not kept and raw:
                kept, *_ = filter_chunk_segments(raw, offset, length, duration, prof, relaxed=True)
            for start, end, text in kept:
                if not (pos <= start < stop):
                    continue
                if extra and (start < extra[-1][1] or
                              (text == extra[-1][2] and start - extra[-1][1] < 1)):
                    continue
                end = min(right, end)
                if end - start >= 0.2:
                    extra.append((start, end, text))
            pos = stop
    if extra:
        print(f"[RECOVER] {len(extra)} additional ASR cues; rechecking coverage", flush=True)
        return sorted(rows + extra, key=lambda item: item[0])
    return rows


def validate_cues(rows, duration, baselines, *, relaxed_baseline=False):
    if len(rows) < max(5, math.ceil(duration / 120)):
        raise ValueError("Insufficient dialogue for duration")
    if duration >= 1200 and rows[-1][1] < duration - max(600, duration * 0.2):
        raise ValueError("Suspiciously long untranslated tail")
    start_times = [a for a, _, _ in rows]
    if any(b - a > 1200 for a, b in zip([0.0] + start_times, start_times)):
        raise ValueError("More than 20 minutes without cues; review required")
    for old in baselines:
        old_mins = {int(t//60) for t in old}
        missing = old_mins - {int(t//60) for t in start_times}
        if relaxed_baseline:
            if len(rows) < math.ceil(0.50 * len(old)):
                raise ValueError(f"Coverage drop: {len(rows)} new vs {len(old)} old")
            if len(rows) < math.ceil(0.85 * len(old)):
                print(f"::warning::[REPLAY] Coverage lower than old: {len(rows)} new vs {len(old)} old", flush=True)
            if max(old) > start_times[-1] + 120:
                raise ValueError("Lost tail of previously transcribed dialogue")
            if len(missing) > max(5, math.ceil(len(old_mins) * 0.15)):
                raise ValueError(f"Missing dialogue minutes: {sorted(missing)[:8]}")
            if missing:
                print(f"::warning::[REPLAY] Minor missing minutes vs old: {sorted(missing)[:8]}", flush=True)
        else:
            if len(rows) < math.ceil(0.85 * len(old)):
                raise ValueError(f"Coverage drop: {len(rows)} new vs {len(old)} old")
            if max(old) > start_times[-1] + 30:
                raise ValueError("Lost tail of previously transcribed dialogue")
            if missing:
                raise ValueError(f"Missing dialogue minutes: {sorted(missing)[:8]}")
    lines = []
    for i, (start, end, text) in enumerate(rows):
        # Clip the overlap, never discard the first half-second of each chunk.
        end = min(end, duration, rows[i + 1][0] if i+1 < len(rows) else duration)
        if not (math.isfinite(end) and 0 <= start and round(start*1000) < round(end*1000)
                and text.strip() and "-->" not in text):
            raise ValueError(f"Invalid cue #{i+1}")
        lines.append(f"{i+1}\n{fmt_ts(start)} --> {fmt_ts(end)}\n{text}\n")
    return "\n".join(lines).encode("utf-8")


def transcribe_movie(pool: GroqPool, target: dict, *, replay=False):
    code = target["code"]
    overwrite = target["overwrite"]
    if replay and (not overwrite or DRIVE_ROOT_ID != DRIVE1_ROOT or target["root"] != DRIVE1_ROOT):
        raise ValueError("Wrong replay manifest")
    if overwrite and DRIVE_ROOT_ID == HLS_ROOT:
        raise ValueError("Rerun not allowed for Drive #2")
    audio_sha = target["audio_sha"]
    pending = {}
    baselines = []
    checkpoints = []
    for fid, info in sorted(target["sources"].items()):
        files = folder_files(fid)
        audio = source(files)
        if audio["id"] != info["id"] or audio.get("sha256Checksum") != audio_sha:
            raise RuntimeError("Discovery result stale; rescan required")
        name = info["code"] + (f".groq-{audio_sha[:16]}" if overwrite else "") + ".ja.srt"
        if replay:
            name = replay_name(info["code"], audio_sha)
        existing = japanese(files)
        checkpoints.extend(files)
        if (not overwrite and completed(files, audio, info["code"])) or any(
                f["name"].casefold() == name.casefold() for f in existing):
            print("[SKIP] Existing JA SRT:", info["code"], flush=True)
            continue
        if overwrite:
            baselines.extend(old_starts(f) for f in existing if not f["name"].endswith(".review.ja.srt"))
        pending[fid] = (audio, name, files)
    if not pending:
        return False
    primary = next(iter(pending))
    media = pending[primary][0]
    # A copy arriving in a later scan can reuse verified parts, never a code-only SRT.
    for fid in target.get("previous_copies", []):
        previous = folder_files(fid)
        if source(previous).get("sha256Checksum") == audio_sha:
            checkpoints.extend(previous)
    prof_name, prof = detect_profile(code)
    cache = Parts(primary, checkpoints, audio_sha, prof, pool.fallback_model)
    t0 = time.time()
    print(f"[START] {code} [profile={prof_name}]", flush=True)
    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        raw_path = tmp_dir / "input.mp3"
        download_drive_file(get_drive_token(), media["id"], raw_path)
        with raw_path.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != audio_sha:
                raise ValueError("MP3 download integrity check failed")
        duration = get_duration(raw_path)
        if not math.isfinite(duration) or duration <= 0:
            raise ValueError("Invalid duration")

        def _extract_chunk(dest: Path, start_sec: float, length_sec: float, af_filter: str):
            subprocess.run(
                [
                    "ffmpeg", "-y", "-nostdin", "-loglevel", "error",
                    "-ss", f"{start_sec:.3f}", "-t", f"{length_sec:.3f}",
                    "-i", str(raw_path),
                    "-vn", "-af", af_filter, "-ac", "1", "-ar", "16000", "-b:a", "48k",
                    str(dest),
                ],
                check=True, timeout=300,
            )

        all_segs: list[tuple[float, float, str]] = []
        prev_text = ""
        repeat_cnt = 0
        last_st = -999.0
        offset = 0.0
        chunk_idx = 0
        while offset < duration:
            chunk_idx += 1
            chunk_len = min(CHUNK_SEC + OVERLAP_SEC, duration - offset)
            # The final overlap already contains any short trailing remainder.
            final = duration - offset <= CHUNK_SEC + OVERLAP_SEC
            window = chunk_len if final else CHUNK_SEC
            chunk_mp3 = tmp_dir / f"chunk_{chunk_idx:03d}.mp3"

            def recognize(path, af):
                _extract_chunk(path, offset, chunk_len, af)
                return pool.transcribe_chunk(path, prof=prof)

            segs = cache.transcribe(f"{chunk_idx:04d}", lambda: recognize(chunk_mp3, prof["af"]))

            previous_end = all_segs[-1][1] if all_segs else None
            kept, n_prev, n_rep, n_last = filter_chunk_segments(
                segs, offset, window, duration, prof,
                previous_end=previous_end,
                relaxed=False, prev_text=prev_text, repeat_cnt=repeat_cnt, last_st=last_st,
            )

            chunk_min = chunk_len / 60.0
            chunk_target = max(4, int(chunk_min * float(prof["min_cues_per_min"]) * 0.6))
            note = ""
            heavy_drop = replay and len(segs) >= 10 and len(kept) < int(len(segs) * 0.65)
            if len(segs) > len(kept) and ((chunk_min >= 3.0 and len(kept) < chunk_target) or heavy_drop):
                kept_r, nr_prev, nr_rep, nr_last = filter_chunk_segments(
                    segs, offset, window, duration, prof,
                    previous_end=previous_end,
                    relaxed=True, prev_text=prev_text, repeat_cnt=repeat_cnt, last_st=last_st,
                )
                if len(kept_r) > len(kept):
                    kept, n_prev, n_rep, n_last = kept_r, nr_prev, nr_rep, nr_last
                    note = " [relaxed]"

            if chunk_len >= 300.0 and len(kept) <= 2:
                boost_mp3 = tmp_dir / f"chunk_{chunk_idx:03d}_boost.mp3"
                segs_b = cache.transcribe(f"{chunk_idx:04d}-boost",
                                          lambda: recognize(boost_mp3, BOOST_FALLBACK_AF))
                kept_b, nb_prev, nb_rep, nb_last = filter_chunk_segments(
                    segs_b, offset, window, duration, prof,
                    previous_end=previous_end,
                    relaxed=True, prev_text=prev_text, repeat_cnt=repeat_cnt, last_st=last_st,
                )
                if len(kept_b) > len(kept):
                    kept, n_prev, n_rep, n_last = kept_b, nb_prev, nb_rep, nb_last
                    note = f" [boost-retry:{len(segs_b)}->{len(kept)}]"
                else:
                    note = f"{note} [boost-no-gain]"

            all_segs.extend(kept)
            prev_text, repeat_cnt, last_st = n_prev, n_rep, n_last
            print(
                f"  Chunk {chunk_idx}: {offset/60:.1f}-{(offset+chunk_len)/60:.1f}m -> raw={len(segs)} kept={len(kept)}{note}",
                flush=True,
            )
            if final:
                break
            offset += CHUNK_SEC

        if (DRIVE_ROOT_ID == HLS_ROOT or replay) and recovery_intervals(all_segs, duration):
            def recognize_gap(start, length):
                gap = tmp_dir / "gap.mp3"
                _extract_chunk(gap, start, length, BOOST_FALLBACK_AF)
                return pool.transcribe_chunk(gap, prof=prof)
            all_segs = recover_coverage(all_segs, duration, prof, cache, recognize_gap)
        try:
            payload = validate_cues(all_segs, duration, baselines, relaxed_baseline=replay)
        except ValueError as exc:
            raise CoverageReview(str(exc)) from exc
        # Content-addressed repository mirror: no cross-store reuse by catalogue code.
        bucket = Path("drive2" if DRIVE_ROOT_ID == HLS_ROOT else ".")
        if replay:
            bucket = Path(REPLAY_BUCKET)
        receipts = []
        # Keep the checkpoint owner pending until all other deliveries have succeeded.
        for fid, (audio, name, _) in reversed(list(pending.items())):
            meta = upload_srt_to_drive(fid, audio, name, payload, overwrite)
            receipts.append(meta["sha256Checksum"])
        if not receipts or any(h != sha(payload) for h in receipts):
            raise RuntimeError("Incomplete delivery")
        # No completion markers in the artifact until every intended upload is verified.
        artifact = os.getenv("NEW_SRTS_DIR", "").strip()
        for directory in [OUT_DIR] + ([Path(artifact)] if artifact else []):
            dst = directory / bucket / f"{code}-{audio_sha[:16]}.ja.srt"
            dst.parent.mkdir(exist_ok=True, parents=True)
            dst.write_bytes(payload)
            if overwrite and not replay:
                marker = directory / "rerun_done" / f"{code}-{audio_sha}.ok"
                marker.parent.mkdir(parents=True, exist_ok=True)
                marker.write_bytes(encode({"source": audio_sha, "srt": sha(payload)}))
        print(f"[VERIFIED] {code}: {len(all_segs)} cues, {len(receipts)} deliveries in {time.time()-t0:.1f}s", flush=True)
        return True


def shard_targets(rows, index, total):
    if not (0 <= index < total):
        raise ValueError("Invalid shard configuration")
    seen = set()
    folders = set()
    for row in rows:
        checksum = row["audio_sha"]
        if (row["root"] != DRIVE_ROOT_ID or not row["sources"] or checksum in seen
                or not re.fullmatch(r"[a-f0-9]{64}", checksum)
                or any(fid in folders for fid in row["sources"])
                or not all(re.fullmatch(r"[A-Z0-9][A-Z0-9._-]{0,119}", c)
                           for c in [row["code"], *(v["code"] for v in row["sources"].values())])):
            raise ValueError("Ambiguous or wrong-root target manifest")
        if row["overwrite"] and (DRIVE_ROOT_ID == HLS_ROOT or os.getenv("SKIP_RERUN_QUEUE", "").lower() in ("true", "1", "yes")):
            raise ValueError("Legacy queue disabled")
        seen.add(checksum)
        folders.update(row["sources"])
    # Never filter a manifest based on changing Drive state before splitting it.
    return rows[index::total]


def drive2_paused():
    until = os.getenv("DRIVE1_ONLY_UNTIL", "").strip()
    if not until:
        return False
    deadline = datetime.fromisoformat(until.replace("Z", "+00:00"))
    if deadline.tzinfo is None:
        raise ValueError("DRIVE1_ONLY_UNTIL needs an explicit time zone")
    return time.time() < deadline.timestamp()


def main():
    parser = argparse.ArgumentParser(description="Transcribe Drive MP3s to JA SRT via Groq Whisper")
    parser.add_argument("--discover", action="store_true", help="Scan Drive root for MP3s without SRT")
    parser.add_argument("--dry-run", action="store_true", help="Do not upload/modify Drive during discover")
    parser.add_argument("--force", action="store_true", help="Ignore MIN_BATCH / MAX_WAIT_HOURS gate")
    parser.add_argument("--min-batch", type=int, default=int(os.environ.get("MIN_BATCH", DEFAULT_MIN_BATCH)))
    parser.add_argument("--max-wait-hours", type=float, default=float(os.environ.get("MAX_WAIT_HOURS", DEFAULT_MAX_WAIT_HOURS)))
    parser.add_argument("--targets-file", type=Path, default=Path(os.environ["TARGETS_FILE"]) if os.environ.get("TARGETS_FILE") else None)
    args = parser.parse_args()

    only_raw = os.environ.get("ONLY_CODES", "").strip()
    if args.discover:
        if DRIVE_ROOT_ID == HLS_ROOT and drive2_paused():
            # Do not authenticate or scan HLS during maintenance. The replay
            # checks its own Drive 1 and shared Groq deadlines before any I/O.
            print("[DISCOVER] drive2_paused until", os.environ["DRIVE1_ONLY_UNTIL"], flush=True)
            write_gh_outputs({"should_run": "false", "reason": "drive2_paused",
                              "shard_matrix": "[0]", "shard_total": "1"})
            return
        try:
            if not args.dry_run:
                check_quota()
            run_discover(
                min_batch=args.min_batch,
                max_wait_hours=args.max_wait_hours,
                force=args.force,
                dry_run=args.dry_run,
                only_codes_raw=only_raw,
                out_targets_file=args.targets_file,
            )
        except RateLimitRestError as exc:
            report_pause(exc)
            write_gh_outputs({"should_run": "false", "reason": "rate_limit_rest",
                              "shard_matrix": "[0]", "shard_total": "1"})
        return

    if not args.targets_file or not args.targets_file.is_file():
        parser.error("A discovery manifest is required; refusing fallback to legacy targets")
    rows = json.loads(args.targets_file.read_bytes())
    shard_index = int(os.environ.get("SHARD_INDEX", "0") or "0")
    shard_total = int(os.environ.get("SHARD_TOTAL", "1") or "1")
    targets = shard_targets(rows, shard_index, shard_total)
    if args.dry_run:
        print(f"[DRY RUN] {len(targets)} targets, no uploads")
        return

    if not targets:
        print(f"Pending total: {len(rows)} | Shard {shard_index+1}/{shard_total}: 0 movies to process.", flush=True)
        return

    # Re-check on GitHub "rerun failed jobs" even if discovery was not repeated.
    try:
        check_quota()
        auth()
    except RateLimitRestError as exc:
        report_pause(exc)
        return
    keys = load_groq_keys()
    fallback_model = os.environ.get("LOCAL_WHISPER_MODEL", "none").strip()
    print(
        f"Loaded {len(keys)} Groq keys | Models={','.join(MODELS)} | Fallback={fallback_model or 'disabled'} | Pending total: {len(rows)} | "
        f"Shard {shard_index+1}/{shard_total}: {len(targets)} movies",
        flush=True,
    )
    if not keys and fallback_model.lower() in ("", "none", "off", "false", "0"):
        parser.error("No transcription backend configured")
    pool = GroqPool(keys, fallback_model=fallback_model)

    done_count = 0
    run_started = time.time()
    max_run_sec = 320 * 60  # Exit cleanly before GitHub's 350m job timeout
    pool.deadline = run_started + max_run_sec
    failures = 0
    deferred = False
    for target in targets:
        code = target["code"]
        if time.time() - run_started > max_run_sec:
            deferred = True
            print(f"[TIME_GUARD] Reached {max_run_sec//60}m, stopping gracefully to commit progress.", flush=True)
            break
        try:
            if transcribe_movie(pool, target):
                done_count += 1
        except RateLimitRestError as e:
            deferred = True
            report_pause(f"{code}: {e}")
            break
        except BackendRejected as e:
            raise SystemExit(str(e)) from None
        except Exception as e:
            failures += 1
            print(f"[FAIL] {code}: {e}", flush=True)

    status = "DEFERRED" if deferred else "FINISHED"
    print(f"\n{status}: newly transcribed {done_count}/{len(targets)} movies.", flush=True)

    if failures:
        raise SystemExit(f"{failures} jobs failed validation or upload; not marked done")


if __name__ == "__main__":
    main()
