"""Local Nile Monitor server. Run one process to own the scan queue."""
import asyncio
import io
import json
import os
import sqlite3
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import asynccontextmanager, closing
from importlib.util import find_spec
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent

# Direct launches from an editor or system Python may miss the project packages.
if __name__ == "__main__" and sys.version_info < (3, 10):
    sys.exit("Nile Monitor requires Python 3.10 or newer.")

if __name__ == "__main__" and os.name == "posix" and Path(sys.prefix).resolve() != ROOT / ".venv":
    dependencies = ("uvicorn", "fastapi", "websockets", "openpyxl", "requests", "feedparser")
    if any(find_spec(name) is None for name in dependencies):
        os.execvp("bash", ["bash", str(ROOT / "start.sh"), *sys.argv[1:]])

import uvicorn
from fastapi import FastAPI, HTTPException, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from starlette.middleware.trustedhost import TrustedHostMiddleware

import check_feeds
import filter as rules
import main

FEEDS = ROOT / "rss_feeds.json"
PREFS = ROOT / "monitor.json"
DB = ROOT / "news.sqlite3"
EXPORT = ROOT / "related_articles.json"
lock = threading.RLock()
stop = threading.Event()
state = dict(active=False, done=0, total=0, entries=0, failed=[], message="Ready",
             started=0, revision=0, next=0)


def read(path):
    return json.loads(path.read_text(encoding="utf8"))


def settings():
    return read(PREFS) if PREFS.exists() else dict(workers=12, minutes=0, groups=[])


def schedule():
    minutes = settings()["minutes"]
    state["next"] = time.time() + minutes * 60 if minutes else 0


async def timer():
    while True:
        await asyncio.sleep(2)
        with lock:
            if state["next"] and time.time() >= state["next"] and not state["active"]:
                try:
                    start(dict(groups=settings()["groups"]))
                except Exception as exc:
                    state["message"] = str(exc)
                    schedule()


@asynccontextmanager
async def lifespan(app):
    schedule()
    task = asyncio.create_task(timer())
    yield
    task.cancel()
    stop.set()


app = FastAPI(lifespan=lifespan)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])


@app.middleware("http")
async def local(request: Request, call_next):
    origin = request.headers.get("origin")
    if origin and origin != "http://" + request.headers["host"]:
        return Response(status_code=403)
    if request.method == "POST" and request.headers.get("content-type") != "application/json":
        return Response(status_code=415)
    return await call_next(request)


@app.websocket("/live")
async def live(ws: WebSocket):
    if ws.headers.get("origin") != "http://" + ws.headers["host"]:
        return await ws.close()
    await ws.accept()
    try:
        while True:
            with lock:
                snapshot = dict(state, failed=list(state["failed"]))
            await ws.send_json(snapshot)
            await asyncio.sleep(1)
    except WebSocketDisconnect:
        pass


@app.get("/api/config")
def config():
    with lock:
        return dict(feeds=read(FEEDS), keywords=rules.load_keywords(rules.KEYWORDS_FILE),
                    exclusions=read(rules.EXCLUDED_FILE), settings=settings())


def require(condition, detail):
    if not condition:
        raise HTTPException(400, detail)


