import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request as GoogleAuthRequest

DEFAULT_TARGETS = [
    ("ADN-187", "1muOzZcFPq687kYJKeWcFp8U0j62hbDgt"),
    ("ADN-807", "1VP5sgs65u8Ss166zAyBKYSxkEeo067sD"),
    ("CAWD-931", "1hp0igmUSeGTDHYFl9Fc6gDxGM7s8_PKt"),
    ("JUR-857", "1xwRAGDQHiy_x3ShBHGtprTWtQaYNUOTO"),
    ("MIDE-307", "1QKnVjt2ogVrKXZEYoEsmzzSEZ0gOO-6O"),
    ("MIDV-530", "1BZNuuEXfnK5JMGjPJ6qxmjb0OrccJFYm"),
    ("MIKR-074", "1vQfzqrecfbILrhWBhm-ZWxnilujkrqfm"),
    ("MIKR-096", "1_zw6dUMe__rlIfYycxn7ah4Nw5A4P_SF"),
    ("MIKR-130", "1t_N_hLy7lUD8VnPIqtfBAGdnx5LL9EVF"),
    ("SNIS-488", "12su0HpYIalDQzAFiZ1tAeKcngnRPIq2l"),
    ("SNIS-872", "1VYMLcQ0ob-tq4-VZT6x7ABVhfjgGkVAR"),
    ("SNOS-424", "1jeEwxIT_hhCbkwONncz8Z2b0WMQ-uWTM"),
    ("SSNI-865", "1_7v5UzciamLWP5Cw0LkutDZDMaBx4WPa"),
    ("STARS-896", "1JZIMxx8dDt1vonkKiqmCLcbKRxXjMzNP"),
    ("ABF-017", "1jMXyZ7UdyNflGBd6pc8So5Gn5ADQcyjC"),
    ("ATID-327", "1dmHFBj9a6_NgZeZKXBPxr6zLuaqcS-Lf"),
    ("IPX-534", "1PYZNUlUaJiKkZWTDRZQHXQaLhoTuCqjo"),
    ("MIDA-278", "1WoaD4XQa0UwQStPTolxOSXuQfC-QswOv"),
    ("MIDV-400", "1oVEC_K5LLd1ImyY6szQGP4a5aq4Do8zS"),
    ("MIDV-850", "1dWSy1XDBcrEElKLn1PHu1vl1Kkv-mK7R"),
    ("MIDV-999", "1oBX2gYQKPd9jkFHTcEi5BOOdgPZz4_rC"),
    ("SNIS-776", "1-9KdzhmN5qmw6kG0unZcP3UUt07PsTk-"),
    ("MIDA-823", "19qBqi1xfw7NuNrEvIMvegxfIkruuxjxT"),
    ("MIDV-057", "1Miv_N5xGvgBftxoTCVYfFTb2GS3XaCCj"),
    ("SONE-308", "1L0apFk1zM4pbcW5HZ-Jz50DOoIrgI9OX"),
    ("STARS-947", "16U4ekK1KOL8x760gno06tci1WNZxHmIP"),
    ("EBOD-531", "1BSX2QpxlIvvLxcxtulugJduVeUnqzIgS"),
    ("IPX-528", "1qas1EUDQEo4ojXutGy2V-mir_W5fX3wc"),
    ("IPX-776", "1Czm_HXVAGPl_6-Ylz2f7yVH2rE0lj6m0"),
    ("IPZ-127", "13nlcKbf57DNIHpkxLIa_Fsjfj2lmNXSG"),
    ("MIAB-317", "1AxXe6gBpUTBJwfVcQYL_dmAiyPCaC-bh"),
    ("MIDV-786", "1F0rS1XuCHJf_5yYr0SYYlnFdlgz1tpqx"),
    ("MIKR-031", "1Lx931q2CgfyBPcjxB2_n3XcSFzTByAbS"),
    ("SNOS-334", "1GAEDspQn-6DtWjRRP9dYX2ep6DYMe8TH"),
    ("SSIS-158", "1x62-f2KBQWMceU7OA2jQjVO4apFnQY66"),
    ("SSIS-586", "1QYsKbmjuh8zgD5F_WdqI8ugPv1gbj9TN"),
    ("SSPD-157", "1YhGxEc7xjjk9_f_HwR1CIC-GTTkAbDfH"),
    ("STARS-804", "13Svl-pVguG7m9Ll55KZznOfgcB_jWQsh"),
    ("START-135", "1HmsZFpDTJzIQ5C9vZl_ikn7NT7YILzlH"),
    ("IPX-493", "1wFS-4uy4j5GMaguX3eNh5vz1sPV6FdU1"),
    ("IPX-867", "1_1yOtVpRuJryq1sAKXQ3gEysJdOs5pY7"),
    ("MIDV-140", "1_mKcWYr7VvYoIxreGXwb3ksfocYSadF8"),
    ("PRED-483", "1EoNx2Cm3ddpwnRTVpvUAcKOP6h2f-zPW"),
    ("SHKD-744", "1LvlwaXQQYEFEJW2S_PfUf9qwvBp3dbt2"),
    ("SONE-705", "1IXQs-n3azM948Yn6-J0JhhbwlR5hQJ6C"),
    ("SONE-948", "1KjKa8i3myT44lTnpzwc-ei9evQjJPqo9"),
    ("START-415", "1H9Tnisx7PgcuNUvfBUQ2e1DaC6duhwyt"),
    ("SSIS-352", "1niztq9ivO7_1fHSui_XcnWyvQFlRUwOq"),
    ("SNIS-645", "18dxKt6S8zgXpZM9OIDYc71o_qR_QQC0o"),
    ("MIDV-639", "1cWThloGUdhqSVXER2W0hNHKXv_9ooNzZ"),
    ("SSIS-280", "14xpbj5xIGT-IcTo0P-nSzB85o7oTE64Y"),
    ("START-463", "1LSMySfXCHX4K3o3CepxHx40KYmQvhD4O"),
    ("SSIS-468", "1gvAYj54f-h8ryal8L00N7jR_WR9ytR3Q"),
    ("SSIS-698", "18YPsqi-TZ-YIPUFa4agAcwCsF7zWocms"),
]

GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
MODELS = ["whisper-large-v3-turbo", "whisper-large-v3"]
CHUNK_SEC = 600
OVERLAP_SEC = 3
OUT_DIR = Path("subtitles/ja-groq")


def fmt_ts(sec: float) -> str:
    ms = int(round(max(0.0, sec) * 1000))
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def get_drive_token() -> str:
    raw = os.environ.get("DRIVE_SERVICE_JSON", "").strip()
    if not raw:
        sys.exit("Missing DRIVE_SERVICE_JSON secret")
    info = json.loads(raw)
    creds = service_account.Credentials.from_service_account_info(
        info, scopes=["https://www.googleapis.com/auth/drive.readonly"]
    )
    creds.refresh(GoogleAuthRequest())
    return creds.token


def load_groq_keys() -> list[str]:
    raw = os.environ.get("GROQ_API_KEYS", "")
    keys = list(dict.fromkeys(re.findall(r"gsk_[A-Za-z0-9]+", raw)))
    if not keys:
        sys.exit("Missing GROQ_API_KEYS secret")
    return keys


class GroqPool:
    def __init__(self, keys: list[str]):
        self.slots = [(k, m) for m in MODELS for k in keys]
        self.cooldown: dict[tuple[str, str], float] = {}
        self.idx = 0

    def transcribe_chunk(self, mp3_path: Path) -> list[dict]:
        for attempt in range(1, 25):
            now = time.time()
            chosen = None
            for _ in range(len(self.slots)):
                slot = self.slots[self.idx % len(self.slots)]
                self.idx += 1
                if self.cooldown.get(slot, 0) <= now:
                    chosen = slot
                    break
            if chosen is None:
                wait = max(5.0, min(self.cooldown.values()) - now + 1.0)
                print(f"    [WAIT] All Groq slots cooling down, sleeping {wait:.0f}s...", flush=True)
                time.sleep(min(wait, 65.0))
                continue

            key, model = chosen
            try:
                with mp3_path.open("rb") as f:
                    resp = requests.post(
                        GROQ_URL,
                        headers={"Authorization": f"Bearer {key}"},
                        data={
                            "model": model,
                            "language": "ja",
                            "response_format": "verbose_json",
                            "temperature": "0",
                        },
                        files={"file": (mp3_path.name, f, "audio/mpeg")},
                        timeout=180,
                    )
                if resp.status_code == 200:
                    payload = resp.json()
                    return payload.get("segments") or []
                if resp.status_code == 429:
                    retry_after = float(resp.headers.get("retry-after") or 45)
                    self.cooldown[chosen] = time.time() + max(retry_after, 30.0)
                    print(f"    [429] {key[:8]}.. {model} -> cooldown {retry_after:.0f}s", flush=True)
                    continue
                if resp.status_code in (400, 401, 403):
                    self.cooldown[chosen] = time.time() + 3600
                    print(f"    [{resp.status_code}] {key[:8]}.. {model}: {resp.text[:120]}", flush=True)
                    continue
                print(f"    [HTTP {resp.status_code}] retry {attempt}: {resp.text[:120]}", flush=True)
                time.sleep(min(5 * attempt, 30))
            except Exception as e:
                print(f"    [ERR] retry {attempt}: {e}", flush=True)
                time.sleep(min(5 * attempt, 30))
        raise RuntimeError(f"Failed to transcribe chunk {mp3_path.name} after retries")


