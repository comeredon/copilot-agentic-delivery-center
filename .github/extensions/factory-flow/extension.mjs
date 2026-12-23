// Extension: factory-flow
// Visual flow board for the manual Takeoff agent factory.
import { randomBytes } from "node:crypto";
import { joinSession, createCanvas, CanvasError } from "@microsoft/copilot-sdk/extension";
import manifest from "./extension.json" with { type: "json" };
import { startServer } from "./server.mjs";
import { state, runLane, invalidate } from "./data.mjs";

const servers = new Map();

const actionHandlers = {
    get_state: async () => {
        const s = await state({ fresh: true });
        const stages = {};
        for (const i of s.items) (stages[i.stage] ??= []).push(`${i.kind === "pr" ? "PR" : "#"}${i.number} ${i.title}${i.workingBy ? ` [${i.workingBy.lane} working]` : ""}`);
        return {
            at: s.at,
            lanes: s.lanes.map((l) => ({ lane: l.lane, running: l.running?.length ?? 0, lastOutcome: l.recent?.[0]?.outcome ?? null, missing: !!l.missing })),
            stages,
            errors: s.errors,
        };
    },
    run_lane: async (ctx) => {
        const r = await runLane(ctx.input.lane, ctx.input.requestId);
        invalidate();
        if (r.status < 200 || r.status >= 300) throw new CanvasError("run_failed", `Takeoff answered HTTP ${r.status}`);
        return { started: true, lane: ctx.input.lane, runId: r.body?.id ?? null };
    },
};

const [declaration] = manifest.canvases;

await joinSession({
    canvases: { definitions: [
        createCanvas({
            ...declaration,
            actions: declaration.actions?.map((action) => {
                const handler = actionHandlers[action.name];
                if (typeof handler !== "function") throw new Error(`No handler for action "${action.name}"`);
                return { ...action, handler };
            }),
            open: async (ctx) => {
                let entry = servers.get(ctx.instanceId);
                if (!entry) {
                    entry = await startServer(randomBytes(16).toString("hex"));
                    servers.set(ctx.instanceId, entry);
                }
                return { title: "Factory Flow", url: entry.url };
            },
            onClose: async (ctx) => {
                const entry = servers.get(ctx.instanceId);
                if (entry) {
                    servers.delete(ctx.instanceId);
                    await new Promise((resolve) => entry.server.close(() => resolve()));
                }
            },
        }),
    ] },
});
