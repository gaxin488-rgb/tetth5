"""Convert a video to HLS (lossless remux) and upload to a dedicated Google Drive HLS account via rclone.

Outputs a ready-to-use `drive-hls://<M3U8_FILE_ID>` value for CineZero D1 (`movies.hls_url`).
Zero `files.list` lookup at playback time because segment Drive IDs are embedded as `gdrive://<ID>` inside `index.m3u8`.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

DEFAULT_RCLONE = r"C:\Users\Admin\AppData\Local\Programs\rclone\rclone.exe"
DEFAULT_FFMPEG = r"C:\ffmpeg\bin\ffmpeg.exe"


def resolve_bin(preferred: str, fallback_name: str) -> str:
    if preferred and Path(preferred).is_file():
        return preferred
    found = shutil.which(fallback_name)
    if found:
        return found
    raise FileNotFoundError(f"Cannot find {fallback_name} (checked {preferred} and PATH)")


def run_cmd(cmd: list[str], cwd: Path | None = None) -> subprocess.CompletedProcess[str]:
    proc = subprocess.run(
        cmd,
        cwd=str(cwd) if cwd else None,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(f"Command failed ({proc.returncode}): {' '.join(cmd[:6])}\n{err[-1200:]}")
    return proc


def build_hls(
    ffmpeg: str,
    input_path: Path,
    out_dir: Path,
    mode: str,
    seg_time: int,
    encrypt: bool,
) -> None:
    key_info_file: Path | None = None
    if encrypt:
        key_path = out_dir / "enc.key"
        key_path.write_bytes(secrets.token_bytes(16))
        iv_hex = secrets.token_hex(16)
        key_info_file = out_dir / "enc.keyinfo"
        key_info_file.write_text(f"enc.key\n{key_path}\n{iv_hex}\n", encoding="utf-8")

    cmd = [
        ffmpeg,
        "-hide_banner",
        "-y",
        "-i",
        str(input_path),
        "-map",
        "0:v:0",
        "-map",
        "0:a:0?",
        "-c",
        "copy",
        "-f",
        "hls",
        "-hls_time",
        str(seg_time),
        "-hls_playlist_type",
        "vod",
    ]
    if key_info_file:
        cmd += ["-hls_key_info_file", str(key_info_file)]

    if mode == "single-file":
        cmd += [
            "-hls_flags",
            "single_file",
            "-hls_segment_filename",
            str(out_dir / "stream.ts"),
            str(out_dir / "index.m3u8"),
        ]
    else:
        cmd += [
            "-hls_segment_filename",
            str(out_dir / "seg_%05d.ts"),
            str(out_dir / "index.m3u8"),
        ]

    try:
        run_cmd(cmd)
    except RuntimeError:
        # Retry with AAC ADTS bitstream filter for MP4 inputs that need it when muxing to MPEG-TS
        retry_cmd = cmd[: cmd.index("-f")] + ["-bsf:a", "aac_adtstoasc"] + cmd[cmd.index("-f") :]
        # For MP4 -> TS, h264_mp4toannexb is more common; fall back cleanly:
        retry_cmd = cmd[: cmd.index("-f")] + ["-bsf:v", "h264_mp4toannexb"] + cmd[cmd.index("-f") :]
        run_cmd(retry_cmd)
    finally:
        if key_info_file and key_info_file.exists():
            key_info_file.unlink()


def rewrite_m3u8_with_drive_ids(m3u8_text: str, id_by_name: dict[str, str]) -> str:
    out_lines: list[str] = []
    for line in m3u8_text.replace("\r\n", "\n").split("\n"):
        t = line.strip()
        if not t:
            out_lines.append(line)
            continue
        if t.startswith("#"):
            if re.match(r"^#EXT-X-(?:KEY|MAP):", t, re.I):
                m = re.search(r'URI="([^"]+)"', t)
                if m:
                    fname = Path(m.group(1)).name
                    fid = id_by_name.get(fname)
                    if fid:
                        ext = Path(fname).suffix.lstrip(".") or "key"
                        line = line.replace(m.group(0), f'URI="gdrive://{fid}.{ext}"')
            out_lines.append(line)
            continue
        fname = Path(t).name
        fid = id_by_name.get(fname)
        if fid:
            ext = Path(fname).suffix.lstrip(".") or "ts"
            out_lines.append(f"gdrive://{fid}.{ext}")
        else:
            out_lines.append(line)
    return "\n".join(out_lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Remux video to HLS and upload to dedicated Google Drive HLS remote.")
    parser.add_argument("input", help="Path to source video (.mp4/.mkv/.ts)")
    parser.add_argument("--slug", required=True, help="Movie slug in CineZero (e.g. ipx-328)")
    parser.add_argument("--remote", default="gdrive_hls:hls", help="rclone remote base path (default: gdrive_hls:hls)")
    parser.add_argument("--mode", choices=["single-file", "segments"], default="single-file", help="HLS layout (default: single-file = 2 files/movie)")
    parser.add_argument("--seg-time", type=int, default=6, help="Target HLS segment duration in seconds (default: 6)")
    parser.add_argument("--encrypt", action="store_true", help="Encrypt HLS segments with AES-128")
    parser.add_argument("--rclone", default=os.environ.get("RCLONE_EXE", DEFAULT_RCLONE))
    parser.add_argument("--ffmpeg", default=os.environ.get("FFMPEG_EXE", DEFAULT_FFMPEG))
    parser.add_argument("--keep-temp", action="store_true", help="Keep local temp HLS directory for inspection")
    args = parser.parse_args()

    input_path = Path(args.input).resolve()
    if not input_path.is_file():
        print(f"ERROR: Input file not found: {input_path}", file=sys.stderr)
        return 1

    rclone = resolve_bin(args.rclone, "rclone")
    ffmpeg = resolve_bin(args.ffmpeg, "ffmpeg")
    slug = re.sub(r"[^a-z0-9-]+", "-", args.slug.strip().lower()).strip("-")
    if not slug:
        print("ERROR: Invalid slug", file=sys.stderr)
        return 1

    remote_dir = f"{args.remote.rstrip('/')}/{slug}"
    tmp_dir = Path(tempfile.mkdtemp(prefix=f"cz_hls_{slug}_"))
    print(f"[1/4] Remuxing {input_path.name} -> HLS ({args.mode}, seg={args.seg_time}s, aes128={args.encrypt})...")
    try:
        build_hls(ffmpeg, input_path, tmp_dir, args.mode, args.seg_time, args.encrypt)
        files = sorted(p for p in tmp_dir.iterdir() if p.is_file())
        print(f"      Generated {len(files)} files in {tmp_dir}")

        print(f"[2/4] Uploading media files to {remote_dir} ...")
        run_cmd([rclone, "mkdir", remote_dir])
        run_cmd([
            rclone, "copy", str(tmp_dir), remote_dir,
            "--transfers", "6",
            "--checkers", "12",
            "--drive-chunk-size", "64M",
            "--retries", "5",
            "--low-level-retries", "10",
        ])

        print("[3/4] Reading Google Drive file IDs and embedding gdrive:// IDs into index.m3u8 ...")
        ls_proc = run_cmd([rclone, "lsjson", "--files-only", remote_dir])
        entries = json.loads(ls_proc.stdout or "[]")
        id_by_name = {e["Name"]: e["ID"] for e in entries if e.get("Name") and e.get("ID")}
        if "index.m3u8" not in id_by_name:
            raise RuntimeError("index.m3u8 not found on remote after upload")

        m3u8_path = tmp_dir / "index.m3u8"
        rewritten = rewrite_m3u8_with_drive_ids(m3u8_path.read_text(encoding="utf-8"), id_by_name)
        m3u8_path.write_text(rewritten, encoding="utf-8")

        run_cmd([
            rclone, "copyto", str(m3u8_path), f"{remote_dir}/index.m3u8",
            "--ignore-times",
            "--metadata",
            "--metadata-set", "content-type=text/plain",
            "--no-traverse",
            "--retries", "5",
        ])

        m3u8_id = id_by_name["index.m3u8"]
        hls_ref = f"drive-hls://{m3u8_id}"
        print("[4/4] Done!")
        print(f"      hls_url : {hls_ref}")
        print(f"      D1 SQL  : wrangler d1 execute cinezero-db --remote --command \"UPDATE movies SET hls_url='{hls_ref}' WHERE slug='{slug}';\"")
        return 0
    finally:
        if not args.keep_temp:
            shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
