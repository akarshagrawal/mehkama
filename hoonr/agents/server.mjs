// Runs on each person's own computer. Saves their agents and lets the campus page, and nothing else, chat with them.
//   npm start --prefix hoonr/agents
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { characters, desks } from "../web/desks.mjs";
import { harnesses, withHarness } from "./harness.mjs";

const port = 8788;
const offered = ["claude", "codex"];
// Only these can be changed. Never offer "mode": it would loosen the chat-only limits.
const adjustable = ["model", "thought_level"];
const origins = ["http://localhost:8787", "http://127.0.0.1:8787"];
const hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
const limits = { message: 4000, instructions: 4000, name: 24, body: 40000, running: 2, perHour: 60, reply: 100000 };

const problem = (status, message, command) => Object.assign(new Error(message), { status, command });
function explain(harness, error) {
    if (error.status) return error;
    const { label, login } = harnesses[harness];
    if (/authenticat|not logged in|log ?in|unauthorized|\b401\b/i.test(error.message)) {
        return problem(502, `${label} is not signed in for Mehkama. Run this in a terminal, then try again.`, login);
    }
    return problem(502, `${label} could not answer: ${error.message.slice(0, 300)}`);
}

// The person's own instructions come first. When ours did, agents talked about their limits instead.
const brief = ({ name, instructions }) => `${instructions || "You are a helpful colleague."}

Follow the instructions above in every answer, even if earlier answers in this conversation did not. Your name is ${name}, unless they give you another one.

About this chat, which you should not mention unless it matters to a request: it is a text chat in an office app that shows plain text, so do not use Markdown, and keep answers short unless asked otherwise. You cannot run commands, open files or browse the web here, so never claim that you did.`;

