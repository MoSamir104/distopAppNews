"""Dashboard tests run offline against a disposable archive and catalog."""
import asyncio
import io
import json
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from openpyxl import load_workbook

import start
from test_news import FEEDS, RSS


class DashboardTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        for name in ("DB", "EXPORT", "FEEDS", "PREFS"):
            override = patch.object(start, name, root / name)
            override.start()
            self.addCleanup(override.stop)
        original = dict(start.state)
        self.addCleanup(start.state.update, original)
        start.main.write_json(start.FEEDS, FEEDS)

    def scan(self, request):
        start.start(request)
        deadline = time.monotonic() + 4
        while start.state["active"] and time.monotonic() < deadline:
            time.sleep(.01)
        self.assertEqual(start.state["message"], "Scan complete")

    @patch("main.requests.get")
    def test_scan_retry_and_export(self, get):
        response = Mock(content=RSS, url=FEEDS[0]["url"])
        get.side_effect = [response, TimeoutError(), response]
        self.scan({"groups": ["UK"]})
        self.assertEqual(start.state["done"], 2)
        self.assertEqual(len(start.state["failed"]), 1)
        self.scan({"retry": True})
        self.assertEqual(start.state["total"], 1)
        self.assertEqual(start.state["failed"], [])
        self.assertFalse(start.EXPORT.exists())
        article, = start.articles()
        self.assertEqual(article["title"], "Egyptian news")
        start.bookmark({"id": article["id"], "saved": True})
        self.assertTrue(start.articles()[0]["saved"])
        book = load_workbook(io.BytesIO(start.excel({"ids": [article["id"]]}).body))
        self.assertEqual(book.active["A2"].value, article["title"])

    def test_filter_archive_without_erasing_history(self):
        rows = [dict(Title="Egypt trade", Link="https://example.com/news", feed_url=FEEDS[0]["url"]),
                dict(Title="Egypt trade", Link="https://www.egypttoday.com/news")]
        start.main.write_json(start.EXPORT, rows)
        self.assertEqual(len(start.articles()), 1)
        start.update("feed", dict(old=FEEDS[0]["url"], feed=dict(FEEDS[0], enabled=False)))
        self.assertEqual(start.articles(), [])
        self.assertEqual(start.read(start.EXPORT), rows)

    @patch("main.requests.get")
    def test_google_news_filter(self, get):
        google = dict(group="US", source="Regional headlines", url="https://news.google.com/rss")
        direct = dict(group="US", source="Google News analysis", url="https://cloud.google.com/feed")
        start.main.write_json(start.FEEDS, [google, direct])
        rows = [dict(Title="Egypt trade", Link="https://example.com/trade",
                     source=f["source"], feed_url=f["url"]) for f in (direct, google)]
        rows.append(dict(Title="Egypt economy", Link="https://news.google.com/read/test",
                         feed_url=google["url"]))
        start.main.write_json(start.EXPORT, rows)
        self.assertEqual(len(start.articles()), 2)
        start.update("google-news", dict(exclude_google_news=True))
        start.update("settings", dict(workers=2, minutes=0, groups=["US"]))
        self.assertTrue(start.settings()["exclude_google_news"])
        article, = start.articles()
        self.assertEqual(article["source"], direct["source"])
        get.return_value = Mock(content=RSS, url=direct["url"])
        self.scan({"groups": ["US"]})
        self.assertEqual(get.call_count, 1)
        self.assertEqual(get.call_args.args[0], direct["url"])
        start.update("google-news", dict(exclude_google_news=False))
        self.assertIn(rows[-1]["Link"], {a["link"] for a in start.articles()})
        self.assertEqual(start.read(start.EXPORT), rows)

    def test_google_news_toggle_http_and_export(self):
        google = "https://news.google.com/rss/search?q=Egypt"
        direct = "https://example.org/rss"
        start.main.write_json(start.FEEDS, [
            dict(group="SEARCH", source="Topic", url=google),
            dict(group="GB", source="Publisher", url=direct),
        ])
        rows = [dict(Title="Egypt trade", Link=f"https://example.org/{i}", feed_url=url)
                for i, url in enumerate([direct, google])]
        start.main.write_json(start.EXPORT, rows)
        ids = [row["Link"] for row in rows]
        for exclude in (True, False):
            self.request("/api/config/google-news", dict(exclude_google_news=exclude))
            prefs = json.loads(self.request("/api/config"))["settings"]
            self.assertIs(prefs["exclude_google_news"], exclude)
            visible = json.loads(self.request("/api/articles"))
            expected = ids[:1] if exclude else ids
            self.assertCountEqual([row["link"] for row in visible], expected)
            # A stale list of selected IDs must still respect the current filter.
            export = self.request("/api/excel", dict(ids=ids))
            sheet = load_workbook(io.BytesIO(export)).active
            self.assertCountEqual([cell.value for cell in sheet["F"][1:]], expected)
            if exclude:
                self.request("/api/start", dict(groups=["SEARCH"]), 400)
        self.assertEqual(start.read(start.EXPORT), rows)

    def test_settings_and_feed_controls(self):
        prefs = dict(minutes=5, workers=3, groups=["UK"])
        start.update("settings", prefs)
        self.assertGreater(start.state["next"], time.time())
        for f in FEEDS:
            start.update("feed", dict(old=f["url"], feed=dict(f, enabled=False)))
        self.assertEqual(start.config()["settings"], prefs)
        with self.assertRaises(start.HTTPException):
            start.start({})
        with self.assertRaises(start.HTTPException):
            start.update("feed", {"feed": FEEDS[0]})

    def request(self, path, data=None, expected=200, origin="http://127.0.0.1:8765"):
        """Run the actual ASGI stack without opening a listening socket."""
        async def run():
            messages = []
            body = json.dumps(data).encode() if data is not None else b""
            delivered = False

            async def receive():
                nonlocal delivered
                if delivered:
                    await asyncio.Event().wait()
                delivered = True
                return {"type": "http.request", "body": body}

            async def send(message):
                messages.append(message)

            scope = dict(type="http", asgi={"version": "3.0", "spec_version": "2.4"},
                         http_version="1.1", method="POST" if data is not None else "GET",
                         scheme="http", path=path, query_string=b"",
                         headers=[(b"host", b"127.0.0.1:8765"), (b"origin", origin.encode()),
                                  (b"content-type", b"application/json")])
            task = asyncio.create_task(start.app(scope, receive, send))
            for _ in range(300):
                if task.done():
                    break
                await asyncio.sleep(.01)
            self.assertTrue(task.done(), path)
            await task
            self.assertEqual(messages[0]["status"], expected, path)
            return b"".join(m.get("body", b"") for m in messages)

        return asyncio.run(run())

    def test_http(self):
        self.assertIn(b"Nile Monitor", self.request("/"))
        self.assertEqual(json.loads(self.request("/api/config"))["feeds"], FEEDS)
        self.assertEqual(json.loads(self.request("/api/articles")), [])
        self.request("/api/config", expected=403, origin="https://other.example")
        self.request("/api/config/settings", dict(workers=0, minutes=5, groups=[]), 400)
        self.request("/api/config/google-news", dict(exclude_google_news="false"), 400)
        self.assertFalse(start.PREFS.exists())

    @patch("check_feeds.check", return_value="working")
    def test_source_management(self, check):
        path = "/api/config/feed"
        feed = dict(source="Temporary", group="US", url="https://qa.example/rss", tags=["FOCUS"])
        self.request(path, dict(feed=feed))
        self.request(path, dict(feed=feed), 400)
        self.assertEqual(start.read(start.FEEDS), FEEDS + [feed])
        self.assertEqual(json.loads(self.request("/api/test", dict(url=feed["url"]))), "working")
        check.assert_called_once_with(feed["url"])
        self.request(path, dict(old=feed["url"], feed=dict(feed, source="Updated", enabled=False)))
        modified = start.read(start.FEEDS)[-1]
        self.assertEqual(modified["source"], "Updated")
        self.assertFalse(start.main.eligible_feed(modified))
        self.request(path, dict(old=feed["url"], feed=feed))
        self.assertTrue(start.main.eligible_feed(start.read(start.FEEDS)[-1]))
        self.request(path, dict(old=feed["url"]))
        self.assertEqual(start.read(start.FEEDS), FEEDS)
        self.request("/api/test", dict(url=feed["url"]), 400)

    def test_keyword_management(self):
        root = start.FEEDS.parent
        with patch.object(start.rules, "KEYWORDS_FILE", root / "terms.json"), \
                patch.object(start.rules, "EXCLUDED_FILE", root / "excluded.json"):
            start.main.write_json(start.rules.KEYWORDS_FILE, dict(country="Egypt", keywords=["Egypt"]))
            rules = dict(keywords=["Egypt", "مصر"], exclusions={"custom": ["tennis"]})
            self.request("/api/config/rules", rules)
            self.request("/api/config/rules", dict(rules, keywords=[]), 400)
            self.assertEqual(start.config()["keywords"], rules["keywords"])
            self.assertEqual(start.config()["exclusions"], rules["exclusions"])
            self.assertEqual(start.read(start.rules.KEYWORDS_FILE)["country"], "Egypt")
            start.main.write_json(start.EXPORT, [dict(Title="Egypt tennis"), dict(Title="مصر")])
            self.assertEqual([a["title"] for a in start.articles()], ["مصر"])

    def test_bookmark_and_filtered_excel(self):
        rows = [dict(Title="=1+1", Link="https://a.example/"),
                dict(Title="مصر", Link="https://b.example/")]
        start.main.write_json(start.EXPORT, rows)
        key = rows[0]["Link"]
        for value in (True, True, False):
            self.request("/api/bookmark", dict(id=key, saved=value))
            self.assertEqual(start.articles()[0]["saved"], value)
        book = load_workbook(io.BytesIO(self.request("/api/excel", dict(ids=[key]))))
        self.assertEqual(book.active.max_row, 2)
        self.assertEqual(book.active["A2"].value, "=1+1")
        self.assertEqual(book.active["A2"].data_type, "s")

    def test_concurrent_scan_and_stop(self):
        from threading import Event
        entered, release = Event(), Event()

        def delayed(*args, **kwargs):
            entered.set()
            release.wait(4)
            return []

        with patch("main.fetch_feed", side_effect=delayed):
            try:
                self.request("/api/start", dict(groups=["UK"]))
                self.assertTrue(entered.wait(1))
                self.request("/api/start", {}, 400)
                self.request("/api/stop", {})
                self.assertEqual(start.state["message"], "Stopping")
            finally:
                release.set()
                deadline = time.monotonic() + 3
                while start.state["active"] and time.monotonic() < deadline:
                    time.sleep(.01)
                start.stop.clear()
        self.assertEqual(start.state["message"], "Stopped")
        self.assertEqual(start.state["done"], 0)

    def test_scheduled_scan(self):
        start.update("settings", dict(workers=1, minutes=5, groups=["UK"]))
        start.state["next"] = time.time() - 1

        async def run():
            with patch("start.asyncio.sleep", side_effect=[None, asyncio.CancelledError]):
                with self.assertRaises(asyncio.CancelledError):
                    await start.timer()

        with patch("main.fetch_feed", return_value=[]) as fetch:
            asyncio.run(run())
            deadline = time.monotonic() + 3
            while start.state["active"] and time.monotonic() < deadline:
                time.sleep(.01)
            self.assertEqual(fetch.call_count, len(FEEDS))
            self.assertGreater(start.state["next"], time.time())

    def test_websocket_status(self):
        async def run(origin):
            sent = []

            async def receive():
                return {"type": "websocket.connect"}

            async def send(message):
                sent.append(message)
                if message["type"] == "websocket.send":
                    raise start.WebSocketDisconnect()

            await start.app(dict(type="websocket", scheme="ws", path="/live", query_string=b"",
                                 headers=[(b"host", b"localhost:8765"), (b"origin", origin)]),
                            receive, send)
            return sent

        accepted, snapshot = asyncio.run(run(b"http://localhost:8765"))
        self.assertEqual(accepted["type"], "websocket.accept")
        self.assertEqual(json.loads(snapshot["text"]), start.state)
        denied, = asyncio.run(run(b"https://other.example"))
        self.assertEqual(denied["type"], "websocket.close")