@app.post("/api/config/{section}")
def update(section: str, data: dict):
    with lock:
        if section == "google-news":
            exclude = data.get("exclude_google_news")
            require(type(exclude) is bool, "Invalid Google News filter")
            main.write_json(PREFS, dict(settings(), exclude_google_news=exclude))
            state["revision"] += 1
        elif section == "settings":
            require(type(data.get("workers")) is int and 1 <= data["workers"] <= 48
                    and type(data.get("minutes")) is int and 0 <= data["minutes"] <= 10080
                    and isinstance(data.get("groups"), list)
                    and all(isinstance(g, str) for g in data["groups"]), "Invalid schedule")
            # Keep the independent filter when saving a schedule from another tab.
            previous = settings()
            if "exclude_google_news" in previous:
                data["exclude_google_news"] = previous["exclude_google_news"]
            else:
                data.pop("exclude_google_news", None)
            main.write_json(PREFS, data)
            schedule()
        elif section == "rules":
            terms, exclusions = data.get("keywords"), data.get("exclusions")
            require(terms and isinstance(exclusions, dict) and all(
                isinstance(group, list) and all(isinstance(k, str) and k.strip() for k in group)
                for group in [terms, *exclusions.values()]), "Check keyword lists")
            main.write_json(rules.KEYWORDS_FILE, dict(read(rules.KEYWORDS_FILE), keywords=terms))
            main.write_json(rules.EXCLUDED_FILE, exclusions)
            state["revision"] += 1
        elif section == "feed":
            feeds = read(FEEDS)
            old, feed = data.get("old"), data.get("feed")
            index = len(feeds)
            if old:
                index = next((i for i, f in enumerate(feeds) if f["url"] == old), -1)
                require(index >= 0, "Source changed. Reload the page.")
                feeds.pop(index)
            if feed is not None:
                require(isinstance(feed, dict) and isinstance(feed.get("source"), str)
                        and isinstance(feed.get("url"), str)
                        and isinstance(feed.get("group", ""), str)
                        and isinstance(feed.get("enabled", True), bool)
                        and isinstance(feed.get("tags", []), list)
                        and all(isinstance(t, str) for t in feed.get("tags", [])), "Invalid feed")
                try:
                    url = urlsplit(feed["url"])
                    valid = url.scheme in ("http", "https") and url.hostname and not url.username
                except (ValueError, KeyError, TypeError):
                    valid = False
                require(valid and feed.get("source", "").strip(), "Enter a name and HTTP(S) URL")
                require(not any(f["url"] == feed["url"] for f in feeds), "URL already exists")
                feeds.insert(index, feed)
            main.write_json(FEEDS, feeds)
            state["revision"] += 1
        else:
            raise HTTPException(404)
        return config()


@app.post("/api/test")
def test(data: dict):
    require(any(f["url"] == data.get("url") for f in read(FEEDS)), "Unknown feed")
    return check_feeds.check(data["url"])


def connect():
    db = sqlite3.connect(DB, timeout=15)
    db.row_factory = sqlite3.Row
    return db


@app.post("/api/bookmark")
def bookmark(data: dict):
    with closing(connect()) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS bookmarks (id TEXT PRIMARY KEY)")
        query = "INSERT OR IGNORE INTO bookmarks VALUES (?)" if data["saved"] else "DELETE FROM bookmarks WHERE id=?"
        db.execute(query, (data["id"],))
    with lock:
        state["revision"] += 1


@app.get("/api/articles")
def articles():
    exclusions = rules.load_exclusions()
    exclude_google = settings().get("exclude_google_news", False)
    disabled = {f["url"] for f in read(FEEDS) if not main.eligible_feed(f)}
    records = {}
    saved = set()

    def add(row, key):
        # Filter before deduplication so a direct copy of the same story survives.
        if exclude_google and main.is_google_news(row["feed_url"] or row["Link"]):
            return
        if (row["feed_url"] in disabled or row["source_group"] == "EG"
                or main.is_egyptian_url(row["Link"]) or main.is_egyptian_url(row["feed_url"])
                or rules.is_excluded(row, exclusions)):
            return
        date = rules.publication_time(row["Published"])
        records[key] = dict(id=key, title=row["Title"], summary=row["Summary"],
                            link=row["Link"], source=row["source"], group=row["source_group"],
                            language=row["language"], keywords=row["matched_keywords"],
                            seen=row["collected_at"], date=date.isoformat() if date else "",
                            saved=key in saved)

    with closing(connect()) as db:
        tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if "bookmarks" in tables:
            saved = {r[0] for r in db.execute("SELECT id FROM bookmarks")}
        if EXPORT.exists():
            for row in read(EXPORT):
                row = {"source": "Unknown", "source_group": "", "feed_url": "",
                       "guid": "", "language": "", "collected_at": "", "matched_keywords": [],
                       "Title": "", "Summary": "", "Published": "", "Link": "", **row}
                add(row, row["Link"] or row["feed_url"] + main.article_key(row))
        if "articles" in tables:
            for r in db.execute("SELECT * FROM articles WHERE matched_keywords != '[]' ORDER BY last_seen"):
                key = r["link"] or r["feed_url"] + r["article_key"]
                add(dict(r, Title=rules.visible_text(r["title"]), Summary=rules.visible_text(r["summary"]),
                         Link=r["link"], Published=r["published"], collected_at=r["last_seen"],
                         matched_keywords=json.loads(r["matched_keywords"])), key)
    return list(records.values())


