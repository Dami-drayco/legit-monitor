import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  Monitor,
  Users,
  Activity,
  Clock3,
  Settings2,
  Plus,
  Search,
  RefreshCw,
  X,
  ShieldCheck,
  ChevronRight,
  Globe2,
  AppWindow,
  Download,
  Check,
  LogOut,
  Laptop,
  Copy,
  AlertCircle,
} from "lucide-react";
import "./style.css";

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}
const date = (value) =>
  value
    ? new Date(value).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Awaiting activity";
const initials = (name) =>
  name
    ?.split(/\s+/)
    .map((x) => x[0])
    .slice(0, 2)
    .join("")
    .toUpperCase() || "LH";
const nav = [
  ["Overview", LayoutDashboard],
  ["Devices", Monitor],
  ["Sessions", Clock3],
  ["Activity", Activity],
  ["Users", Users],
  ["Setup", Settings2],
];
function Badge({ children, tone = "" }) {
  return (
    <span className={"badge " + tone}>
      <span />
      {children}
    </span>
  );
}
function Empty({ icon: Icon = Monitor, title, children, action }) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon size={24} />
      </div>
      <h3>{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  );
}
function App() {
  const [tab, setTab] = useState("Overview");
  const [state, setState] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState("");
  const [filter, setFilter] = useState("");
  const [events, setEvents] = useState([]);
  const [kind, setKind] = useState("");
  const [next, setNext] = useState(null);
  const [selected, setSelected] = useState(null);
  const [sessionEvents, setSessionEvents] = useState([]);
  async function refresh() {
    setBusy(true);
    try {
      setState(await api("/api/admin/state"));
      setError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 30000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(""), 4000);
    return () => clearTimeout(id);
  }, [toast]);
  useEffect(() => {
    setFilter("");
  }, [tab]);
  useEffect(() => {
    if (tab !== "Activity") return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const data = await api(
          `/api/admin/events?kind=${kind}&q=${encodeURIComponent(filter)}`,
        );
        if (!cancelled) {
          setEvents(data.items);
          setNext(data.next);
        }
      } catch (e) {
        if (!cancelled) setError(e.message);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tab, kind, filter, state]);
  async function openSession(session) {
    setSelected(session);
    setSessionEvents([]);
    try {
      const data = await api(`/api/admin/events?session=${session.id}`);
      setSessionEvents(data.items);
    } catch (e) {
      setError(e.message);
    }
  }
  async function mutate(path, body, method = "POST") {
    await api(path, { method, body: JSON.stringify(body) });
    await refresh();
  }
  async function toggle(user) {
    try {
      await mutate(
        "/api/admin/users/" + user.id,
        { enabled: !user.enabled },
        "PATCH",
      );
      setToast(user.enabled ? "User disabled." : "User enabled.");
    } catch (e) {
      setError(e.message);
    }
  }
  async function more() {
    try {
      const data = await api(
        `/api/admin/events?kind=${kind}&q=${encodeURIComponent(filter)}&before=${next}`,
      );
      setEvents([...events, ...data.items]);
      setNext(data.next);
    } catch (e) {
      setError(e.message);
    }
  }
  const users = state?.users || [],
    devices = state?.devices || [],
    sessions = state?.sessions || [];
  const today = new Date().toISOString().slice(0, 10);
  const filtered = (items) =>
    items.filter((item) =>
      JSON.stringify(item).toLowerCase().includes(filter.toLowerCase()),
    );
  const addUser = () => setModal({ type: "create" });
  return (
    <div className="shell">
      <aside className="sidebar">
        <a className="brand" href="/">
          <div className="brand-mark">
            L<span>.</span>
          </div>
          <div>
            LEGIT<span>RENTAL HUB</span>
          </div>
        </a>
        <div className="workspace">
          <div className="workspace-icon">
            <Laptop size={18} />
          </div>
          <div>
            Innovation Hub<small>Device management</small>
          </div>
          <span className="green-dot" />
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {nav.map(([label, Icon]) => (
            <button
              key={label}
              className={tab === label ? "active" : ""}
              onClick={() => setTab(label)}
            >
              <Icon size={19} />
              {label}
              {label === "Users" && users.length > 0 && (
                <span className="nav-count">{users.length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <ShieldCheck size={19} />
          <div>
            Private workspace<small>Owner-authenticated access</small>
          </div>
        </div>
        <div className="profile">
          <span className="avatar">{initials(state?.viewer)}</span>
          <div>
            Portal owner<small>{state?.viewer || "Your account"}</small>
          </div>
          <a
            title="Sign out"
            aria-label="Sign out"
            href="/auth/logout"
            target="_top"
          >
            <LogOut size={17} />
          </a>
        </div>
      </aside>
      <main>
        <header className="topbar">
          <div className="breadcrumb">
            Workspace <ChevronRight size={14} /> <strong>{tab}</strong>
          </div>
          <div className="top-actions">
            <span className="private-label">
              <ShieldCheck size={15} /> Owner access
            </span>
            <button
              className="icon-btn"
              aria-label="Refresh data"
              onClick={refresh}
            >
              <RefreshCw size={17} className={busy ? "spinning" : ""} />
            </button>
          </div>
        </header>
        <div className="content">
          <div className="page-heading">
            <div>
              <span className="eyebrow">LEGIT RENTAL HUB</span>
              <h1>{tab === "Overview" ? "Your hub, at a glance." : tab}</h1>
              <p>
                {
                  {
                    Overview:
                      "A clear view of your devices, people, and rental activity.",
                    Devices:
                      "Every laptop that has reported activity to your portal.",
                    Sessions:
                      "Review sign-ins and the activity attached to each session.",
                    Activity:
                      "Explore the events received from your monitor agents.",
                    Users:
                      "Manage the people who can sign in on your rental laptops.",
                    Setup: "Connect your monitor agents to this workspace.",
                  }[tab]
                }
              </p>
            </div>
            <button className="primary" onClick={addUser}>
              <Plus size={17} />
              Add user
            </button>
          </div>
          {error && (
            <div className="error">
              <AlertCircle size={18} />
              <span>{error}</span>
              {error.includes("Sign in") && (
                <a href="/auth/login" target="_top">
                  Sign in
                </a>
              )}
              <button
                className="icon-btn"
                onClick={() => setError("")}
                aria-label="Dismiss error"
              >
                <X size={16} />
              </button>
            </div>
          )}
          {!state && !error ? (
            <div className="loading">Loading your workspace…</div>
          ) : (
            <>
              {tab === "Overview" && (
                <>
                  <div className="stats">
                    {[
                      [
                        Monitor,
                        "Devices reporting",
                        state?.totals.devices || 0,
                        "Unique devices received",
                      ],
                      [
                        Users,
                        "Enabled users",
                        users.filter((u) => u.enabled).length,
                        "Ready to sign in",
                      ],
                      [
                        Clock3,
                        "Sessions today",
                        sessions.filter((s) => s.created_at.startsWith(today))
                          .length,
                        "Sign-ins since midnight UTC",
                      ],
                      [
                        Activity,
                        "Events received",
                        state?.totals.events || 0,
                        "Across all activity types",
                      ],
                    ].map(([Icon, label, value, detail]) => (
                      <section className="stat" key={label}>
                        <div className="stat-label">
                          {label}
                          <Icon size={18} />
                        </div>
                        <strong>{Number(value).toLocaleString()}</strong>
                        <small>{detail}</small>
                      </section>
                    ))}
                  </div>
                  {!users.length && (
                    <section className="welcome">
                      <div className="welcome-copy">
                        <span className="pill">GET STARTED</span>
                        <h2>A home for your fleet.</h2>
                        <p>
                          Add your first rental user, then connect a laptop.
                          <br />
                          Your activity will appear here as it arrives.
                        </p>
                        <div className="button-row">
                          <button className="primary" onClick={addUser}>
                            <Plus size={16} />
                            Create first user
                          </button>
                          <button
                            className="secondary"
                            onClick={() => setTab("Setup")}
                          >
                            View setup guide
                          </button>
                        </div>
                      </div>
                      <div className="device-art" aria-hidden="true">
                        <div className="art-orbit" />
                        <div className="art-laptop">
                          <div className="art-screen">
                            <div className="mini-brand">L.</div>
                            <span />
                            <span />
                            <div className="mini-badge">
                              <ShieldCheck size={18} />
                              Connected
                            </div>
                          </div>
                          <div className="art-base" />
                        </div>
                      </div>
                    </section>
                  )}
                  <div className="overview-grid">
                    <section className="panel chart-panel">
                      <div className="section-heading">
                        <div>
                          <h2>Activity over time</h2>
                          <p>Events received in the last 7 days</p>
                        </div>
                        <span className="subtle-tag">7 days</span>
                      </div>
                      <Chart daily={state?.daily || []} />
                      <div className="legend">
                        <span>
                          <i className="green" />
                          App usage
                        </span>
                        <span>
                          <i className="blue" />
                          Browser visits
                        </span>
                        <span>
                          <i className="gray" />
                          Session events
                        </span>
                      </div>
                    </section>
                    <section className="panel">
                      <div className="section-heading">
                        <div>
                          <h2>Device status</h2>
                          <p>Based on the last received event</p>
                        </div>
                        <Monitor size={19} />
                      </div>
                      <div className="status-summary">
                        <div className="status-ring">
                          <strong>{devices.length}</strong>
                          <span>devices</span>
                        </div>
                        <div className="status-keys">
                          <p>
                            <span className="green-dot" />
                            Recent activity
                            <strong>
                              {
                                devices.filter(
                                  (d) =>
                                    Date.now() - Date.parse(d.received_at) <
                                    300000,
                                ).length
                              }
                            </strong>
                          </p>
                          <p>
                            <span className="gray-dot" />
                            No recent activity
                            <strong>
                              {
                                devices.filter(
                                  (d) =>
                                    Date.now() - Date.parse(d.received_at) >=
                                    300000,
                                ).length
                              }
                            </strong>
                          </p>
                        </div>
                      </div>
                      <div className="panel-note">
                        Recent means an event arrived in the last 5 minutes.
                        Idle devices may send no events.
                      </div>
                    </section>
                  </div>
                  <section className="panel">
                    <div className="section-heading">
                      <div>
                        <h2>Recent sessions</h2>
                        <p>The latest sign-ins across your hub</p>
                      </div>
                      <button
                        className="text-btn"
                        onClick={() => setTab("Sessions")}
                      >
                        View all sessions <ChevronRight size={16} />
                      </button>
                    </div>
                    <Sessions
                      rows={sessions.slice(0, 5)}
                      onSelect={openSession}
                    />
                  </section>
                </>
              )}
              {tab === "Users" && (
                <section className="panel">
                  <Toolbar
                    filter={filter}
                    setFilter={setFilter}
                    placeholder="Search users"
                    count={`${users.length} users`}
                  />
                  {users.length ? (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>User</th>
                            <th>Status</th>
                            <th>Added</th>
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filtered(users).map((user) => (
                            <tr key={user.id}>
                              <td>
                                <div className="person">
                                  <span className="avatar">
                                    {initials(user.name)}
                                  </span>
                                  <div>
                                    <strong>{user.name}</strong>
                                    <small>{user.email}</small>
                                  </div>
                                </div>
                              </td>
                              <td>
                                <Badge tone={user.enabled ? "good" : ""}>
                                  {user.enabled ? "Enabled" : "Disabled"}
                                </Badge>
                              </td>
                              <td>{date(user.created_at)}</td>
                              <td>
                                <div className="table-actions">
                                  <button
                                    className="text-btn"
                                    onClick={() =>
                                      setModal({ type: "password", user })
                                    }
                                  >
                                    Reset password
                                  </button>
                                  <button
                                    className="text-btn"
                                    onClick={() => toggle(user)}
                                  >
                                    {user.enabled ? "Disable" : "Enable"}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <Empty
                      icon={Users}
                      title="Your first user starts here"
                      action={
                        <button className="primary" onClick={addUser}>
                          <Plus size={16} />
                          Add user
                        </button>
                      }
                    >
                      Create a rental account to let someone sign in on a
                      monitored laptop.
                    </Empty>
                  )}
                </section>
              )}
              {tab === "Devices" && (
                <section className="panel">
                  <Toolbar
                    filter={filter}
                    setFilter={setFilter}
                    placeholder="Search devices"
                    count={`${devices.length} devices`}
                  />
                  {devices.length ? (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Device</th>
                            <th>Serial number</th>
                            <th>Last user</th>
                            <th>Latest activity</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filtered(devices).map((d) => (
                            <tr key={d.device_serial}>
                              <td>
                                <div className="person">
                                  <span className="device-icon">
                                    <Laptop size={20} />
                                  </span>
                                  <div>
                                    <strong>
                                      {d.payload.Hostname || d.device_serial}
                                    </strong>
                                    <small>
                                      {d.payload.DeviceBrand}{" "}
                                      {d.payload.DeviceModel}
                                    </small>
                                  </div>
                                </div>
                              </td>
                              <td className="mono">{d.device_serial}</td>
                              <td>{d.name}</td>
                              <td>{date(d.received_at)}</td>
                              <td>
                                <Badge
                                  tone={
                                    Date.now() - Date.parse(d.received_at) <
                                    300000
                                      ? "good"
                                      : ""
                                  }
                                >
                                  {Date.now() - Date.parse(d.received_at) <
                                  300000
                                    ? "Recent"
                                    : "Idle / offline"}
                                </Badge>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <Empty
                      title="Ready for your first laptop"
                      action={
                        <button
                          className="secondary"
                          onClick={() => setTab("Setup")}
                        >
                          Connect an agent
                        </button>
                      }
                    >
                      Devices appear automatically after a user signs in and the
                      agent syncs its first event.
                    </Empty>
                  )}
                </section>
              )}
              {tab === "Sessions" && (
                <section className="panel">
                  <Toolbar
                    filter={filter}
                    setFilter={setFilter}
                    placeholder="Search sessions"
                    count="Latest 100 sessions"
                  />
                  <Sessions rows={filtered(sessions)} onSelect={openSession} />
                </section>
              )}
              {tab === "Activity" && (
                <section className="panel">
                  <Toolbar
                    filter={filter}
                    setFilter={setFilter}
                    placeholder="Search apps, titles, domains, or people"
                    count="Received events"
                  />
                  <div className="tabs">
                    {[
                      ["", "All events"],
                      ["app", "App usage"],
                      ["browser", "Browser visits"],
                      ["session", "Session events"],
                    ].map(([value, label]) => (
                      <button
                        className={kind === value ? "selected" : ""}
                        onClick={() => setKind(value)}
                        key={label}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <Events rows={events} />
                  {next && (
                    <div className="load-more">
                      <button className="secondary" onClick={more}>
                        Load more events
                      </button>
                    </div>
                  )}
                </section>
              )}
              {tab === "Setup" && <Setup />}
            </>
          )}
          <footer>
            <span>Legit Rental Hub</span>
            <span>
              Private workspace · All event times shown in your local timezone
            </span>
          </footer>
        </div>
      </main>
      {toast && (
        <div className="toast" role="status">
          <Check size={18} />
          {toast}
        </div>
      )}
      {modal && (
        <UserModal
          modal={modal}
          close={() => setModal(null)}
          onSave={async (values) => {
            await mutate(
              modal.type === "create"
                ? "/api/admin/users"
                : "/api/admin/users/" + modal.user.id,
              values,
              modal.type === "create" ? "POST" : "PATCH",
            );
            setModal(null);
            setToast(
              modal.type === "create"
                ? "User created. Share their credentials securely."
                : "Password reset. Existing sessions were revoked.",
            );
          }}
        />
      )}
      {selected && (
        <div className="overlay" onClick={() => setSelected(null)}>
          <section
            className="drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Session details"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="section-heading">
              <h2>Session details</h2>
              <button
                className="icon-btn"
                autoFocus
                aria-label="Close details"
                onClick={() => setSelected(null)}
              >
                <X />
              </button>
            </div>
            <div className="session-profile">
              <img
                src={`/api/admin/sessions/${selected.id}/photo`}
                alt="Login verification"
              />
              <h2>{selected.name}</h2>
              <p>{selected.email}</p>
              <Badge tone={selected.revoked ? "" : "good"}>
                {selected.revoked ? "Revoked" : "Authenticated"}
              </Badge>
            </div>
            <dl>
              <dt>Signed in</dt>
              <dd>{date(selected.created_at)}</dd>
              <dt>Device serial</dt>
              <dd>{selected.device_serial || "Awaiting first sync"}</dd>
              <dt>Last sync</dt>
              <dd>{date(selected.last_seen)}</dd>
            </dl>
            {!selected.revoked && (
              <button
                className="secondary danger"
                onClick={async () => {
                  try {
                    await mutate(
                      `/api/admin/sessions/${selected.id}/revoke`,
                      {},
                    );
                    setSelected({ ...selected, revoked: 1 });
                    setToast("Session revoked. Future syncs will be rejected.");
                  } catch (e) {
                    setError(e.message);
                  }
                }}
              >
                Revoke session
              </button>
            )}
            <h3 className="drawer-title">Latest session activity</h3>
            <Events rows={sessionEvents} compact />
          </section>
        </div>
      )}
    </div>
  );
}
function Toolbar({ filter, setFilter, placeholder, count }) {
  return (
    <div className="toolbar">
      <label className="search">
        <Search size={17} />
        <input
          aria-label={placeholder}
          placeholder={placeholder}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </label>
      <span>{count}</span>
    </div>
  );
}
function Sessions({ rows, onSelect }) {
  return rows.length ? (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>User</th>
            <th>Device</th>
            <th>Signed in</th>
            <th>Latest state</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id}>
              <td>
                <div className="person">
                  <span className="avatar">{initials(s.name)}</span>
                  <div>
                    <strong>{s.name}</strong>
                    <small>{s.email}</small>
                  </div>
                </div>
              </td>
              <td>{s.device_serial || "Awaiting first sync"}</td>
              <td>{date(s.created_at)}</td>
              <td>
                <Badge
                  tone={
                    s.revoked ? "" : s.last_event === "Lock" ? "amber" : "good"
                  }
                >
                  {s.revoked ? "Revoked" : s.last_event || "Signed in"}
                </Badge>
              </td>
              <td>
                <button
                  className="text-btn"
                  aria-label={`View session for ${s.name}`}
                  onClick={() => onSelect(s)}
                >
                  Details <ChevronRight size={16} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty icon={Clock3} title="No sessions yet">
      New sign-ins will appear here with their device, verification photo, and
      activity.
    </Empty>
  );
}
function Events({ rows, compact = false }) {
  return rows.length ? (
    <div className="event-list">
      {rows.map((e) => {
        const p = e.payload,
          Icon =
            e.kind === "app"
              ? AppWindow
              : e.kind === "browser"
                ? Globe2
                : Clock3;
        return (
          <div className="event" key={e.id}>
            <span className={"event-icon " + e.kind}>
              <Icon size={18} />
            </span>
            <div className="event-copy">
              <strong>{p.AppName || p.Title || p.EventType || p.Domain}</strong>
              <p title={p.Url || p.WindowTitle}>
                {p.Url || p.WindowTitle || `${e.name} · ${p.Hostname}`}
              </p>
              <small>
                {e.name} · {date(e.event_time)}
                {p.EndTimeUtc &&
                  ` · ${Math.max(0, Math.round((Date.parse(p.EndTimeUtc) - Date.parse(p.StartTimeUtc)) / 1000))} seconds`}
              </small>
            </div>
            {!compact && (
              <span className="event-kind">
                {e.kind === "app"
                  ? "App usage"
                  : e.kind === "browser"
                    ? "Browser visit"
                    : "Session event"}
              </span>
            )}
          </div>
        );
      })}
    </div>
  ) : (
    <Empty icon={Activity} title="No activity to show">
      Events appear after a connected agent syncs. Try another filter if you
      already have data.
    </Empty>
  );
}
function Chart({ daily }) {
  const days = Array.from({ length: 7 }, (_, i) =>
    new Date(Date.now() - (6 - i) * 86400000).toISOString().slice(0, 10),
  );
  const max = Math.max(
    1,
    ...days.map((day) =>
      daily.filter((x) => x.day === day).reduce((sum, x) => sum + x.count, 0),
    ),
  );
  return (
    <div className="chart">
      <div className="chart-grid">
        <span>{max}</span>
        <span>{Math.round(max / 2)}</span>
        <span>0</span>
      </div>
      <div className="bars">
        {days.map((day) => (
          <div className="bar-column" key={day}>
            <div className="bar-stack">
              {["session", "browser", "app"].map((kind) => {
                const n =
                  daily.find((x) => x.day === day && x.kind === kind)?.count ||
                  0;
                return (
                  <div
                    key={kind}
                    className={"bar " + kind}
                    title={`${day} · ${kind}: ${n}`}
                    style={{ height: Math.round((n / max) * 130) + "px" }}
                  />
                );
              })}
            </div>
            <small>
              {new Date(day + "T12:00:00Z").toLocaleDateString([], {
                weekday: "short",
              })}
            </small>
          </div>
        ))}
      </div>
    </div>
  );
}
function UserModal({ modal, close, onSave }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <div className="overlay" onClick={close}>
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            await onSave(Object.fromEntries(new FormData(e.target)));
          } catch (e) {
            setError(e.message);
            setBusy(false);
          }
        }}
      >
        <div className="section-heading">
          <h2 id="modal-title">
            {modal.type === "create" ? "Add rental user" : "Reset password"}
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close form"
            onClick={close}
          >
            <X size={20} />
          </button>
        </div>
        <p>
          {modal.type === "create"
            ? "This account can sign in through a monitor agent."
            : "Existing sessions will be revoked after the password is reset."}
        </p>
        {modal.type === "create" && (
          <>
            <label>
              Full name
              <input
                name="name"
                autoFocus
                required
                maxLength={100}
                placeholder="e.g. Alex Morgan"
              />
            </label>
            <label>
              Email address
              <input
                type="email"
                name="email"
                required
                maxLength={254}
                placeholder="alex@example.com"
              />
            </label>
          </>
        )}
        <label>
          {modal.type === "create" ? "Password" : "New password"}
          <input
            type="password"
            name="password"
            required
            minLength={12}
            maxLength={256}
            autoComplete="new-password"
            placeholder="At least 12 characters"
            autoFocus={modal.type !== "create"}
          />
        </label>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy
              ? "Saving…"
              : modal.type === "create"
                ? "Create user"
                : "Reset password"}
          </button>
        </div>
      </form>
    </div>
  );
}
function Setup() {
  const [copied, setCopied] = useState(false);
  const origin = location.origin;
  return (
    <div className="setup-grid">
      <section className="panel setup-card">
        <div className="setup-icon">
          <Monitor size={24} />
        </div>
        <h2>Connect your monitor agent</h2>
        <p>
          Use the replacement portal launcher from your GitHub repository on
          each Windows laptop.
        </p>
        <ol>
          <li>
            <strong>Create a rental user</strong>
            <p>
              Add their name, email, and a password in Users. Share the
              credentials directly with them.
            </p>
          </li>
          <li>
            <strong>Configure the portal URL</strong>
            <div className="code-copy">
              <code>{origin}</code>
              <button
                className="icon-btn"
                aria-label="Copy portal URL"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(origin);
                    setCopied(true);
                  } catch {
                    setCopied(false);
                  }
                }}
              >
                {copied ? <Check size={16} /> : <Copy size={16} />}
              </button>
            </div>
          </li>
          <li>
            <strong>Download the agent configuration</strong>
            <p>
              Download the private configuration file and save it beside{" "}
              <code>run_with_portal.py</code> on an authorized laptop. It
              contains the portal connection settings. Keep it out of source
              control.
            </p>
            <a className="secondary" href="/api/admin/agent-config" download>
              <Download size={16} />
              Download configuration
            </a>
          </li>
          <li>
            <strong>Start the agent</strong>
            <pre>python run_with_portal.py</pre>
            <p>
              The user signs in and the agent captures a verification photo. The
              device appears after its first sync.
            </p>
          </li>
        </ol>
      </section>
      <div>
        <section className="panel setup-card">
          <ShieldCheck size={23} />
          <h2>Built around your data</h2>
          <p>
            Login photos are private. Rental passwords are hashed. Only
            acknowledged activity is removed from the agent's local queue.
          </p>
          <div className="api-row">
            <span>Login</span>
            <code>POST /api/agent/login</code>
          </div>
          <div className="api-row">
            <span>Sync</span>
            <code>POST /api/agent/sync</code>
          </div>
        </section>
        <section className="panel setup-card muted-panel">
          <h3>Before connecting a laptop</h3>
          <p>
            Tell renters what is collected. The agent sends a login photo,
            foreground app and window titles, browser history, and Windows
            session events.
          </p>
          <p>
            Your previous portal's users and activity are not available in this
            replacement.
          </p>
        </section>
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
