# Nile Monitor

Nile Monitor tracks international coverage of Egypt using RSS and Atom feeds.
Search multilingual headlines and summaries, follow a live scan, bookmark
articles, and export results to CSV, Excel or JSON. The dashboard and command
line collector share a local SQLite archive.

## Quick start

Install **Python 3.10 or newer** with pip, venv and SQLite support. Use a
modern browser and a writable project folder. Internet access is needed to
install packages and fetch feeds. The dashboard is already built, so you can
run it without Node.js, API keys or a separate database server.

Download and **extract** the repository ZIP or clone the repository. Open a
terminal in the folder containing `start.py`. Choose the command for your OS.

| System | Start the dashboard | Check setup only |
| --- | --- | --- |
| Windows PowerShell or Command Prompt | `.\start.cmd` | `.\start.cmd --check` |
| macOS or Linux | `bash start.sh` | `bash start.sh --check` |

The launchers create a local `.venv` and install missing packages from
`requirements.txt`. Keep the terminal open.

1. Open [http://127.0.0.1:8765](http://127.0.0.1:8765). A new archive starts empty.
2. Select **Start scan** and choose **Egypt focus** for a smaller first run.
3. Watch **Live news** or open **Articles** to search and export results.
4. Press **Ctrl+C** in the terminal to stop the server. Saved articles remain on disk.

The dashboard runs on the same computer as the browser and has no login.
Use trusted feeds and keep the server on loopback. GitHub hosts the code.
The Python server must be running to use the dashboard.

## Manual installation and tests

For a specific Python version, create the environment with that interpreter.
Skip the creation step if you already used a launcher.

**Windows PowerShell**

```powershell
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
```

**macOS and Linux**

```sh
python -m venv .venv
source .venv/bin/activate
```

**On any system**, run these commands in the activated environment.

```sh
python -m pip install -r requirements.txt
python -m pip check
python start.py --check
python -m unittest -v
python start.py
```

The tests use simulated feed responses and temporary files. GitHub Actions
runs them on Linux, macOS and Windows with Python 3.10 and 3.13.

### Troubleshooting

- If Windows cannot find `py`, try `python` and check `python --version`.
  If PowerShell blocks activation, run `.\start.cmd` or use
  `.\.venv\Scripts\python.exe` in place of `python` without activating.
- If Ubuntu or Debian reports that venv or ensurepip is missing, install
  `python3-venv` for your interpreter and retry.
- After moving the app to another machine, create a fresh virtual environment.
  A copied environment may still point to the old Python installation.
- If port 8765 is busy, close the previous server before starting another.
- If a scan is empty, check connectivity, selected groups and keywords.
  Individual feeds may time out or have no matching articles.

## Dashboard guide

- **Dashboard** combines existing `related_articles.json` results and SQLite
  matches, grouped by link when available. The timeline ends at the latest
  known publication day in UTC. The four small charts use the same time range.
  Totals and rankings cover visible matches. Country counts use feed groups.
- **Start scan** lets you select country codes and topics, including Egypt focus
  and OSINT. **Live news** shows matching articles from the latest dashboard
  run. Stop cancels pending work once a request returns. In-flight requests
  may take time to finish. Results already saved stay in SQLite. GUI scans
  leave CLI JSON exports intact. Reload after an external CLI run.
- **Exclude Google News** is off by default. Check it on the dashboard or
  in Start scan to hide Google News results across the dashboard and exports
  and skip those feeds in future scans, including scheduled runs and retries.
  This preference saves immediately. An ongoing scan retains its original
  feed list. The Sources catalog and stored articles stay intact. Uncheck
  to restore results. For the CLI, add `--exclude-google-news` to a run.
- **Articles** searches headlines, summaries, publishers and matched keywords.
  Relative filters use publication time, custom dates use UTC. Open an article
  to read its summary or visit the publisher. Bookmarks persist in SQLite.
  Download filtered matches as CSV, JSON or Excel. Dashboard exports use
  the dashboard fields, including bookmark status in JSON.
- **Sources** and **Keywords** edit the project's shared JSON files. Disabled
  sources are skipped by both collectors. Keyword matches are recorded when
  collected. Exclusions are also applied when displaying archived matches.
- **Settings** saves workers, groups and interval to `monitor.json`. Automatic
  scans are off by default. The interval starts at server startup, settings
  save or scan completion. Keep the server running for scheduled scans.

## Command line

Use the activated environment described above. Start with a small group.
See the [collector cheat sheet](CHEAT_SHEET.md) for more examples.

```sh
python main.py --help
python main.py --groups JO --workers 4 --database trial.sqlite3 --output jordan.json
```

Use `--feeds`, `--database` and `--output` to change the default paths. Each feed
in rss_feeds.json needs a source and url. Include a group code for dashboard selection and catalog validation.

- news.sqlite3 stores all collected entries in articles, including nonmatches.
  The key is the feed URL plus article link, falling back to GUID or a hash
  of title, publication date and summary. Repeated observations update the
  latest fields and last_seen while preserving first_seen. Dates from feeds
  retain their original format. Collection timestamps are UTC.
- related_articles.json contains the latest run's matches with visible text.
  For duplicate links the first matching feed wins. A partial run replaces
  the export with available results. Zero collected entries leaves it intact.
- Matching uses egypt_keywords.json and visible titles and summaries.
  Any term from any category in excluded_keywords.json in either field
  removes the entry from both JSON exports. SQLite keeps the raw entry
  and its Egypt keyword matches. Use an empty array to disable a category.
  New keyword rules apply when articles are fetched again. Language comes
  from the entry or feed and may be empty. No full pages are downloaded.

## Working with the expanded feed list

An earlier import added 1,262 HTTPS feeds from
[vandenbroucke/rss-news-list](https://github.com/vandenbroucke/rss-news-list)
using its [CSV catalog](https://raw.githubusercontent.com/vandenbroucke/rss-news-list/master/data/news_list.csv).
The import converted three-letter country codes to two-letter groups, preferred
general and international news, and added up to three feeds per hostname.
Duplicate checks ignored the scheme, leading www and trailing slash.
Several feeds may belong to one publisher. URL structure was checked offline.
Individual feeds may be unavailable, stale or redirect elsewhere.

Select **EUROPE** in the dashboard or use `--groups EUROPE` for the regional
collection. It includes the EU group, national and local sources across
Europe, Türkiye and the South Caucasus, and selected European institutions
and specialist publications. Individual country groups still work. Sources
marked **Video** use YouTube channel feeds and collect entry metadata.
The expansion draws on the CSV above, the
[country feed directory](https://github.com/yavuz/news-feed-list-of-countries),
[EU Council feeds](https://www.consilium.europa.eu/en/about-site/rss/) and
[ECB feeds](https://www.ecb.europa.eu/home/html/rss.en.html).

The catalog targets coverage of Egypt by external publishers. Collection skips
EG feeds, Egyptian .eg domains and known domestic domains in EGYPTIAN_DOMAINS
in main.py. Aggregator entries are checked by link and publisher URL where
available. Hidden or unrecognized origins can still pass. Historical rows
remain in SQLite.

Run a smaller collection while developing. Use separate output paths because
a successful group run replaces the selected JSON export.

```sh
python main.py --groups JO --database trial.sqlite3 --output jordan.json
python main.py --groups JO SA AE --database trial.sqlite3 --output regional.json
```

To add a feed, append an object with group, source and url to the JSON array.
Use an uppercase group code, a descriptive publisher and section name, and
the RSS or Atom URL. JSON does not allow comments or trailing commas.
Run `python -m unittest -v` to check for duplicate URLs and missing fields.

## Code guide

- In main.py, fetch_feed maps publisher fields to article records.
  collect_rss_articles controls concurrency. Change article_key with care
  because changing identifiers can create duplicates in an existing database.
  save_articles handles SQLite updates and selects the JSON results.
- In filter.py, edit keyword_pattern for language-specific matching and
  VisibleText for HTML handling. Add terms in egypt_keywords.json.
- In test_news.py, add positive examples to test_languages and misleading
  matches to test_false_positives. The tests make no external requests.

## Last three days

Each successful collection also writes `related_articles_last_3_days.json`.
It contains the current run's matches published within the previous 72 hours,
newest first. The filter uses publication time, assumes UTC for dates without
a zone and skips missing, invalid or future dates. Updates and collection
times do not qualify. With `--output regional.json`, the companion file is
`regional_last_3_days.json`. A run with no collected entries preserves both files.

## Checking feed availability

Run `python check_feeds.py` for a report in `feed_health.json`.
Use `python check_feeds.py --prune` to check and remove feeds that return
the same direct HTTP 404 or 410 twice. The checker saves a timestamped
backup before changing the catalog. It keeps timeouts, network failures,
blocked requests, failed redirects and empty or unrecognized feeds.

## International coverage of Egypt

Select **Start scan → Egypt focus** for the 84 additional feeds, or select
**All feeds** for the full enabled catalog. Save your preferred groups in
Settings. Every scan still requires an Egypt keyword in the title or summary.
The Suez Canal and the full name of Egypt's president also count. The topic
buttons select feeds. A regional outlet can cover several subjects.

| Dashboard | CLI code | Sources |
|---|---|---|
| Egypt focus | FOCUS | All 50 additional direct feeds and 34 searches |
| Egypt searches | SEARCH | Multilingual Google News queries using foreign editions |
| Nile & GERD | NILE | Nile basin countries and dam coverage |
| Red Sea & Suez | REDSEA | Shipping routes and the Horn of Africa |
| Gaza & Rafah | RAFAH | Palestinian and Jordanian reporting and search |
| Diplomacy | DIPLOMACY | Foreign policy and international cooperation |
| Economy & energy | ECONOMY | Finance, trade, IMF and energy |
| Official releases & research | REPORTS | UN, European Commission, US agencies and RAND |
| Regional news | REGION | Regional reporting |
| OSINT | OSINT | Investigations and verification |

```sh
python main.py --groups FOCUS --output focus.json
python main.py --groups NILE REDSEA --output waterways.json
```

Overlapping selections fetch each configured URL once. Google News items
need an HTTP(S) publisher URL. The search edition is not the publisher country.
The domestic domain list and multilingual exclusions are heuristics. Mixed
stories may be excluded, and unfamiliar publishers may pass. Disabling a
source hides its dashboard results without deleting its archived records.

## Frontend development

Install Node.js 22.12+ with npm only if you want to rebuild the interface.
Run the following from the repository root.

```sh
cd frontend
npm ci
npm run build
```

Commit the updated `frontend/dist` alongside source changes so the Python
launchers can serve the dashboard immediately. Keep `frontend/package-lock.json`
under version control. GitHub Actions also checks the frontend build.

## Before publishing to GitHub

- Keep the Python files, tests, launchers, requirements, documentation,
  `.github/workflows`, frontend source and built assets together.
- Review `rss_feeds.json`, `egypt_keywords.json` and `excluded_keywords.json`.
  The dashboard edits these shared files directly. Remove private feed URLs
  or credentials before publishing changes.
- The ignore rules exclude local databases, settings, backups, reports,
  virtual environments, installed Node packages and other root JSON files.
  Check custom export paths and review `git status --short` before committing.
  Ignore rules only apply to untracked files.