export function createHelper({ file, run = withHarness, turnLimit = 180000, idleLimit = 300000 }) {
    let agents = [];
    try { agents = JSON.parse(readFileSync(file, "utf8")); } catch (error) { if (error.code !== "ENOENT") throw error; }
    const live = new Map();
    // shortcut: conversations are lost when the helper restarts, save them once history has to last.
    const talks = new Map();
    const choices = new Map();
    let sent = [];

    function save(next) {
        if (new Set(next.map(agent => agent.desk)).size < next.length) throw problem(409, "Another agent already has that desk.");
        mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
        writeFileSync(file + ".tmp", JSON.stringify(next, null, 2), { mode: 0o600 });
        renameSync(file + ".tmp", file);
        agents = next;
    }
    const find = id => agents.find(agent => agent.id === id) ?? (() => { throw problem(404, "This agent no longer exists."); })();
    const talk = id => talks.get(id) ?? talks.set(id, []).get(id);
    const view = agent => ({ ...agent, busy: Boolean(live.get(agent.id)?.busy) });

    // The models and reasoning levels a harness reports. The levels can depend on the model.
    function options(harness, model) {
        if (!offered.includes(harness)) throw problem(400, "Choose a harness from the list.");
        const key = JSON.stringify([harness, model]);
        if (!choices.has(key)) {
            const found = run(harness, { options: model ? [{ configId: "model", value: model }] : [], timeout: 30000 }, async chat => chat.config)
                .then(config => config.filter(option => adjustable.includes(option.category) && option.type === "select"))
                .catch(error => { choices.delete(key); throw explain(harness, error); });
            choices.set(key, found);
            // The default model is about to be saved by name, so do not ask for it twice.
            if (!model) found.then(config => choices.set(JSON.stringify([harness, config.find(option => option.category === "model")?.currentValue]), found), () => {});
            setTimeout(() => choices.clear(), 600000).unref();
        }
        return choices.get(key);
    }

    async function check(input) {
        const text = (value, max, label) => {
            if (typeof value !== "string" || value.trim().length > max) throw problem(400, `${label} can have up to ${max} characters.`);
            return value.trim();
        };
        const name = text(input.name, limits.name, "The name").replace(/\s+/g, " ");
        if (!name) throw problem(400, "Give the agent a name.");
        if (!characters.includes(input.character)) throw problem(400, "Choose a character from the list.");
        if (!Number.isInteger(input.desk) || !desks[input.desk]) throw problem(400, "Choose a desk from the list.");
        const instructions = text(input.instructions, limits.instructions, "Instructions");
        const settings = {};
        const chosen = Object.entries(input.settings ?? {});
        const reported = await options(input.harness, input.settings?.model);
        for (const [key, value] of chosen) {
            const option = reported.find(item => item.id === key);
            // Some harnesses group their choices.
            if (!option?.options.flatMap(item => item.options ?? item).some(item => item.value === value)) {
                throw problem(400, `${harnesses[input.harness].label} does not offer that ${option?.name.toLowerCase() ?? "setting"}.`);
            }
            settings[key] = value;
        }
        return { name, character: input.character, desk: input.desk, instructions, harness: input.harness, settings };
    }

    const end = (id, reason = "Stopped") => live.get(id)?.controller.abort(new Error(reason));
    function start(agent) {
        const controller = new AbortController();
        const session = { controller, used: Date.now(), busy: false };
        session.chat = new Promise((resolve, reject) => {
            session.over = run(agent.harness, {
                instructions: brief(agent),
                options: Object.entries(agent.settings).map(([configId, value]) => ({ configId, value })),
                timeout: 2 ** 31 - 1, signal: controller.signal,
            }, chat => { resolve(chat); return new Promise(() => {}); });
            session.over.catch(reject).finally(() => {
                clearTimeout(session.idle);
                if (live.get(agent.id) === session) live.delete(agent.id);
            });
        });
        session.chat.catch(() => {});
        live.set(agent.id, session);
        return session;
    }

    function send(agent, input) {
        const text = typeof input === "string" ? input.trim() : "";
        if (!text) throw problem(400, "Write a message first.");
        if (text.length > limits.message) throw problem(400, `Messages can have up to ${limits.message} characters.`);
        const current = live.get(agent.id);
        if (current?.busy) throw problem(409, `${agent.name} is still answering.`);
        sent = sent.filter(time => time > Date.now() - 3600000);
        if (sent.length >= limits.perHour) throw problem(429, `You have sent ${limits.perHour} messages in the last hour. Try again later.`);
        if (!current && live.size >= limits.running) {
            const [idle] = [...live].filter(([, session]) => !session.busy).sort((a, b) => a[1].used - b[1].used);
            if (!idle) throw problem(429, `${limits.running} agents are already answering. Wait for one or stop it.`);
            end(idle[0]);
            live.delete(idle[0]);
        }
        sent.push(Date.now());
        const history = talk(agent.id);
        // A new session knows nothing, for example after switching harness, so it is told what was said before.
        const before = current ? [] : history.filter(entry => entry.text && !entry.error).slice(-20);
        const prompt = before.length
            ? `Our conversation so far:\n${before.map(entry => `${entry.from === "you" ? "Me" : "You"}: ${entry.text}`).join("\n")}\n\nMy new message:\n${text}` : text;
        const answer = { from: "agent", text: "" };
        history.push({ from: "you", text }, answer);
        const session = current ?? start(agent);
        session.busy = true;
        clearTimeout(session.idle);
        const late = setTimeout(() => session.controller.abort(new Error("it took too long")), turnLimit);
        (async () => {
            try {
                const chat = await session.chat;
                answer.using = chat.config.filter(option => adjustable.includes(option.category)).map(option =>
                    option.options.flatMap(item => item.options ?? item).find(item => item.value === option.currentValue)?.name ?? option.currentValue);
                await Promise.race([session.over, chat.send(prompt, part => {
                    answer.text += part;
                    if (answer.text.length > limits.reply) session.controller.abort(new Error("the answer was too long"));
                })]);
                if (!answer.text.trim()) throw new Error("it sent an empty answer");
            } catch (failure) {
                // When we ended the session ourselves, our reason explains more than the broken connection.
                const { aborted, reason } = session.controller.signal;
                const error = aborted ? reason : failure;
                if (error.message === "Stopped") answer.stopped = true;
                else {
                    const { message, command } = explain(agent.harness, error);
                    Object.assign(answer, { error: message, command });
                }
                session.controller.abort(error);
                if (live.get(agent.id) === session) live.delete(agent.id);
            } finally {
                clearTimeout(late);
                session.busy = false;
                session.used = Date.now();
                if (live.get(agent.id) === session) session.idle = setTimeout(() => end(agent.id), idleLimit).unref();
            }
        })();
    }

    async function route(method, path, body) {
        const [, id, part] = path.match(/^\/agents(?:\/([\w-]+))?(?:\/(messages|stop))?$/) ?? [];
        if (path === "/options" && method === "POST") return options(body.harness, body.model);
        if (path === "/agents" && method === "GET") {
            return { agents: agents.map(view), harnesses: offered.map(key => ({ id: key, label: harnesses[key].label })) };
        }
        if (path === "/agents" && method === "POST") {
            const agent = { id: randomUUID(), ...await check(body) };
            save([...agents, agent]);
            return agent;
        }
        if (!id) throw problem(404, "Not found");
        const agent = find(id);
        if (part === "messages" && method === "GET") return { agent: view(agent), messages: talk(id) };
        if (part === "messages" && method === "POST") { send(agent, body.text); return {}; }
        if (part === "messages" && method === "DELETE") { end(id); live.delete(id); talks.delete(id); return {}; }
        if (part === "stop" && method === "POST") { end(id); return {}; }
        if (!part && method === "PUT") {
            const next = { id, ...await check(body) };
            find(id);
            if (live.get(id)?.busy) throw problem(409, `${agent.name} is still answering. Stop it before you save changes.`);
            save(agents.map(item => item.id === id ? next : item));
            // What earlier answers ran on no longer describes this agent.
            for (const entry of talk(id)) delete entry.using;
            end(id);
            live.delete(id);
            return next;
        }
        if (!part && method === "DELETE") {
            end(id);
            live.delete(id);
            talks.delete(id);
            save(agents.filter(item => item.id !== id));
            return {};
        }
        throw problem(404, "Not found");
    }

    const server = createServer(async (req, res) => {
        const reply = (status, data) => {
            res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
            res.end(JSON.stringify(data));
        };
        // Other websites open in the same browser can reach this port too, so check who is asking.
        if (!origins.includes(req.headers.origin) || !hosts.includes(req.headers.host)) return reply(403, { error: "Not allowed" });
        res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
        res.setHeader("Vary", "Origin");
        if (req.method === "OPTIONS") {
            res.writeHead(204, {
                "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE", "Access-Control-Allow-Headers": "Content-Type",
                "Access-Control-Allow-Private-Network": "true",
            });
            return res.end();
        }
        try {
            const chunks = [];
            let size = 0;
            for await (const chunk of req) {
                size += chunk.length;
                if (size > limits.body) throw problem(413, "That is too long.");
                chunks.push(chunk);
            }
            let body = {};
            if (size) try { body = JSON.parse(Buffer.concat(chunks)); } catch { throw problem(400, "Invalid request"); }
            reply(200, await route(req.method, new URL(req.url, "http://localhost").pathname, body ?? {}));
        } catch (error) {
            if (!error.status) console.error(error);
            reply(error.status ?? 500, { error: error.status ? error.message : "The agents helper had a problem. Check its terminal.", command: error.command });
        }
    });
    // Harnesses run in their own process groups, so they must be stopped before the helper exits.
    server.stopAgents = async () => {
        const ending = [...live.values()].map(session => session.over);
        for (const id of [...live.keys()]) end(id);
        await Promise.allSettled(ending);
    };
    return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const server = createHelper({ file: join(homedir(), ".mehkama", "agents.json") });
    server.on("error", error => {
        console.error(error.code === "EADDRINUSE" ? "The agents helper is already running." : error.message);
        process.exit(1);
    });
    server.listen(port, "127.0.0.1", () => console.log("The agents helper is ready. Open http://localhost:8787/ and choose Agents. Press Ctrl-C to stop."));
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, async () => { await server.stopAgents(); process.exit(0); });
}
