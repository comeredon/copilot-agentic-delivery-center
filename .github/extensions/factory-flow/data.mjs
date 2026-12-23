// Data layer for the Factory Flow canvas: GitHub (via gh) + Takeoff /api/v1 (via the gh token).
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";

export const REPO = "comeredon/copilot-agentic-delivery-center";
export const REPO_ID = "1348240917";
export const PROJECT_ID = "dc79e14f-5438-5a2f-a969-fae8e41ad830";
const TAKEOFF = "https://api.github.com/takeoff/api/v1";
export const LANES = ["triage", "implement", "review", "repair", "supervisor"];

function gh(args, input) {
    return new Promise((resolve, reject) => {
        const child = execFile("gh", args, { maxBuffer: 32 * 1024 * 1024, timeout: 60_000, windowsHide: true }, (err, stdout, stderr) => {
            if (err) reject(new Error((stderr || err.message || "").toString().trim().slice(0, 500)));
            else resolve(stdout.toString());
        });
        if (input !== undefined) {
            child.stdin.end(input);
        }
    });
}

let token = { value: "", at: 0 };
async function ghToken() {
    if (token.value && Date.now() - token.at < 10 * 60_000) return token.value;
    const value = (await gh(["auth", "token", "--hostname", "github.com"])).trim();
    if (!value) throw new Error("gh auth token returned nothing; run gh auth login");
    token = { value, at: Date.now() };
    return value;
}

