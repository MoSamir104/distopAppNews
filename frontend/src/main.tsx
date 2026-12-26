import React, { useState as use, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  Radio,
  Newspaper,
  Rss,
  KeyRound,
  ChartNoAxesCombined,
  Bookmark,
  Download,
  Settings,
  Search,
  Sun,
  Moon,
  Menu,
  Play,
  Square,
  Globe2,
  Languages,
  ArrowRight,
  ExternalLink,
  X,
  Plus,
  Pencil,
  Trash2,
  Waves,
  SlidersHorizontal,
  Database,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import "./style.css";

type Story = {
  id: string;
  title: string;
  summary: string;
  source: string;
  group: string;
  language: string;
  link: string;
  date: string;
  seen: string;
  saved: boolean;
  keywords: string[];
};
type Feed = {
  source: string;
  url: string;
  group: string;
  tags?: string[];
  enabled?: boolean;
};
type Config = {
  feeds: Feed[];
  keywords: string[];
  exclusions: Record<string, string[]>;
  settings: {
    exclude_google_news?: boolean;
    workers: number;
    minutes: number;
    groups: string[];
  };
};
type Status = {
  active: boolean;
  done: number;
  total: number;
  started: number;
  next: number;
  failed: string[];
  entries: number;
  message: string;
  revision: number;
};
const pages = [
  "Dashboard",
  "Live news",
  "Articles",
  "Sources",
  "Keywords",
  "Analytics",
  "Bookmarks",
  "Exports",
  "Settings",
];
const icons = [
  LayoutDashboard,
  Radio,
  Newspaper,
  Rss,
  KeyRound,
  ChartNoAxesCombined,
  Bookmark,
  Download,
  Settings,
];
const regions = new Intl.DisplayNames("en", { type: "region" });
const topics: Record<string, string> = {
  FOCUS: "Egypt focus",
  SEARCH: "Egypt searches",
  NILE: "Nile & GERD",
  REDSEA: "Red Sea & Suez",
  RAFAH: "Gaza & Rafah",
  DIPLOMACY: "Diplomacy",
  ECONOMY: "Economy & energy",
  REPORTS: "Official releases & research",
  REGION: "Regional news",
};
const country = (s: string) =>
  /^[A-Z]{2}$/.test(s)
    ? regions.of(s) || s
    : Object.hasOwn(topics, s)
      ? topics[s]
      : s;
const flag = (s: string) =>
  /^[A-Z]{2}$/.test(s)
    ? Array.from(s, (c) => String.fromCodePoint(c.charCodeAt(0) + 127397)).join(
        "",
      )
    : "";
const day = 86400000;
const dateLabel = (d: string | number) =>
  new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const time = (d: string | number) =>
  new Date(d).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
const unique = (values: string[]) =>
  Array.from(new Set(values.filter(Boolean))).sort();
const split = (s: string) =>
  s
    .split(/[,\n]/)
    .map((v) => v.trim())
    .filter(Boolean);
function rank(list: string[]) {
  const counts = new Map<string, number>();
  for (const v of list) if (v) counts.set(v, (counts.get(v) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}
async function request(url: string, data?: unknown) {
  const res = await fetch(
    "/api/" + url,
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
  );
  if (!res.ok) throw Error((await res.json()).detail || res.statusText);
  return url === "excel" ? res.blob() : res.json();
}
async function download(format: string, list: Story[]) {
  const cell = (s: string) =>
    '"' + (/^[\s=+@-]/.test(s) ? "'" : "") + s.replaceAll('"', '""') + '"';
  const fields = [
    "title",
    "source",
    "group",
    "language",
    "date",
    "link",
    "keywords",
    "summary",
  ] as const;
  const blob =
    format === "xlsx"
      ? await request("excel", { ids: list.map((a) => a.id) })
      : format === "csv"
        ? new Blob(
            [
              "\ufeff" +
                [
                  fields.join(","),
                  ...list.map((a) =>
                    fields.map((k) => cell(String(a[k]))).join(","),
                  ),
                ].join("\r\n"),
            ],
            { type: "text/csv" },
          )
        : new Blob([JSON.stringify(list, null, 2)], {
            type: "application/json",
          });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "nile-monitor." + format;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="p-6 grid gap-5">
        <div className="row">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function Options({
  values,
  value,
  set,
  label,
  geo = false,
}: {
  values: string[];
  value: string;
  set: (v: string) => void;
  label: string;
  geo?: boolean;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => set(e.target.value)}
    >
      <option value="">{label}</option>
      {values.map((v) => (
        <option key={v} value={v}>
          {geo ? country(v) : v}
        </option>
      ))}
    </select>
  );
}
function GroupPicker({
  labels,
  groups,
  set,
}: {
  labels: string[];
  groups: string[];
  set: (v: string[]) => void;
}) {
  const [q, Q] = use("");
  return (
    <>
      <input
        placeholder="Find country or topic"
        value={q}
        onChange={(e) => Q(e.target.value)}
      />
      <div className="groups">
        {["", ...labels]
          .filter(
            (s) =>
              !s || (s + country(s)).toLowerCase().includes(q.toLowerCase()),
          )
          .map((s) => (
            <button
              key={s}
              className={
                (!s ? !groups.length : groups.includes(s)) ? "selected" : ""
              }
              onClick={() =>
                set(
                  !s
                    ? []
                    : groups.includes(s)
                      ? groups.filter((x) => x !== s)
                      : [...groups, s],
                )
              }
            >
              {s ? country(s) : "All feeds"}
            </button>
          ))}
      </div>
    </>
  );
}
function Ranking({
  values,
  title,
  geo = false,
}: {
  values: string[];
  title: string;
  geo?: boolean;
}) {
  const top = rank(values).slice(0, 5);
  return (
    <section className="panel ranking">
      <h2>{title}</h2>
      {!top.length && <p>No data available</p>}
      {top.map(([key, n]) => (
        <div key={key} className="rank">
          <div className="flex gap-2 items-center min-w-0">
            {geo && <span>{flag(key)}</span>}
            <span className="truncate" title={key}>
              {geo ? country(key) : key}
            </span>
          </div>
          <div className="track">
            <div style={{ width: (n / top[0][1]) * 100 + "%" }} />
          </div>
          <b>{n}</b>
        </div>
      ))}
    </section>
  );
}
function Overview({ rows, analytics }: { rows: Story[]; analytics: boolean }) {
  const [days, D] = use(14);
  const end = Math.floor(
    (Date.parse(rows.find((a) => a.date)?.date || "") || Date.now()) / day,
  );
  const data = Array.from({ length: days }, (_, i) => {
    const stamp = (end - days + i + 1) * day;
    const items = rows.filter(
      (a) => Math.floor(Date.parse(a.date) / day) === stamp / day,
    );
    return {
      label: new Date(stamp).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      }),
      articles: items.length,
      publishers: unique(items.map((a) => a.source)).length,
      countries: unique(items.map((a) => a.group).filter((s) => flag(s)))
        .length,
      languages: unique(items.map((a) => a.language.split("-")[0])).length,
    };
  });
  const sources = rows.map((a) => a.source),
    countries = rows.map((a) => a.group).filter((s) => flag(s)),
    langs = rows.map((a) => a.language.split("-")[0]);
  const metrics = [
    ["Matched articles", rows.length, Newspaper, "#539cff", "articles"],
    ["Publishers", unique(sources).length, Rss, "#23ceb3", "publishers"],
    ["Countries", unique(countries).length, Globe2, "#a08aff", "countries"],
    ["Languages", unique(langs).length, Languages, "#f6ac52", "languages"],
  ] as const;
  return (
    <>
      <div className="stats">
        {metrics.map(([label, n, Icon, color, k]) => (
          <section className="panel stat" key={k}>
            <div className="flex gap-2 items-center">
              <i style={{ color, background: color + "18" }}>
                <Icon />
              </i>
              {label}
            </div>
            <strong>{n.toLocaleString()}</strong>
            <div
              className="spark"
              title={days + " days through " + data.at(-1)?.label}
            >
              <ResponsiveContainer>
                <AreaChart data={data}>
                  <defs>
                    <linearGradient id={k} x1="0" y1="0" x2="0" y2="1">
                      <stop stopColor={color} stopOpacity=".35" />
                      <stop offset="100%" stopColor={color} stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <Area
                    type="monotone"
                    isAnimationActive={false}
                    dataKey={k}
                    strokeWidth={2}
                    stroke={color}
                    fill={"url(#" + k + ")"}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </section>
        ))}
      </div>
      <div className="charts">
        <section className="panel">
          <div className="row">
            <h2>Coverage timeline</h2>
            <select
              aria-label="Timeline duration"
              value={days}
              onChange={(e) => D(+e.target.value)}
            >
              {[7, 14, 30].map((d) => (
                <option key={d} value={d}>
                  {d} days
                </option>
              ))}
            </select>
          </div>
          <small>Published articles · UTC · through {data.at(-1)?.label}</small>
          <div className="chart">
            <ResponsiveContainer>
              <AreaChart
                data={data}
                margin={{ top: 12, right: 10, bottom: 0, left: 0 }}
              >
                <defs>
                  <linearGradient id="blue" x1="0" y1="0" x2="0" y2="1">
                    <stop stopColor="#3388ff" stopOpacity=".48" />
                    <stop offset="100%" stopColor="#3388ff" stopOpacity=".02" />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  vertical={false}
                  stroke="var(--line)"
                  strokeDasharray="4 4"
                />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  minTickGap={20}
                  tickMargin={10}
                />
                <YAxis
                  allowDecimals={false}
                  width={32}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    background: "var(--panel)",
                    border: "1px solid var(--line)",
                    borderRadius: 10,
                  }}
                />
                <Area
                  dataKey="articles"
                  name="Articles"
                  type="monotone"
                  stroke="#4095ff"
                  strokeWidth={3}
                  fill="url(#blue)"
                  isAnimationActive={false}
                  dot={{ r: 3, fill: "var(--panel)", strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
        <Ranking title="Top countries" geo values={countries} />
      </div>
      {analytics && (
        <div className="charts">
          <Ranking title="Top publishers" values={sources} />
          <Ranking
            title="Matched keywords"
            values={rows.flatMap((a) => a.keywords)}
          />
        </div>
      )}
    </>
  );
}
function App() {
  const [config, C] = use<Config>(),
    [rows, R] = use<Story[]>([]),
    [status, S] = use<Status>(),
    [online, O] = use(false);
  const [page, P] = use(0),
    [menu, M] = use(false),
    [light, L] = use(localStorage.theme === "light"),
    [modal, B] = use(""),
    [error, E] = use("");
  const [query, Q] = use(""),
    [group, G] = use(""),
    [source, F] = use(""),
    [language, H] = use(""),
    [range, T] = use(""),
    [from, A] = use(""),
    [to, Z] = use(""),
    [limit, N] = use(30);
  const [groups, U] = use<string[]>([]),
    [story, V] = use<Story>(),
    [feed, W] = use<Feed>(),
    [results, J] = use<Record<string, string>>({});
  const [prefs, Y] = use<Config["settings"]>(),
    [rules, K] = use<Record<string, string>>({}),
    [terms, I] = use("");
  const [newKey, D] = use("");
  const [savingFilter, setSavingFilter] = use(false);
  function reset() {
    Q("");
    G("");
    F("");
    H("");
    T("");
    A("");
    Z("");
    N(30);
  }
  function go(p: number) {
    E("");
    P(p);
    M(false);
    reset();
    window.scrollTo(0, 0);
  }
  function setup(c: Config) {
    C(c);
    Y(c.settings);
    I(c.keywords.join(", "));
    K(
      Object.fromEntries(
        Object.entries(c.exclusions).map(([k, v]) => [k, v.join(", ")]),
      ),
    );
  }
  useEffect(() => {
    const fail = (e: PromiseRejectionEvent) => {
      B("");
      E(String(e.reason));
    };
    window.addEventListener("unhandledrejection", fail);
    request("config").then(setup);
    let revision = -1,
      loading = false;
    function connect() {
      const ws = new WebSocket("ws://" + location.host + "/live");
      ws.onclose = () => {
        revision = -1;
        O(false);
        setTimeout(connect, 2500);
      };
      ws.onmessage = async (e) => {
        const s: Status = JSON.parse(e.data);
        O(true);
        S(s);
        if (!loading && revision !== s.revision) {
          loading = true;
          try {
            R(await request("articles"));
            revision = s.revision;
          } finally {
            loading = false;
          }
        }
      };
    }
    connect();
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        document.querySelector<HTMLInputElement>("header input")?.focus();
      }
    };
    window.addEventListener("keydown", key);
  }, []);
  async function save(section: string, data: unknown) {
    setup(await request("config/" + section, data));
    B("");
    E("Changes saved");
  }
  async function scan(retry = false) {
    S(await request("start", retry ? { retry } : { groups }));
    B("");
    go(1);
  }
  async function bookmark(a: Story) {
    await request("bookmark", { id: a.id, saved: !a.saved });
    R((old) => old.map((x) => (x.id === a.id ? { ...x, saved: !x.saved } : x)));
    V({ ...a, saved: !a.saved });
  }
  useEffect(() => {
    if (error === "Changes saved") {
      const timer = setTimeout(() => E(""), 2500);
      return () => clearTimeout(timer);
    }
  }, [error]);
  if (!config || !prefs) return <main>{error || "Opening Nile Monitor…"}</main>;
  const { feeds } = config;
  const excludeGoogle = !!config.settings.exclude_google_news;
  const googleFilter = (
    <label
      className="google-filter"
      title="Saves immediately for dashboard results, exports and future scans"
    >
      <input
        type="checkbox"
        checked={excludeGoogle}
        disabled={savingFilter}
        onChange={async (e) => {
          const checked = e.target.checked;
          setSavingFilter(true);
          try {
            const updated: Config = await request("config/google-news", {
              exclude_google_news: checked,
            });
            C(updated);
            Y({ ...prefs, exclude_google_news: checked });
            F("");
            R(await request("articles"));
          } finally {
            setSavingFilter(false);
          }
        }}
      />
      Exclude Google News
    </label>
  );
  const labels = unique(
    feeds.flatMap((f) => [f.group, ...(f.tags || [])]),
  ).sort((a, b) => country(a).localeCompare(country(b)));
  const enabled = new Set(
    feeds
      .filter((f) => f.enabled !== false)
      .flatMap((f) => [f.group, ...(f.tags || [])]),
  );
  const scanLabels = [
    ...Object.keys(topics).filter((t) => enabled.has(t)),
    ...labels.filter((t) => enabled.has(t) && !Object.hasOwn(topics, t)),
  ];
  const matches = (s: string) =>
    s.toLowerCase().includes(query.trim().toLowerCase());
  const live = page === 1;
  const filtered = rows
    .filter((a) => {
      if (
        live &&
        (!status?.started || Date.parse(a.seen) < status.started * 1000)
      )
        return false;
      if (page === 6 && !a.saved) return false;
      if (
        (group && a.group !== group) ||
        (source && source !== a.source) ||
        (language && language !== a.language)
      )
        return false;
      const d = Date.parse(a.date);
      if (range === "Custom dates") {
        if (
          !d ||
          (from && d < Date.parse(from)) ||
          (to && d >= Date.parse(to) + day)
        )
          return false;
      } else if (
        range &&
        !(d <= Date.now() && d >= Date.now() - parseInt(range) * 3600000)
      )
        return false;
      return (
        !query ||
        matches([a.title, a.summary, a.source, ...a.keywords].join(" "))
      );
    })
    .sort(
      (a, b) =>
        (Date.parse(live ? b.seen : b.date) || 0) -
        (Date.parse(live ? a.seen : a.date) || 0),
    );
  const catalog = feeds.filter(
    (f) =>
      matches(
        [
          f.source,
          f.url,
          f.group,
          ...(f.tags || []).map((t) => t + " " + country(t)),
        ].join(" "),
      ) &&
      (!group || group === f.group || f.tags?.includes(group)),
  );
  const list = [0, 1, 2, 6, 7].includes(page);
  const last = rows
    .map((a) => a.seen)
    .filter(Boolean)
    .sort()
    .at(-1);
  const active = status?.active;
  const scanButton = active ? (
    <button className="btn" onClick={() => request("stop", {})}>
      <Square />
      {status.message === "Stopping" ? "Stopping…" : "Stop scan"}
    </button>
  ) : (
    <button
      className="primary"
      onClick={() => {
        U(prefs.groups);
        B("scan");
      }}
    >
      <Play fill="currentColor" />
      Start scan
    </button>
  );
  return (
    <div className={light ? "app light" : "app"}>
      {menu && <div className="cover" onClick={() => M(false)} />}
      <aside className={menu ? "open" : ""}>
        <div className="brand">
          <i>
            <Waves />
          </i>
          Nile Monitor
        </div>
        <nav>
          {pages.map((label, i) => {
            const Icon = icons[i];
            return (
              <React.Fragment key={label}>
                {[0, 3, 5, 8].includes(i) && (
                  <small>
                    {
                      (
                        {
                          0: "Monitor",
                          3: "Configuration",
                          5: "Workspace",
                          8: "System",
                        } as Record<number, string>
                      )[i]
                    }
                  </small>
                )}
                <button
                  className={page === i ? "current" : ""}
                  onClick={() => go(i)}
                >
                  <Icon />
                  {label}
                  {i === 1 && active && <em />}
                  {i === 6 && <span>{rows.filter((a) => a.saved).length}</span>}
                </button>
              </React.Fragment>
            );
          })}
        </nav>
        <button className="storage" onClick={() => go(3)}>
          <Database />
          <div>
            Feed catalog<small>{feeds.length.toLocaleString()} RSS feeds</small>
          </div>
        </button>
      </aside>
      <div className="body">
        <header>
          <button className="hamb" aria-label="Menu" onClick={() => M(true)}>
            <Menu />
          </button>
          <label className="search">
            <Search />
            <input
              placeholder="Search articles, sources, keywords…"
              value={query}
              onChange={(e) => {
                const text = e.target.value;
                if (page !== 2) go(2);
                Q(text);
              }}
            />
            <kbd>Ctrl K</kbd>
          </label>
          <span className="status">
            {online && <em />}
            {online ? "Connected" : "Connecting…"}
          </span>
          <button
            aria-label="Switch theme"
            onClick={() => {
              localStorage.theme = light ? "dark" : "light";
              L(!light);
            }}
          >
            {light ? <Moon /> : <Sun />}
          </button>
        </header>
        <main>
          {error && (
            <button className="btn row" onClick={() => E("")}>
              {error}
              <X />
            </button>
          )}
          <div className="row heading">
            <div>
              <h1>{pages[page]}</h1>
              <small>
                {page === 0
                  ? "Egypt coverage across international media"
                  : page === 1
                    ? "Matches collected during the latest scan"
                    : page === 3
                      ? feeds.length.toLocaleString() + " configured RSS feeds"
                      : page === 4
                        ? "Match visible titles and summaries on future scans"
                        : page === 5
                          ? "All archived matches"
                          : page === 8
                            ? "Local collection preferences"
                            : filtered.length + " matched articles"}
              </small>
            </div>
            {(list || page === 5 || page === 8) && googleFilter}
            {page === 3 ? (
              <button
                className="primary"
                onClick={() => {
                  W(undefined);
                  B("feed");
                }}
              >
                <Plus />
                Add feed
              </button>
            ) : page === 0 || live ? (
              <div className="flex items-center gap-4">
                <small className="updated">
                  {last && (
                    <>
                      Last collected {dateLabel(last)}, {time(last)}
                    </>
                  )}
                </small>
                {scanButton}
              </div>
            ) : null}
          </div>
          {status && (active || live) && (
            <section className="panel">
              <div className="row flex-wrap">
                <strong>
                  {status.message} · {status.done} / {status.total} feeds
                </strong>
                <span>
                  {status.entries} entries · {status.failed.length} failed
                </span>
                {!!status.failed.length && (
                  <button onClick={() => B("failed")}>View failures</button>
                )}
              </div>
              <progress
                className="w-full mt-3"
                value={status.done}
                max={status.total || 1}
              />
            </section>
          )}
          {(page === 0 || page === 5) && (
            <Overview rows={filtered} analytics={page === 5} />
          )}
          {(page === 3 || (list && page !== 0)) && (
            <div className="filters">
              <SlidersHorizontal />
              <input
                placeholder={
                  page === 3 ? "Search feeds" : "Search within results"
                }
                value={query}
                onChange={(e) => Q(e.target.value)}
              />
              <Options
                geo
                values={page === 3 ? labels : unique(rows.map((a) => a.group))}
                value={group}
                set={G}
                label="All groups"
              />
              {page !== 3 && (
                <>
                  <Options
                    values={unique(rows.map((a) => a.source))}
                    value={source}
                    set={F}
                    label="All sources"
                  />
                  <Options
                    values={unique(rows.map((a) => a.language))}
                    value={language}
                    set={H}
                    label="All languages"
                  />
                  <Options
                    values={[
                      "24 hours",
                      "72 hours",
                      "168 hours (7 days)",
                      "Custom dates",
                    ]}
                    value={range}
                    set={T}
                    label="All dates"
                  />
                  {range === "Custom dates" && (
                    <>
                      <input
                        aria-label="From UTC"
                        type="date"
                        value={from}
                        onChange={(e) => A(e.target.value)}
                      />
                      <input
                        aria-label="Through UTC"
                        type="date"
                        value={to}
                        onChange={(e) => Z(e.target.value)}
                      />
                    </>
                  )}
                </>
              )}
              <button onClick={reset}>Reset</button>
            </div>
          )}
          {page === 7 && (
            <div className="filters">
              {["csv", "json", "xlsx"].map((x) => (
                <button
                  key={x}
                  className="btn"
                  disabled={!filtered.length}
                  onClick={() => download(x, filtered)}
                >
                  <Download />
                  {x === "xlsx" ? "Excel" : x.toUpperCase()}
                </button>
              ))}
            </div>
          )}
          {list && (
            <section className="panel stories">
              <div className="row">
                <h2>
                  {page === 0
                    ? "Latest articles"
                    : page === 7
                      ? "Export preview"
                      : "Results"}
                </h2>
                {page === 0 ? (
                  <button className="accent" onClick={() => go(2)}>
                    View all <ArrowRight />
                  </button>
                ) : (
                  page !== 7 && (
                    <button onClick={() => B("export")}>
                      <Download />
                      Export
                    </button>
                  )
                )}
              </div>
              {filtered.slice(0, page === 0 ? 6 : limit).map((a) => (
                <div className="story" key={a.id}>
                  <button
                    className="read"
                    onClick={() => {
                      V(a);
                      B("story");
                    }}
                  >
                    <div
                      className="avatar"
                      style={{
                        color: ["#57a3ff", "#c199ff", "#42d7bf", "#f8b355"][
                          a.source.length % 4
                        ],
                      }}
                    >
                      {a.source.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="meta">
                        <b dir="auto">{a.source}</b>
                        <span>
                          {flag(a.group)} {a.group}
                        </span>
                        <span>{a.language}</span>
                      </div>
                      <div dir="auto" className="title">
                        {a.title || "Untitled"}
                      </div>
                    </div>
                  </button>
                  <small>
                    {a.date ? dateLabel(a.date) : "Undated"}{" "}
                    {a.date && time(a.date)}
                  </small>
                  <button
                    aria-label={
                      a.saved ? "Remove bookmark" : "Bookmark article"
                    }
                    onClick={() => bookmark(a)}
                  >
                    <Bookmark fill={a.saved ? "currentColor" : "none"} />
                  </button>
                </div>
              ))}
              {!filtered.length && (
                <p className="py-10 text-center">
                  {live
                    ? "Start a scan to see incoming matches."
                    : page === 6
                      ? "No bookmarks match this view."
                      : "No matching articles."}
                </p>
              )}
            </section>
          )}
          {page === 3 && (
            <section className="panel">
              {catalog.slice(0, limit).map((f) => (
                <div className="feed" key={f.url}>
                  <div className="min-w-0 flex-1">
                    <b>
                      {flag(f.group)} {f.source}
                    </b>
                    <small className="truncate">
                      {[f.group, ...(f.tags || [])].join(" · ")} · {f.url}
                    </small>
                  </div>
                  <button
                    onClick={async () => {
                      J((r) => ({ ...r, [f.url]: "Testing…" }));
                      const result = await request("test", { url: f.url });
                      J((r) => ({ ...r, [f.url]: result }));
                    }}
                  >
                    {results[f.url] || "Test"}
                  </button>
                  <button
                    className={f.enabled === false ? "" : "accent"}
                    onClick={() =>
                      save("feed", {
                        old: f.url,
                        feed: { ...f, enabled: f.enabled === false },
                      })
                    }
                  >
                    {f.enabled === false ? "Disabled" : "Enabled"}
                  </button>
                  <button
                    aria-label="Edit"
                    onClick={() => {
                      W(f);
                      B("feed");
                    }}
                  >
                    <Pencil />
                  </button>
                  <button
                    aria-label="Delete"
                    onClick={() => {
                      if (confirm("Remove " + f.source + "?"))
                        save("feed", { old: f.url });
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
              {!catalog.length && "No feeds found"}
            </section>
          )}
          {page !== 0 &&
            (page === 3 ? catalog : filtered).length > limit &&
            (list || page === 3) && (
              <button className="btn mx-auto" onClick={() => N(limit + 30)}>
                Load more
              </button>
            )}
          {page === 4 && (
            <section className="panel grid gap-4">
              <h2>Egypt keywords</h2>
              <textarea
                dir="auto"
                value={terms}
                onChange={(e) => I(e.target.value)}
              />
              <h2>Exclusions</h2>
              <small>
                Separate terms with commas or new lines. Clear a category to
                disable it.
              </small>
              {Object.entries(rules).map(([key, v]) => (
                <label key={key}>
                  {key}
                  <textarea
                    dir="auto"
                    value={v}
                    onChange={(e) => K({ ...rules, [key]: e.target.value })}
                  />
                </label>
              ))}
              <div className="filters">
                <input
                  placeholder="Category name"
                  value={newKey}
                  onChange={(e) => D(e.target.value)}
                />
                <button
                  disabled={!newKey.trim() || newKey.trim() in rules}
                  onClick={() => {
                    K({ ...rules, [newKey.trim()]: "" });
                    D("");
                  }}
                >
                  Add category
                </button>
              </div>
              <button
                className="primary"
                onClick={() =>
                  save("rules", {
                    keywords: split(terms),
                    exclusions: Object.fromEntries(
                      Object.entries(rules).map(([k, v]) => [k, split(v)]),
                    ),
                  })
                }
              >
                Save keywords
              </button>
            </section>
          )}
          {page === 8 && (
            <section className="panel grid gap-5">
              <label>
                Concurrent workers (1–48)
                <input
                  type="number"
                  value={prefs.workers}
                  onChange={(e) => Y({ ...prefs, workers: +e.target.value })}
                />
              </label>
              <label>
                Scan interval in minutes (0 turns scheduling off)
                <input
                  type="number"
                  value={prefs.minutes}
                  onChange={(e) => Y({ ...prefs, minutes: +e.target.value })}
                />
              </label>
              <small>
                Runs while the server is open.{" "}
                {status?.next
                  ? "Next scan " + new Date(status.next * 1000).toLocaleString()
                  : ""}
              </small>
              <h2>Default groups</h2>
              <GroupPicker
                labels={scanLabels}
                groups={prefs.groups}
                set={(groups) => Y({ ...prefs, groups })}
              />
              <button
                className="primary"
                onClick={() => save("settings", prefs)}
              >
                Save settings
              </button>
            </section>
          )}
        </main>
      </div>
      {modal && (
        <Dialog
          title={
            (
              {
                scan: "New scan",
                failed: "Failed feeds",
                story: "Article details",
                feed: feed ? "Edit feed" : "Add feed",
                export: "Export results",
              } as Record<string, string>
            )[modal]
          }
          close={() => B("")}
        >
          {modal === "scan" && (
            <>
              <p>
                Select countries or topics. Disabled and domestic feeds are
                skipped.
              </p>
              <div>
                {googleFilter}
                <small>
                  Saved for dashboard results, exports and future scans.
                </small>
              </div>
              <GroupPicker labels={scanLabels} groups={groups} set={U} />
              <button
                className="primary"
                disabled={savingFilter}
                onClick={() => scan()}
              >
                <Play />
                Scan {groups.map(country).join(", ") || "all feeds"}
              </button>
            </>
          )}
          {modal === "failed" && (
            <>
              <button
                className="btn"
                disabled={active}
                onClick={() => scan(true)}
              >
                Retry failed feeds
              </button>
              {status?.failed.map((url) => (
                <small key={url}>{url}</small>
              ))}
            </>
          )}
          {modal === "story" && story && (
            <>
              <small>
                {story.source} ·{" "}
                {story.date && new Date(story.date).toLocaleString()}
              </small>
              <h1 dir="auto">{story.title}</h1>
              <p dir="auto">{story.summary}</p>
              <div className="accent">{story.keywords.join(" · ")}</div>
              <div className="row">
                <button onClick={() => bookmark(story)}>
                  <Bookmark />
                  {story.saved ? "Remove bookmark" : "Bookmark"}
                </button>
                {/^https?:\/\//i.test(story.link) && (
                  <a
                    className="primary"
                    href={story.link}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Read original
                    <ExternalLink />
                  </a>
                )}
              </div>
            </>
          )}
          {modal === "export" &&
            ["csv", "json", "xlsx"].map((x) => (
              <button
                className="btn"
                key={x}
                onClick={() => download(x, filtered)}
              >
                {x.toUpperCase()} · {filtered.length} articles
              </button>
            ))}
          {modal === "feed" && (
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                const v = (k: string) => String(form.get(k)).trim();
                save("feed", {
                  old: feed?.url,
                  feed: {
                    ...feed,
                    source: v("source"),
                    url: v("url"),
                    group: v("group").toUpperCase(),
                    tags: split(v("tags").toUpperCase()),
                  },
                });
              }}
            >
              {(["source", "url", "group", "tags"] as const).map((k) => (
                <label key={k}>
                  {
                    {
                      source: "Publisher",
                      url: "RSS URL",
                      group: "Group code",
                      tags: "Tags, separated by commas",
                    }[k]
                  }
                  <input
                    name={k}
                    required={k !== "tags"}
                    type={k === "url" ? "url" : "text"}
                    defaultValue={
                      k === "tags" ? feed?.tags?.join(", ") : feed?.[k]
                    }
                  />
                </label>
              ))}
              <button className="primary">Save feed</button>
            </form>
          )}
        </Dialog>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
