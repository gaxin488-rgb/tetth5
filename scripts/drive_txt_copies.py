"""One-shot Drive-only subtitle-to-TXT mirror. No repository or source mutations."""
import concurrent.futures as cf
import hashlib, json, os, random, re, sys, threading, time, uuid
from collections import Counter, defaultdict
import requests

ROOT = "1BM7KFeV_FiPlGG8KyYK9fOPmYGXroFxi"
API = "https://www.googleapis.com/drive/v3"
UPLOAD = "https://www.googleapis.com/upload/drive/v3/files"
FIELDS = "id,name,mimeType,size,md5Checksum,sha256Checksum,parents"
FOLDER = "application/vnd.google-apps.folder"
SUFFIX = (".vi.vtt", ".ja.srt")
MAX_BYTES = 10 * 1024 * 1024
WORKERS = 10
TOKEN_LOCK = threading.Lock()
LOCAL = threading.local()
TOKEN = ""
EXPIRY = 0

class ApiError(Exception):
    def __init__(self, label):
        self.label = label
        super().__init__(label)

def session():
    if not hasattr(LOCAL, "session"):
        LOCAL.session = requests.Session()
    return LOCAL.session

def token(force=False):
    global TOKEN, EXPIRY
    with TOKEN_LOCK:
        if TOKEN and not force and time.monotonic() < EXPIRY:
            return TOKEN
        raw = os.environ.get("GDRIVE_OAUTH_JSON")
        if not raw:
            raise ApiError("missing_oauth")
        info = json.loads(raw)
        r = requests.post("https://oauth2.googleapis.com/token", data={
            "client_id": info["client_id"], "client_secret": info["client_secret"],
            "refresh_token": info["refresh_token"], "grant_type": "refresh_token",
        }, timeout=30)
        if r.status_code != 200:
            raise ApiError("oauth_http_" + str(r.status_code))
        j = r.json()
        TOKEN = j["access_token"]
        EXPIRY = time.monotonic() + int(j.get("expires_in", 3600)) - 90
        return TOKEN

def call(method, url, *, allow_conflict=False, **kwargs):
    supplied_headers = kwargs.pop("headers", {})
    for a in range(7):
        try:
            hdr = {"Authorization": "Bearer " + token(), **supplied_headers}
            r = session().request(method, url, headers=hdr, timeout=(10, 60), **kwargs)
        except requests.RequestException:
            if a == 6:
                raise ApiError("network")
            time.sleep(min(30, 2**a) + random.random())
            continue
        if r.ok or (allow_conflict and r.status_code == 409):
            return r
        if r.status_code == 401 and a == 0:
            token(force=True)
            continue
        reasons = []
        try:
            reasons = [e.get("reason", "") for e in r.json().get("error", {}).get("errors", [])]
        except Exception:
            pass
        limited = r.status_code in (429, 500, 502, 503, 504) or (
            r.status_code == 403 and any(x in ("rateLimitExceeded","userRateLimitExceeded") for x in reasons)
        )
        if not limited or a == 6:
            raise ApiError("http_" + str(r.status_code))
        try:
            delay = float(r.headers.get("Retry-After", "0"))
        except ValueError:
            delay = 0
        time.sleep(max(delay, min(60, 2**a)) + random.random())
    raise ApiError("retry_exhausted")

def list_files(q):
    p = {"q": q, "fields": "nextPageToken,incompleteSearch,files("+FIELDS+")",
         "pageSize": 1000, "supportsAllDrives": "true", "includeItemsFromAllDrives": "true"}
    result = []
    while True:
        j = call("GET", API + "/files", params=p).json()
        if j.get("incompleteSearch"):
            raise ApiError("incomplete_search")
        result += j.get("files", [])
        if not j.get("nextPageToken"):
            return result
        p["pageToken"] = j["nextPageToken"]

def list_children(ids, folders_only=False):
    groups = [ids[i:i+25] for i in range(0, len(ids), 25)]
    def one(group):
        q = "trashed=false and (" + " or ".join("'"+i+"' in parents" for i in group) + ")"
        if folders_only:
            q += " and mimeType='" + FOLDER + "'"
        return list_files(q)
    result = []
    with cf.ThreadPoolExecutor(max_workers=WORKERS) as ex:
        for part in ex.map(one, groups):
            result.extend(part)
    return result

def match_bytes(meta, sha, md5, size):
    if str(meta.get("size", "")) != str(size):
        return False
    if meta.get("sha256Checksum"):
        return meta["sha256Checksum"].lower() == sha
    if meta.get("md5Checksum"):
        return meta["md5Checksum"].lower() == md5
    return False

def verified_equal(src, dst, parent):
    if dst.get("mimeType") != "text/plain" or parent not in dst.get("parents", []):
        return False
    if src.get("size") != dst.get("size"):
        return False
    if src.get("sha256Checksum") and dst.get("sha256Checksum"):
        return src["sha256Checksum"] == dst["sha256Checksum"]
    return bool(src.get("md5Checksum") and src.get("md5Checksum") == dst.get("md5Checksum"))

def download(src):
    if int(src.get("size") or 0) > MAX_BYTES:
        raise ApiError("oversize")
    r = call("GET", API + "/files/" + src["id"], params={"alt":"media","supportsAllDrives":"true"})
    b = r.content
    if not b or len(b) > MAX_BYTES:
        raise ApiError("empty_or_large")
    try:
        b.decode("utf-8-sig", errors="strict")
    except UnicodeDecodeError:
        raise ApiError("not_utf8")
    sha = hashlib.sha256(b).hexdigest()
    md5 = hashlib.md5(b).hexdigest()
    if src.get("sha256Checksum") or src.get("md5Checksum"):
        if not match_bytes(src, sha, md5, len(b)):
            raise ApiError("source_changed")
    elif str(src.get("size","")) != str(len(b)):
        raise ApiError("source_changed")
    return b,sha,md5