export async function takeoff(method, path, body) {
    const auth = await ghToken();
    const res = await fetch(TAKEOFF + path, {
        method,
        headers: {
            Authorization: `Bearer ${auth}`,
            Accept: "application/json",
            "User-Agent": "factory-flow-canvas",
            ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* keep text */ }
    if (res.status === 401) token = { value: "", at: 0 };
    return { status: res.status, body: json ?? text };
}

// ---------- Takeoff: lanes and runs ----------

async function laneAutomations() {
    const r = await takeoff("GET", `/repositories/${REPO_ID}/automations?limit=100`);
    if (r.status !== 200) throw new Error(`Takeoff automations: HTTP ${r.status}`);
    const lanes = {};
    for (const a of r.body.items ?? []) {
        const tag = (a.tags ?? []).find((t) => t.startsWith("factory-lane:"));
        if (!tag || a.deleted || !(a.tags ?? []).includes("factory-manual")) continue;
        lanes[tag.slice("factory-lane:".length)] = a;
    }
    return lanes;
}

async function activity(automationId, cohort, limit) {
    const r = await takeoff("GET", `/repositories/${REPO_ID}/automations/${automationId}/activity?cohort=${cohort}&limit=${limit}`);
    if (r.status !== 200) return { items: [], error: `HTTP ${r.status}` };
    return { items: r.body.items ?? [], error: (r.body.errors ?? []).length ? "partial" : null };
}

function runView(item) {
    if (!item) return null;
    const facts = item.facts ?? {};
    const started = facts.startup?.at ?? facts.admitted?.at ?? item.observedAt;
    const ended = facts.terminal?.at ?? facts.completed?.at ?? null;
    return {
        runId: item.runId,
        sessionId: item.sessionId ?? null,
        state: item.state,
        outcome: item.outcome ?? item.turnOutcome ?? null,
        sessionStatus: item.live?.session?.status ?? null,
        startedAt: started ?? null,
        endedAt: ended,
        updatedAt: item.live?.session?.updatedAt ?? item.observedAt ?? null,
        source: item.source ?? null,
    };
}

async function laneState() {
    const autos = await laneAutomations();
    const out = [];
    await Promise.all(LANES.map(async (lane) => {
        const a = autos[lane];
        if (!a) { out.push({ lane, missing: true }); return; }
        const [cur, done] = await Promise.all([activity(a.id, "current", 5), activity(a.id, "terminal", 5)]);
        const current = cur.items.map(runView).filter((r) => r && r.sessionStatus !== "idle" && r.sessionStatus !== "stopped");
        if (current[0]?.sessionId) {
            try {
                const f = await sessionFeed(current[0].sessionId);
                const steps = f.messages.filter((m) => m.role === "assistant").flatMap((m) => m.steps);
                const last = steps[steps.length - 1];
                current[0].step = last ? (last.kind === "delegate" ? `→ ${last.agent}: ${last.detail}` : last.kind === "tool" ? `${last.name}: ${last.detail}` : last.text).slice(0, 160) : null;
                current[0].stepCount = steps.filter((s) => s.kind !== "text").length;
                current[0].delegates = [...new Set(steps.filter((s) => s.kind === "delegate").map((s) => s.agent))];
                current[0].activeDelegates = steps.filter((s) => s.kind === "delegate" && s.status && s.status !== "completed" && s.status !== "failed").map((s) => s.agent);
            } catch { /* step is optional */ }
        }
        const recent = done.items.map(runView);
        const idleCurrent = cur.items.map(runView).filter((r) => r && (r.sessionStatus === "idle" || r.sessionStatus === "stopped"));
        out.push({
            lane,
            id: a.id,
            name: a.name,
            enabled: a.enabled,
            generation: a.generation,
            revisionId: a.activeRevisionId ?? a.revisionId,
            running: current,
            recent: [...idleCurrent, ...recent].slice(0, 5),
            lastRun: a.lastRun ?? null,
            partial: cur.error || done.error || null,
        });
    }));
    out.sort((x, y) => LANES.indexOf(x.lane) - LANES.indexOf(y.lane));
    return out;
}

export async function runLane(lane, requestId) {
    const autos = await laneAutomations();
    const a = autos[lane];
    if (!a) throw new Error(`No manual lane "${lane}" found`);
    const r = await takeoff("POST", `/repositories/${REPO_ID}/automations/${a.id}/runs`, { requestId: requestId || randomUUID() });
    return { status: r.status, body: r.body };
}

// ---------- Takeoff: follow a session ----------

function textOf(m) {
    const c = m.content ?? m.text ?? "";
    if (typeof c === "string") return c;
    if (c && typeof c === "object" && typeof c.text === "string") return c.text;
    if (Array.isArray(c)) return c.map((p) => (typeof p === "string" ? p : p?.text ?? "")).join("");
    return "";
}

export async function sessionFeed(sessionId) {
    if (!/^[0-9a-f-]{36}$/i.test(sessionId)) throw new Error("bad session id");
    const r = await takeoff("GET", `/sessions/${sessionId}`);
    if (r.status !== 200) throw new Error(`Takeoff session: HTTP ${r.status}`);
    const msgs = (r.body.messages ?? []).map((m) => {
        const toolsById = new Map((m.tools ?? []).map((t) => [t.id, t]));
        const steps = [];
        for (const p of m.parts ?? []) {
            if (p.kind === "text" && p.text) steps.push({ kind: "text", text: p.text.slice(0, 2000) });
            else if (p.kind === "tool") {
                const t = toolsById.get(p.toolId);
                if (!t) continue;
                const i = t.input ?? {};
                if (t.name === "task") {
                    steps.push({ kind: "delegate", name: "task", agent: String(i.agent_type ?? i.agentType ?? "agent"), status: t.status ?? null, detail: String(i.description ?? i.name ?? "").slice(0, 300) });
                    continue;
                }
                const detail = i.description ?? i.title ?? i.summary ?? i.command ?? i.path ?? i.skill ?? i.query ?? i.pattern ?? "";
                steps.push({ kind: "tool", name: t.name, status: t.status ?? null, detail: String(detail).slice(0, 300) });
            }
        }
        if (!steps.length) {
            const text = textOf(m);
            if (text) steps.push({ kind: "text", text: text.slice(0, 2000) });
        }
        return { role: m.role ?? "event", at: m.createdAt ?? m.timestamp ?? null, steps };
    }).filter((m) => m.steps.length);
    return {
        status: r.body.session?.status ?? null,
        title: r.body.session?.title ?? null,
        messages: msgs.slice(-40),
        link: `ghapp://cloud-projects/projects/${PROJECT_ID}/sessions/${sessionId}`,
    };
}

// ---------- GitHub: pipeline items ----------

const ITEM_FIELDS = `
  number title url state createdAt updatedAt
  labels(first: 30) { nodes { name } }
  comments(last: 40) { nodes { body createdAt url } }
`;

const QUERY = `
query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    issues(states: OPEN, first: 60, orderBy: {field: CREATED_AT, direction: ASC}) { nodes { ${ITEM_FIELDS} } }
    closed: issues(states: CLOSED, first: 15, orderBy: {field: UPDATED_AT, direction: DESC}, labels: ["factory:ready","factory:triage","factory"]) { nodes { ${ITEM_FIELDS} closedAt } }
    pullRequests(states: [OPEN, MERGED, CLOSED], first: 30, orderBy: {field: UPDATED_AT, direction: DESC}) {
      nodes {
        ${ITEM_FIELDS} isDraft mergedAt closedAt headRefName
        reviews(last: 10) { nodes { body state submittedAt url } }
        closingIssuesReferences(first: 5) { nodes { number } }
        commits(last: 1) { nodes { commit { oid statusCheckRollup { state } } } }
      }
    }
  }
}`;

const MARKER = /^<!--\s*factory:([a-z]+)(?::(start|done))?(?:\s+head=([0-9a-f]+))?\s*-->/;

function events(node) {
    const list = [];
    for (const c of node.comments?.nodes ?? []) {
        const m = MARKER.exec(c.body ?? "");
        if (!m) continue;
        list.push({ lane: m[1], kind: m[2] ?? "note", at: c.createdAt, url: c.url, text: c.body.replace(MARKER, "").trim().slice(0, 3000) });
    }
    for (const r of node.reviews?.nodes ?? []) {
        const m = MARKER.exec(r.body ?? "");
        if (!m) continue;
        const verdict = /Verdict:\s*(PASS|CHANGES)/i.exec(r.body)?.[1]?.toUpperCase() ?? null;
        list.push({ lane: m[1], kind: "review", verdict, at: r.submittedAt, url: r.url, text: r.body.replace(MARKER, "").trim().slice(0, 3000) });
    }
    list.sort((a, b) => (a.at < b.at ? -1 : 1));
    return list;
}

function stageOf(item) {
    const L = new Set(item.labels);
    if (item.kind === "pr") {
        if (item.state === "MERGED") return "done";
        if (item.state === "CLOSED") return null;
        if (L.has("factory:working")) return "working";
        if (L.has("factory:hold") || L.has("factory:blocked")) return "blocked";
        if (item.checks === "FAILURE" || item.checks === "ERROR") return "failing";
        if (L.has("factory:changes")) return "changes";
        if (L.has("factory:reviewed")) return "approved";
        return "review";
    }
    if (item.state === "CLOSED") return "done";
    if (L.has("factory:working")) return "working";
    if (L.has("factory:hold") || L.has("factory:blocked") || L.has("factory:needs-info") || L.has("factory:split")) return "blocked";
    if (L.has("factory:ready")) return "ready";
    if (L.has("factory:triage")) return "triage";
    return "backlog";
}

function workingLane(evts) {
    const starts = {};
    for (const e of evts) {
        if (e.kind === "start") starts[e.lane] = e;
        if (e.kind === "done") delete starts[e.lane];
    }
    const open = Object.values(starts).sort((a, b) => (a.at < b.at ? 1 : -1));
    return open[0] ?? null;
}

async function pipeline() {
    const [owner, name] = REPO.split("/");
    const raw = await gh(["api", "graphql", "-f", `query=${QUERY}`, "-F", `owner=${owner}`, "-F", `name=${name}`]);
    const repo = JSON.parse(raw).data.repository;
    const items = [];
    const prByIssue = {};
    const seen = new Set();
    for (const p of repo.pullRequests.nodes) {
        const labels = p.labels.nodes.map((l) => l.name);
        if (!labels.includes("factory") && !labels.some((l) => l.startsWith("factory:"))) continue;
        const evts = events(p);
        const item = {
            kind: "pr", number: p.number, title: p.title, url: p.url, state: p.state, labels,
            createdAt: p.createdAt, updatedAt: p.updatedAt, closedAt: p.mergedAt ?? p.closedAt,
            branch: p.headRefName, isDraft: p.isDraft,
            checks: p.commits.nodes[0]?.commit.statusCheckRollup?.state ?? null,
            head: p.commits.nodes[0]?.commit.oid?.slice(0, 7) ?? null,
            issues: p.closingIssuesReferences.nodes.map((n) => n.number),
            events: evts,
        };
        if (item.state === "MERGED" && Date.now() - Date.parse(item.closedAt) > 7 * 864e5) continue;
        item.stage = stageOf(item);
        if (!item.stage) continue;
        item.workingBy = item.stage === "working" ? workingLane(evts) : null;
        for (const n of item.issues) (prByIssue[n] ??= []).push({ number: p.number, state: p.state, url: p.url, checks: item.checks });
        items.push(item);
    }
    for (const i of [...repo.issues.nodes, ...repo.closed.nodes]) {
        if (seen.has(i.number)) continue;
        seen.add(i.number);
        const labels = i.labels.nodes.map((l) => l.name);
        const evts = events(i);
        const item = {
            kind: "issue", number: i.number, title: i.title, url: i.url, state: i.state, labels,
            createdAt: i.createdAt, updatedAt: i.updatedAt, closedAt: i.closedAt ?? null, events: evts,
        };
        if (item.state === "CLOSED" && (!i.closedAt || Date.now() - Date.parse(i.closedAt) > 7 * 864e5)) continue;
        item.stage = stageOf(item);
        item.workingBy = item.stage === "working" ? workingLane(evts) : null;
        item.prs = prByIssue[i.number] ?? [];
        if (item.stage === "backlog" && item.prs.some((p) => p.state === "OPEN")) item.stage = "inpr";
        items.push(item);
    }
    return items;
}

// ---------- GitHub: manual moves ----------

const MOVES = {
    triage: { add: ["factory:triage"], remove: ["factory:needs-info", "factory:blocked", "factory:split"] },
    ready: { add: ["factory:ready"], remove: ["factory:triage", "factory:needs-info", "factory:blocked", "factory:split"] },
    hold: { add: ["factory:hold"], remove: [] },
    release: { add: [], remove: ["factory:hold", "factory:blocked", "factory:working"] },
    rereview: { add: [], remove: ["factory:reviewed", "factory:changes"] },
    backlog: { add: [], remove: ["factory:triage", "factory:ready", "factory:needs-info", "factory:split", "factory:blocked", "factory:hold"] },
};

export async function move(number, kind, to) {
    const m = MOVES[to];
    if (!m || !Number.isInteger(number) || number <= 0) throw new Error("invalid move");
    const args = [kind === "pr" ? "pr" : "issue", "edit", String(number), "-R", REPO];
    for (const l of m.add) args.push("--add-label", l);
    for (const l of m.remove) args.push("--remove-label", l);
    if (args.length === 5) return { ok: true };
    await gh(args);
    return { ok: true };
}

// ---------- Aggregate ----------

let cache = { at: 0, value: null, pending: null };
export async function state({ fresh = false } = {}) {
    if (!fresh && cache.value && Date.now() - cache.at < 8000) return cache.value;
    if (cache.pending) return cache.pending;
    cache.pending = (async () => {
        const errors = [];
        const [lanes, items] = await Promise.all([
            laneState().catch((e) => { errors.push(`Takeoff: ${e.message}`); return []; }),
            pipeline().catch((e) => { errors.push(`GitHub: ${e.message}`); return []; }),
        ]);
        const value = { at: new Date().toISOString(), repo: REPO, projectId: PROJECT_ID, lanes, items, errors };
        cache = { at: Date.now(), value, pending: null };
        return value;
    })().finally(() => { cache.pending = null; });
    return cache.pending;
}

export function invalidate() { cache.at = 0; }