def find_audio_in_folder(token: str, folder_id: str) -> dict | None:
    resp = requests.get(
        "https://www.googleapis.com/drive/v3/files",
        headers={"Authorization": f"Bearer {token}"},
        params={
            "q": f"'{folder_id}' in parents and trashed=false",
            "fields": "files(id,name,mimeType,size)",
            "supportsAllDrives": "true",
            "includeItemsFromAllDrives": "true",
            "pageSize": "50",
        },
        timeout=30,
    )
    resp.raise_for_status()
    files = resp.json().get("files", [])
    mp3s = [f for f in files if f["name"].lower().endswith(".mp3")]
    if mp3s:
        return max(mp3s, key=lambda x: int(x.get("size") or 0))
    mp4s = [f for f in files if f["name"].lower().endswith((".mp4", ".mkv"))]
    if mp4s:
        return max(mp4s, key=lambda x: int(x.get("size") or 0))
    return None


def download_drive_file(token: str, file_id: str, dest: Path):
    with requests.get(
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


def transcribe_movie(pool: GroqPool, code: str, folder_id: str):
    out_srt = OUT_DIR / f"{code}.ja.srt"
    if out_srt.exists() and out_srt.stat().st_size > 200:
        print(f"[SKIP] {code} already exists ({out_srt.stat().st_size} B)", flush=True)
        return False

    token = get_drive_token()
    media = find_audio_in_folder(token, folder_id)
    if not media:
        print(f"[WARN] {code} ({folder_id}): no .mp3/.mp4 found", flush=True)
        return False

    t0 = time.time()
    print(f"[START] {code} -> Drive file: {media['name']} ({int(media.get('size') or 0)/1048576:.1f} MB)", flush=True)
    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        raw_path = tmp_dir / media["name"]
        download_drive_file(token, media["id"], raw_path)

        duration = get_duration(raw_path)
        print(f"  Duration: {duration/60:.1f} min", flush=True)

        all_segs = []
        offset = 0.0
        chunk_idx = 0
        while offset < duration:
            chunk_idx += 1
            chunk_len = min(CHUNK_SEC + OVERLAP_SEC, duration - offset)
            chunk_mp3 = tmp_dir / f"chunk_{chunk_idx:03d}.mp3"
            subprocess.run(
                [
                    "ffmpeg", "-y", "-nostdin", "-loglevel", "error",
                    "-ss", f"{offset:.3f}", "-t", f"{chunk_len:.3f}",
                    "-i", str(raw_path),
                    "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k",
                    str(chunk_mp3),
                ],
                check=True,
            )
            segs = pool.transcribe_chunk(chunk_mp3)
            cutoff = offset + CHUNK_SEC
            for seg in segs:
                text = str(seg.get("text") or "").strip()
                if not text:
                    continue
                st = offset + float(seg.get("start") or 0.0)
                en = offset + float(seg.get("end") or st + 1.0)
                if offset > 0 and st < offset + 0.5:
                    continue
                if offset + CHUNK_SEC < duration and st >= cutoff:
                    continue
                if all_segs and all_segs[-1][2] == text and abs(st - all_segs[-1][0]) < 2.0:
                    continue
                all_segs.append((st, max(en, st + 0.2), text))
            print(f"  Chunk {chunk_idx}: {offset/60:.1f}-{(offset+chunk_len)/60:.1f}m -> {len(segs)} segs", flush=True)
            offset += CHUNK_SEC

        OUT_DIR.mkdir(parents=True, exist_ok=True)
        lines = []
        for i, (st, en, text) in enumerate(all_segs, 1):
            lines.append(f"{i}\n{fmt_ts(st)} --> {fmt_ts(en)}\n{text}\n")
        out_srt.write_text("\n".join(lines), encoding="utf-8")
        print(f"[DONE] {code} -> {out_srt} ({len(all_segs)} cues) in {time.time()-t0:.1f}s", flush=True)
        return True


def main():
    only_raw = os.environ.get("ONLY_CODES", "").strip()
    only = {c.strip().upper() for c in re.split(r"[\s,]+", only_raw) if c.strip()} if only_raw else set()
    targets = [(c, fid) for c, fid in DEFAULT_TARGETS if not only or c.upper() in only]

    keys = load_groq_keys()
    print(f"Loaded {len(keys)} Groq keys | Target movies: {len(targets)}", flush=True)
    pool = GroqPool(keys)

    done_count = 0
    for code, fid in targets:
        try:
            if transcribe_movie(pool, code, fid):
                done_count += 1
        except Exception as e:
            print(f"[FAIL] {code}: {e}", flush=True)

    print(f"\nFINISHED: newly transcribed {done_count}/{len(targets)} movies.", flush=True)


if __name__ == "__main__":
    main()