@app.post("/api/excel")
def excel(data: dict):
    ids = set(data["ids"])
    book = Workbook()
    sheet = book.active
    sheet.append(["Title", "Publisher", "Group", "Language", "Published", "URL", "Keywords", "Summary"])
    for row in articles():
        if row["id"] in ids:
            values = [row[k] for k in ("title", "source", "group", "language", "date", "link")]
            sheet.append([ILLEGAL_CHARACTERS_RE.sub("", v or "") for v in
                          [*values, ", ".join(row["keywords"]), row["summary"]]])
            for cell in sheet[sheet.max_row]:
                cell.data_type = "s"
    output = io.BytesIO()
    book.save(output)
    return Response(output.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")


def collect(feeds, workers, keywords, exclusions):
    message = "Scan complete"
    try:
        with closing(connect()) as db, ThreadPoolExecutor(max_workers=workers) as pool:
            pending = {pool.submit(main.fetch_feed, f, report_errors=True): f for f in feeds}
            for future in as_completed(pending):
                if stop.is_set():
                    for job in pending:
                        job.cancel()
                    message = "Stopped"
                    break
                try:
                    rows = future.result()
                except Exception:
                    with lock:
                        state["failed"].append(pending[future]["url"])
                    rows = []
                matches = main.save_articles(db, rows, keywords, exclusions) if rows else []
                with lock:
                    state["done"] += 1
                    state["entries"] += len(rows)
                    if matches:
                        state["revision"] += 1
    except Exception as error:
        message = f"Scan error: {error}"
    finally:
        with lock:
            state.update(active=False, message=message)
            state["revision"] += 1
            schedule()


@app.post("/api/start")
def start(data: dict):
    with lock:
        require(not state["active"], "Scan already running")
        groups = set(data.get("groups", []))
        prefs = settings()
        exclude_google = prefs.get("exclude_google_news", False)
        feeds = [f for f in read(FEEDS) if main.eligible_feed(f)
                 and not (exclude_google and main.is_google_news(f["url"]))
                 and (not groups or groups.intersection([f.get("group"), *f.get("tags", [])]))
                 and (not data.get("retry") or f["url"] in state["failed"])]
        require(feeds, "No eligible feeds remain with Google News excluded" if exclude_google
                else "No eligible feeds selected")
        args = (feeds, prefs["workers"], rules.prepare_keywords(rules.load_keywords(rules.KEYWORDS_FILE)), rules.load_exclusions())
        stop.clear()
        state.update(active=True, done=0, total=len(feeds), started=time.time(),
                     failed=[], entries=0, message="Scanning", next=0)
        threading.Thread(target=collect, args=args, daemon=True).start()
        return dict(state)


@app.post("/api/stop")
def cancel():
    with lock:
        if state["active"]:
            state["message"] = "Stopping"
            stop.set()


app.mount("/", StaticFiles(directory=ROOT / "frontend/dist", html=True, check_dir=False))

if __name__ == "__main__":
    if not (ROOT / "frontend/dist/index.html").is_file():
        sys.exit("Dashboard missing. Restore frontend/dist or run npm ci and npm run build in frontend.")
    if sys.argv[1:] == ["--check"]:
        print(f"Dashboard dependencies loaded with {sys.executable} (uvicorn {uvicorn.__version__})")
        sys.exit(0)
    print("Open http://127.0.0.1:8765 in your browser. Press Ctrl+C to stop.")
    uvicorn.run(app, host="127.0.0.1", port=8765)
