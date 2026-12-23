const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const AGENTS = {
  triage: { icon: "🧭", verb: "Triages new issues into buildable specs", crew: ["requirements-planner", "architecture-reviewer", "threat-modeler"] },
  implement: { icon: "🔧", verb: "Hands the issue to your delivery-orchestrator", lead: "delivery-orchestrator", crew: ["requirements-planner", "dotnet-implementer", "blazor-specialist", "test-engineer", "code-review", "threat-modeler", "quality-verifier"] },
  review: { icon: "🔍", verb: "Independently reviews factory PRs", crew: ["code-review", "threat-modeler", "architecture-reviewer", "quality-verifier"] },
  repair: { icon: "🩺", verb: "Hands failing PRs to your repair-orchestrator", lead: "repair-orchestrator", crew: ["dotnet-implementer", "blazor-specialist", "test-engineer", "architecture-reviewer", "quality-verifier"] },
  supervisor: { icon: "🛰️", verb: "Pipeline health and release readiness", crew: ["release-orchestrator", "github-project-curator"] },
};
const COLUMNS = [
  { id: "backlog", name: "Backlog", owner: "You pick what enters the factory" },
  { id: "triage", name: "Triage", owner: "🧭 triage agent", lane: "triage" },
  { id: "ready", name: "Ready to build", owner: "🔧 implement agent", lane: "implement" },
  { id: "working", name: "Agent working", owner: "live" },
  { id: "review", name: "In review", owner: "🔍 review agent", lane: "review" },
  { id: "failing", name: "CI failing", owner: "🩺 repair agent", lane: "repair" },
  { id: "changes", name: "Changes requested", owner: "🔧 implement agent", lane: "implement" },
  { id: "approved", name: "Ready to merge", owner: "You merge" },
  { id: "blocked", name: "Blocked / needs you", owner: "You decide" },
  { id: "done", name: "Done (7 days)", owner: "" },
];

let S = null;
let prevStage = new Map();
let pendingRun = {};     // lane -> requestId kept for safe retry after a 5xx / network failure
let busy = new Set();
let drawer = null;       // { type: "session", id, lane } | { type: "item", key }
let drawerTimer = null;
let pollTimer = null;

function ago(iso) {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return `${Math.floor(s)}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
function dur(iso) {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  return s < 60 ? `${Math.floor(s)}s` : s < 3600 ? `${Math.floor(s / 60)}m ${Math.floor(s % 60)}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add("hidden"), 3500);
}
async function api(path, body) {
  const res = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, body: json };
}
function openUrl(url) { api("api/open", { url }).then((r) => r.status !== 200 && toast(r.body?.error ?? "Couldn't open link")); }

// ---------- load ----------
async function load(fresh = false) {
  try {
    const r = await api(`api/state${fresh ? "?fresh=1" : ""}`);
    if (r.status !== 200) throw new Error(r.body?.error ?? `HTTP ${r.status}`);
    S = r.body;
    render();
  } catch (e) {
    $("#errors").innerHTML = `<div class="err">Couldn't load: ${esc(e.message)}</div>`;
  }
  schedule();
}
function schedule() {
  clearTimeout(pollTimer);
  const anyRunning = S?.lanes?.some((l) => l.running?.length) || S?.items?.some((i) => i.stage === "working");
  pollTimer = setTimeout(() => load(), anyRunning ? 5000 : 15000);
}

// ---------- render ----------
function render() {
  $("#repo").innerHTML = `${esc(S.repo)} · manual Takeoff lanes · <span class="link" data-open="ghapp://cloud-projects/projects/${esc(S.projectId)}?tab=automations">Open in Cloud Projects</span>`;
  $("#updated").textContent = `Updated ${new Date(S.at).toLocaleTimeString()}`;
  $("#errors").innerHTML = (S.errors ?? []).map((e) => `<div class="err">${esc(e)}</div>`).join("");
  renderAgents();
  renderBoard();
  renderFeed();
  if (drawer?.type === "item") renderItemDrawer();
}

function laneTarget(lane) {
  return (S.items ?? []).find((i) => i.workingBy?.lane === lane) ?? null;
}

