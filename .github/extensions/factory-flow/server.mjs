// Loopback HTTP server for one Factory Flow canvas instance.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import { state, runLane, sessionFeed, move, invalidate } from "./data.mjs";

const UI = join(dirname(fileURLToPath(import.meta.url)), "ui");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };

function send(res, status, body) {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
}

async function readJson(req) {
    let raw = "";
    for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 64 * 1024) throw new Error("body too large");
    }
    return raw ? JSON.parse(raw) : {};
}

function openExternal(url) {
    if (!/^(https:\/\/github\.com\/|ghapp:\/\/)/.test(url)) throw new Error("only github.com and ghapp:// links can be opened");
    if (process.platform === "win32") spawn("cmd.exe", ["/c", "start", "", url.replace(/&/g, "^&")], { detached: true, stdio: "ignore", windowsHide: true }).unref();
    else spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
}

export async function startServer(token, { runLocal } = {}) {
    const server = createServer(async (req, res) => {
        try {
            const url = new URL(req.url, "http://127.0.0.1");
            const parts = url.pathname.split("/").filter(Boolean);
            if (parts[0] !== token) { res.writeHead(404); res.end(); return; }
            const route = "/" + parts.slice(1).join("/");

            if (req.method === "GET" && (route === "/" || /^\/(app\.js|app\.css)$/.test(route))) {
                const file = route === "/" ? "index.html" : route.slice(1);
                const body = await readFile(join(UI, file));
                res.writeHead(200, { "Content-Type": TYPES[file.slice(file.lastIndexOf("."))], "Cache-Control": "no-store" });
                res.end(body);
                return;
            }
            if (req.method === "GET" && route === "/api/state") return send(res, 200, await state({ fresh: url.searchParams.has("fresh") }));
            if (req.method === "GET" && route.startsWith("/api/session/")) return send(res, 200, await sessionFeed(route.slice("/api/session/".length)));
            if (req.method === "POST" && route === "/api/run") {
                const { lane, requestId } = await readJson(req);
                const r = await runLane(String(lane), requestId);
                invalidate();
                return send(res, r.status >= 200 && r.status < 300 ? 200 : r.status, r);
            }
            if (req.method === "POST" && route === "/api/run-local") {
                if (!runLocal) return send(res, 501, { error: "local runs unavailable" });
                const { lane } = await readJson(req);
                return send(res, 200, await runLocal(String(lane)));
            }
            if (req.method === "POST" && route === "/api/move") {
                const { number, kind, to } = await readJson(req);
                const r = await move(Number(number), kind, String(to));
                invalidate();
                return send(res, 200, r);
            }
            if (req.method === "POST" && route === "/api/open") {
                const { url: target } = await readJson(req);
                openExternal(String(target));
                return send(res, 200, { ok: true });
            }
            send(res, 404, { error: "not found" });
        } catch (e) {
            send(res, 500, { error: e?.message ?? String(e) });
        }
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    return { server, url: `http://127.0.0.1:${port}/${token}/` };
}
