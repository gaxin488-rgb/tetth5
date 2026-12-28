# Thêm tài khoản Google Drive mới lưu thuần HLS (`.m3u8`)

Acc Google Drive cũ (`DRIVE_SERVICE_*`) vẫn giữ nguyên cho luồng MP4 (`#1`). Acc Google Drive mới dành riêng cho HLS (`.m3u8` + `.ts`) chạy ở Server **`#3 HLS`** qua `/api/native-hls/<slug>/index.m3u8`.

## 1. Cấu hình quyền đọc cho Acc Google Drive HLS mới

Chọn **1 trong 2 cách**:

- **Cách nhanh nhất (không cần thêm secret trên Cloudflare):**
  - Trên acc Google Drive mới, tạo thư mục `hls` rồi **Share quyền Viewer** cho Service Account cũ (`cinezero-drive-reader@khoiii.iam.gserviceaccount.com`). Worker tự dùng lại `DRIVE_SERVICE_EMAIL` / `DRIVE_SERVICE_PK`.
- **Cách tách hẳn Service Account riêng cho acc HLS mới:**
  - Tạo Service Account mới trên Google Cloud → Share thư mục `hls` trên acc Drive mới cho email SA mới (Viewer).
  - Đặt 2 secret trên Cloudflare Worker:
    ```powershell
    npx wrangler secret put HLS_DRIVE_SERVICE_EMAIL
    npx wrangler secret put HLS_DRIVE_SERVICE_PK
    ```

## 2. Cập nhật D1 & Deploy Worker

```powershell
cd D:\web\tetth5
npx wrangler d1 execute cinezero-db --remote --file=./migrations/0013_hls_drive.sql
npx wrangler deploy
```

## 3. Tạo remote `rclone` cho acc Drive mới & upload phim HLS

```powershell
# 1. Tạo remote mới tên gdrive_hls (đăng nhập bằng acc Google Drive HLS mới)
C:\Users\Admin\AppData\Local\Programs\rclone\rclone.exe config create gdrive_hls drive

# 2. Remux MP4 -> HLS (2 file: index.m3u8 + stream.ts Byte-Range) và upload
C:\Python314\python.exe scripts\upload-hls-drive.py "D:\path\to\movie.mp4" --slug ipx-328 --remote gdrive_hls:hls --mode single-file

# Hoặc cắt thành nhiều mảnh .ts 6 giây (tùy chọn thêm --encrypt để bật AES-128):
C:\Python314\python.exe scripts\upload-hls-drive.py "D:\path\to\movie.mp4" --slug ipx-328 --remote gdrive_hls:hls --mode segments
```

Script chạy xong sẽ in ra `drive-hls://<M3U8_FILE_ID>` — dán thẳng vào ô **Server 3 — Google Drive HLS (`hls_url`)** trong trang Admin hoặc chạy câu lệnh `wrangler d1 execute` mà script in ra.