function renderAgents() {
  $("#agents").innerHTML = (S.lanes ?? []).map((l) => {
    const a = AGENTS[l.lane] ?? { icon: "🤖", verb: "" };
    if (l.missing) return `<div class="agent"><div class="agenthead"><div class="avatar">${a.icon}</div><div class="agentname">${esc(l.lane)}</div></div><div class="agentstatus err">Lane not found in Takeoff</div></div>`;
    const run = l.running?.[0];
    const target = laneTarget(l.lane);
    const last = l.recent?.[0];
    let status;
    if (run) {
      status = `<div><span class="dot run"></span><b>Working</b> · ${dur(run.startedAt)}${run.stepCount ? ` · ${run.stepCount} steps` : ""}</div>` +
        `<div class="sub">${target ? `on <span class="link" data-item="${target.kind}-${target.number}">#${target.number} ${esc(target.title).slice(0, 40)}</span>` : run.state === "startup" ? "starting sandbox…" : "looking for work…"}</div>` +
        (run.step ? `<div class="sub step1">▸ ${esc(run.step)}</div>` : "");
    } else if (last) {
      const bad = last.outcome && last.outcome !== "completed";
      status = `<div><span class="dot ${bad ? "bad" : "ok"}"></span>Idle · last run ${esc(last.outcome ?? last.sessionStatus ?? "finished")}</div><div class="sub">${ago(last.updatedAt ?? last.startedAt)}</div>`;
    } else {
      status = `<div><span class="dot"></span>Idle · never run</div><div class="sub">${esc(a.verb)}</div>`;
    }
    const follow = run?.sessionId ?? last?.sessionId;
    const lastDone = (S.items ?? []).flatMap((i) => i.events ?? []).filter((e) => e.lane === l.lane && e.kind === "done").sort((x, y) => (x.at < y.at ? 1 : -1))[0];
    const chain = /Agents used:\s*(.+)/i.exec(lastDone?.text ?? "")?.[1] ?? "";
    const used = new Set([...(run?.delegates ?? []), ...(run ? [] : chain.split(/\s*(?:->|→|,)\s*/).map((x) => x.replace(/[`*]/g, "").trim()).filter(Boolean))]);
    const active = new Set(run?.activeDelegates ?? []);
    const crew = `<div class="crew">${a.lead ? `<span class="chip lead ${active.has(a.lead) ? "blue live" : used.has(a.lead) ? "green" : ""}" title="This lane hands the whole job to your repo agent">${active.has(a.lead) ? '<span class="dot run"></span>' : "★ "}${esc(a.lead)}</span>` : ""}${(a.crew ?? []).map((c) => `<span class="chip ${active.has(c) ? "blue live" : used.has(c) ? "green" : ""}">${active.has(c) ? '<span class="dot run"></span>' : ""}${esc(c)}</span>`).join("")}</div>`;
    return `<div class="agent ${run ? "running" : ""}">
      <div class="agenthead"><div class="avatar">${a.icon}</div><div><div class="agentname">${esc(l.lane)} agent</div><div class="sub">${esc(a.verb)}</div></div></div>
      <div class="agentstatus">${status}</div>
      ${crew}
      <div class="agentacts">
        <button class="btn primary small" data-run="${esc(l.lane)}" ${busy.has("run:" + l.lane) ? "disabled" : ""}>${busy.has("run:" + l.lane) ? "Starting…" : "▶ Run in cloud"}</button>
        <button class="btn small" data-runlocal="${esc(l.lane)}" title="Starts the local automation in the GitHub Copilot app (a new session in a worktree on this machine)" ${busy.has("local:" + l.lane) ? "disabled" : ""}>${busy.has("local:" + l.lane) ? "Requesting…" : "💻 Run locally"}</button>
        ${follow ? `<button class="btn small" data-follow="${esc(follow)}" data-lane="${esc(l.lane)}">${run ? "Follow live" : "Last run"}</button>` : ""}
      </div>
    </div>`;
  }).join("");
}

function chip(label) {
  const map = { "factory:working": "blue", "factory:ready": "green", "factory:reviewed": "green", "factory:changes": "yellow", "factory:blocked": "red", "factory:hold": "red", "factory:needs-info": "yellow", "factory:triage": "purple", "factory:split": "yellow", factory: "purple", bug: "red" };
  return `<span class="chip ${map[label] ?? ""}">${esc(label)}</span>`;
}

function cardActions(i) {
  const btn = (to, text) => `<button class="btn small" data-move="${to}" data-num="${i.number}" data-kind="${i.kind}">${text}</button>`;
  const acts = [];
  if (i.stage === "backlog") acts.push(btn("triage", "→ Send to triage"));
  if (i.stage === "triage") acts.push(btn("ready", "Skip to ready"), btn("backlog", "Back to backlog"));
  if (i.stage === "ready") acts.push(btn("hold", "Hold"));
  if (i.stage === "blocked") acts.push(btn("release", "Release"), i.kind === "issue" ? btn("triage", "Re-triage") : "");
  if (i.stage === "approved") acts.push(`<button class="btn small primary" data-open="${esc(i.url)}">Open PR to merge</button>`, btn("rereview", "Re-review"));
  if (i.stage === "changes" || i.stage === "review" || i.stage === "failing") acts.push(btn("hold", "Hold"));
  return acts.filter(Boolean).join("");
}

function lastEvent(i) {
  const e = i.events?.[i.events.length - 1];
  if (!e) return "";
  const what = e.kind === "start" ? "picked up" : e.kind === "done" ? (/⛔/.test(e.text) ? "blocked" : "finished") : e.kind === "review" ? `review: ${e.verdict ?? "posted"}` : "note";
  return `<div class="lastevt">${AGENTS[e.lane]?.icon ?? "🤖"} ${esc(e.lane)} ${what} · ${ago(e.at)}</div>`;
}

function renderBoard() {
  const by = Object.fromEntries(COLUMNS.map((c) => [c.id, []]));
  for (const i of S.items ?? []) if (by[i.stage]) by[i.stage].push(i);
  by.backlog.sort((a, b) => (b.labels.includes("bug") - a.labels.includes("bug")) || a.number - b.number);
  by.done.sort((a, b) => (a.closedAt < b.closedAt ? 1 : -1));
  const running = new Set((S.lanes ?? []).filter((l) => l.running?.length).map((l) => l.lane));
  const nextStage = new Map();
  $("#board").innerHTML = COLUMNS.map((c) => {
    const items = by[c.id];
    const hot = c.id === "working" ? items.length > 0 : c.lane && running.has(c.lane);
    return `<div class="col ${hot ? "hot" : ""}">
      <div class="colhead"><div class="colname"><span>${esc(c.name)}</span><span class="sub">${items.length}</span></div><div class="colowner">${esc(c.owner)}</div></div>
      <div class="cards">${items.length ? items.map((i) => {
        const key = `${i.kind}-${i.number}`;
        nextStage.set(key, i.stage);
        const moved = prevStage.size && prevStage.get(key) !== i.stage;
        const checks = i.kind === "pr" && i.checks ? `<span class="chip ${i.checks === "SUCCESS" ? "green" : i.checks === "FAILURE" || i.checks === "ERROR" ? "red" : "yellow"}">CI ${esc(i.checks.toLowerCase())}</span>` : "";
        const prs = i.kind === "issue" && i.prs?.length ? i.prs.map((p) => `<span class="chip purple">PR #${p.number}</span>`).join("") : "";
        const fixes = i.kind === "pr" && i.issues?.length ? `<span class="chip">fixes #${i.issues.join(", #")}</span>` : "";
        const labels = i.labels.filter((l) => l !== "factory:working").slice(0, 4).map(chip).join("");
        const wb = i.workingBy ? `<div class="workingby"><span class="dot run"></span>${AGENTS[i.workingBy.lane]?.icon ?? "🤖"} ${esc(i.workingBy.lane)} agent${/\(local run\)/.test(i.workingBy.text ?? "") ? " · 💻 local" : " · ☁️ cloud"} · ${dur(i.workingBy.at)}</div>` : "";
        return `<div class="card ${moved ? "moved" : ""} ${i.stage === "working" ? "working" : ""}" data-item="${key}">
          <div class="cardtop"><span class="num">${i.kind === "pr" ? "⇄" : "◎"} #${i.number}</span><span class="cardtitle">${esc(i.title)}</span></div>
          <div class="chips">${labels}${checks}${prs}${fixes}</div>
          ${wb}${!wb ? lastEvent(i) : ""}
          <div class="cardacts">${cardActions(i)}</div>
        </div>`;
      }).join("") : `<div class="empty">—</div>`}</div>
    </div>`;
  }).join("");
  prevStage = nextStage;
}

function renderFeed() {
  const all = [];
  for (const i of S.items ?? []) for (const e of i.events ?? []) all.push({ ...e, item: i });
  all.sort((a, b) => (a.at < b.at ? 1 : -1));
  $("#feed").innerHTML = all.length ? all.slice(0, 40).map((e) => {
    const what = e.kind === "start" ? "picked up" : e.kind === "done" ? (/⛔/.test(e.text) ? "blocked on" : "finished") : e.kind === "review" ? `reviewed (${e.verdict ?? "?"})` : "updated";
    return `<div class="evt" data-item="${e.item.kind}-${e.item.number}">
      <div class="evtline"><span>${AGENTS[e.lane]?.icon ?? "🤖"}</span><span><b>${esc(e.lane)}</b> ${what} #${e.item.number}</span><span class="evttime">${ago(e.at)}</span></div>
      <div class="sub">${esc(e.item.title).slice(0, 70)}</div>
    </div>`;
  }).join("") : `<div class="empty">No agent activity yet. Send an issue to triage, then click ▶ Run in cloud or 💻 Run locally on the triage agent.</div>`;
}

// ---------- drawer ----------
function openDrawer(d) {
  drawer = d;
  $("#drawer").classList.remove("hidden");
  clearInterval(drawerTimer);
  if (d.type === "session") {
    renderSessionDrawer();
    drawerTimer = setInterval(renderSessionDrawer, 5000);
  } else renderItemDrawer();
}
function closeDrawer() { drawer = null; clearInterval(drawerTimer); $("#drawer").classList.add("hidden"); }

async function renderSessionDrawer() {
  if (drawer?.type !== "session") return;
  const { id, lane } = drawer;
  const a = AGENTS[lane] ?? { icon: "🤖" };
  const r = await api(`api/session/${id}`);
  if (drawer?.id !== id) return;
  const body = $("#drawerbody");
  const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 40;
  if (r.status !== 200) { body.innerHTML = `<div class="err">${esc(r.body?.error ?? "Couldn't read session")}</div>`; return; }
  const f = r.body;
  $("#drawertitle").innerHTML = `<b>${a.icon} ${esc(lane)} agent</b> <span class="sub">· session ${f.status === "running" ? '<span class="dot run"></span>running' : esc(f.status ?? "")}</span><br><span class="link sub" data-open="${esc(f.link)}">Open full session in Cloud Projects</span>`;
  // Skip Takeoff's "Ready." handshake; the lane prompt (first real user turn) is collapsed.
  const msgs = f.messages.slice(2);
  body.innerHTML = msgs.map((m, idx) => {
    if (m.role === "user") {
      const text = m.steps.map((s) => s.text ?? "").join("\n");
      return `<details class="msg user"><summary class="role">${idx === 0 ? "Lane instructions" : "Message"}</summary><pre class="body">${esc(text)}</pre></details>`;
    }
    return `<div class="msg assistant"><div class="role">${a.icon} ${esc(lane)} agent${m.at ? ` · ${ago(m.at)}` : ""}</div>${m.steps.map((s) => s.kind === "delegate"
      ? `<div class="step delegate"><span class="chip blue">→ ${esc(s.agent)}</span><span class="sub">${esc(s.detail)}</span>${s.status && s.status !== "completed" ? ` <span class="chip ${s.status === "failed" ? "red" : "yellow"}">${esc(s.status)}</span>` : ""}</div>`
      : s.kind === "tool"
      ? `<div class="step"><span class="tool">${esc(s.name)}</span><span class="sub">${esc(s.detail)}</span>${s.status && s.status !== "completed" ? ` <span class="chip ${s.status === "failed" ? "red" : "blue"}">${esc(s.status)}</span>` : ""}</div>`
      : `<div class="say">${esc(s.text)}</div>`).join("")}</div>`;
  }).join("") || `<div class="empty">Waiting for the agent to start…</div>`;
  if (atBottom) body.scrollTop = body.scrollHeight;
}

function renderItemDrawer() {
  const i = (S.items ?? []).find((x) => `${x.kind}-${x.number}` === drawer.key);
  if (!i) { $("#drawerbody").innerHTML = `<div class="empty">Item no longer on the board.</div>`; return; }
  $("#drawertitle").innerHTML = `<b>${i.kind === "pr" ? "PR" : "Issue"} #${i.number}</b> ${esc(i.title)}<br><span class="link sub" data-open="${esc(i.url)}">Open on GitHub</span>`;
  const links = [
    ...(i.prs ?? []).map((p) => `<span class="link" data-open="${esc(p.url)}">PR #${p.number} (${esc(p.state.toLowerCase())}${p.checks ? `, CI ${esc(p.checks.toLowerCase())}` : ""})</span>`),
    i.branch ? `branch <code>${esc(i.branch)}</code>` : "",
    i.checks ? `CI ${esc(i.checks.toLowerCase())}` : "",
  ].filter(Boolean).join(" · ");
  const tl = (i.events ?? []).map((e) => {
    const cls = e.kind === "done" && /⛔/.test(e.text) ? "blocked" : e.kind;
    const what = e.kind === "start" ? "picked up" : e.kind === "done" ? "finished" : e.kind === "review" ? `review · ${e.verdict ?? ""}` : "note";
    return `<div class="tlitem ${cls}"><div><b>${AGENTS[e.lane]?.icon ?? "🤖"} ${esc(e.lane)} agent</b> ${what} <span class="sub">· ${ago(e.at)}</span> <span class="link sub" data-open="${esc(e.url)}">view</span></div><pre class="body">${esc(e.text)}</pre></div>`;
  }).join("");
  $("#drawerbody").innerHTML = `<div class="chips">${i.labels.map(chip).join("")}</div><div style="margin:8px 0">${links}</div>
    <div class="cardacts" style="margin-bottom:12px">${cardActions(i)}</div>
    ${tl ? `<div class="tl">${tl}</div>` : `<div class="empty">No factory agent has touched this yet.</div>`}`;
}

// ---------- actions ----------
async function runNow(lane) {
  const key = "run:" + lane;
  if (busy.has(key)) return;
  busy.add(key); renderAgents();
  pendingRun[lane] ??= crypto.randomUUID();
  try {
    const r = await api("api/run", { lane, requestId: pendingRun[lane] });
    if (r.status === 200) { delete pendingRun[lane]; toast(`${lane} agent started`); }
    else if (r.status >= 400 && r.status < 500) { delete pendingRun[lane]; toast(`Refused: ${r.body?.body?.error?.message ?? r.body?.error ?? r.status}`); }
    else toast(`Uncertain (${r.status}); click again to retry the same run safely`);
  } catch { toast("No response; click again to retry the same run safely"); }
  busy.delete(key);
  await load(true);
}
async function runLocal(lane) {
  const key = "local:" + lane;
  if (busy.has(key)) return;
  busy.add(key); renderAgents();
  try {
    const r = await api("api/run-local", { lane });
    toast(r.status === 200 ? `Local ${lane} run requested; it appears as a new session in the app sidebar` : `Couldn't request: ${r.body?.error ?? r.status}`);
  } catch { toast("No response from the canvas"); }
  busy.delete(key);
  renderAgents();
}
async function moveItem(el) {
  el.disabled = true;
  const r = await api("api/move", { number: Number(el.dataset.num), kind: el.dataset.kind, to: el.dataset.move });
  toast(r.status === 200 ? `#${el.dataset.num} moved` : `Couldn't move: ${r.body?.error ?? r.status}`);
  await load(true);
}

document.addEventListener("click", (ev) => {
  const t = ev.target.closest("[data-run],[data-runlocal],[data-follow],[data-move],[data-open],[data-item]");
  if (!t) return;
  if (t.dataset.run) return runNow(t.dataset.run);
  if (t.dataset.runlocal) return runLocal(t.dataset.runlocal);
  if (t.dataset.follow) return openDrawer({ type: "session", id: t.dataset.follow, lane: t.dataset.lane });
  if (t.dataset.move) { ev.stopPropagation(); return moveItem(t); }
  if (t.dataset.open) { ev.stopPropagation(); return openUrl(t.dataset.open); }
  if (t.dataset.item) return openDrawer({ type: "item", key: t.dataset.item });
});
$("#refresh").addEventListener("click", () => load(true));
$("#drawerclose").addEventListener("click", closeDrawer);
document.addEventListener("keydown", (e) => e.key === "Escape" && closeDrawer());
setInterval(() => { if (S) { renderAgents(); } }, 1000);
load();