def metadata(fid):
    return call("GET", API + "/files/" + fid, params={"fields":FIELDS,"supportsAllDrives":"true"}).json()

def make_copy(src, parent, file_id):
    # Fixed preallocated Drive ID makes repeated create requests idempotent.
    fresh = metadata(src["id"])
    if fresh.get("name") != src["name"] or parent not in fresh.get("parents", []):
        raise ApiError("source_moved")
    for k in ("sha256Checksum","md5Checksum","size"):
        if fresh.get(k) != src.get(k):
            raise ApiError("source_changed")
    b, sha, md5 = download(fresh)
    name = fresh["name"] + ".txt"
    escaped = name.replace("\\","\\\\").replace("'","\\'")
    found = list_files("trashed=false and '"+parent+"' in parents and name='"+escaped+"'")
    if found:
        return "existing_verified" if len(found)==1 and verified_equal(fresh,found[0],parent) else "conflict"
    meta = {"id": file_id, "name":name, "mimeType":"text/plain", "parents":[parent]}
    boundary = "drive_txt_" + uuid.uuid4().hex
    body = (("--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n").encode()
          + json.dumps(meta,ensure_ascii=False).encode("utf-8")
          + ("\r\n--"+boundary+"\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n").encode()
          + b + ("\r\n--"+boundary+"--\r\n").encode())
    response = call("POST", UPLOAD, allow_conflict=True,
        params={"uploadType":"multipart","fields":FIELDS,"supportsAllDrives":"true"},
        headers={"Content-Type":"multipart/related; boundary="+boundary}, data=body)
    dst = metadata(file_id) if response.status_code == 409 else response.json()
    if not dst.get("sha256Checksum") and not dst.get("md5Checksum"):
        dst = metadata(file_id)
    if (dst.get("id") == file_id and dst.get("name") == name and dst.get("mimeType") == "text/plain"
        and parent in dst.get("parents",[]) and match_bytes(dst,sha,md5,len(b))):
        return "created_verified"
    raise ApiError("verify_failed")

def allocate(n):
    out = []
    while n:
        k = min(n, 1000)
        j = call("GET", API + "/files/generateIds", params={"count":k, "space":"drive","type":"files"}).json()
        ids = j.get("ids", [])
        if len(ids) != k:
            raise ApiError("id_allocation")
        out.extend(ids)
        n -= k
    return out

def main():
    token()
    actors = [x["id"] for x in list_children([ROOT], True)]
    movies = [x["id"] for x in list_children(actors, True)]
    parents = sorted(set([ROOT] + actors + movies))
    files = list_children(parents)
    by_parent_name = defaultdict(list)
    by_parent = defaultdict(list)
    parentset = set(parents)
    for f in files:
        for p in set(f.get("parents", [])) & parentset:
            by_parent_name[(p, f["name"])].append(f)
            if f.get("mimeType") != FOLDER and f["name"].lower().endswith(SUFFIX):
                by_parent[(p,f["name"])].append(f)
    count = Counter()
    pending = []
    for (p,name), sources in by_parent.items():
        count["sources"] += len(sources)
        count["vtt" if name.lower().endswith(".vi.vtt") else "srt"] += len(sources)
        if len(sources) != 1:
            count["duplicate_source"] += len(sources)
            continue
        src = sources[0]
        found = by_parent_name.get((p,name+".txt"), [])
        if found:
            count["existing_verified" if len(found)==1 and verified_equal(src,found[0],p) else "conflict"] += 1
        else:
            pending.append((src,p))
    print("DISCOVERY", json.dumps({"actor_folders":len(actors),"movie_folders":len(movies),"pending":len(pending),**count},sort_keys=True),flush=True)
    # Prioritize each language alternately, and binary files before text/plain.
    pending.sort(key=lambda v:(v[0].get("mimeType")=="text/plain",v[0]["name"].lower()))
    vtt = [x for x in pending if x[0]["name"].lower().endswith(".vi.vtt")]
    srt = [x for x in pending if x[0]["name"].lower().endswith(".ja.srt")]
    ordered = []
    for i in range(max(len(vtt),len(srt))):
        if i<len(vtt): ordered.append(vtt[i])
        if i<len(srt): ordered.append(srt[i])
    pending = ordered
    ids = allocate(len(pending))
    jobs = [(src,parent,fid) for (src,parent),fid in zip(pending,ids)]
    def process(job):
        try:
            return make_copy(*job)
        except ApiError as e:
            return "error_"+e.label
        except Exception as e:
            return "error_"+type(e).__name__
    # Smoke-test up to two remaining files before releasing the batch.
    for job in jobs[:2]:
        outcome = process(job)
        count[outcome] += 1
        if outcome.startswith("error_"):
            print("SMOKE_FAILED",json.dumps(count,sort_keys=True),flush=True)
            return 2
    with cf.ThreadPoolExecutor(max_workers=WORKERS) as ex:
        futures = [ex.submit(process,j) for j in jobs[2:]]
        for i,f in enumerate(cf.as_completed(futures),1):
            count[f.result()] += 1
            if i%100==0:
                print("PROGRESS",json.dumps(count,sort_keys=True),flush=True)
    print("FINAL",json.dumps(count,sort_keys=True),flush=True)
    verified = count["created_verified"] + count["existing_verified"]
    return 0 if verified == count["sources"] else 2

if __name__ == "__main__":
    try:
        sys.exit(main())
    except ApiError as e:
        print("FAILED", e.label, flush=True)
        sys.exit(2)
    except Exception as e:
        print("FAILED", type(e).__name__, flush=True)
        sys.exit(2)
