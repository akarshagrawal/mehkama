import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { Readable, Writable } from "node:stream";

const bin = name => new URL("node_modules/.bin/" + name, import.meta.url).pathname;
// Our tools wait while the person decides about a change. The helper gives up first, see `decide` in server.mjs.
const toolTimeout = 900;
const codexConfig = {
    web_search: "disabled",
    agents: { enabled: false },
    skills: { include_instructions: false, bundled: { enabled: false } },
    tools: { experimental_request_user_input: { enabled: false }, update_plan: { enabled: false } },
    features: Object.fromEntries(["shell_tool", "unified_exec", "view_image", "image_generation", "apps", "plugins",
        "tool_suggest", "multi_agent", "model_catalog_lookup", "browser_use", "computer_use", "goals", "sleep_tool", "hooks"].map(name => [name, false])),
    ...(process.env.OPENAI_BASE_URL && { openai_base_url: process.env.OPENAI_BASE_URL }),
};
// Harnesses run on the owner's computer with the owner's own sign-in. Each has its own folder here, so agents never
// inherit the connectors, hooks or API keys of the owner's everyday Claude or Codex. Mehkama never reads the sign-in.
const signIns = join(homedir(), ".mehkama");
export const harnesses = {
    claude: {
        label: "Claude", command: [bin("claude-agent-acp")],
        login: 'CLAUDE_CONFIG_DIR="$HOME/.mehkama/claude" claude auth login', folder: "CLAUDE_CONFIG_DIR",
        set: { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", MCP_TOOL_TIMEOUT: String(toolTimeout * 1000) },
        // Otherwise Claude decides by itself which tools need no permission.
        fixed: [{ configId: "mode", value: "default" }],
        // Only the connectors that were chosen for this agent, and each use of one asks us first.
        meta: connectors => ({ claudeCode: { options: {
            tools: [], allowedTools: ["mcp__folders"], settingSources: [], strictMcpConfig: true,
            settings: { disableClaudeAiConnectors: !connectors.length, permissions: { ask: connectors.map(({ key }) => "mcp__" + key) } },
            ...(connectors.length && { mcpServers: Object.fromEntries(connectors.map(({ key, config }) => [key, config])) }),
        } } }),
    },
    codex: {
        label: "OpenAI Codex", command: [bin("codex-acp")],
        login: 'mkdir -p "$HOME/.mehkama/codex" && CODEX_HOME="$HOME/.mehkama/codex" codex login', folder: "CODEX_HOME",
        set: {
            NO_BROWSER: "1", INITIAL_AGENT_MODE: "read-only",
            CODEX_CONFIG: JSON.stringify(codexConfig),
        },
        // Codex would ask us about each change as well. The person is asked by the tool itself.
        setWithTools: { CODEX_CONFIG: JSON.stringify({ ...codexConfig,
            mcp_servers: { folders: { default_tools_approval_mode: "approve", tool_timeout_sec: toolTimeout } } }) },
    },
    goose: {
        label: "Goose", command: ["goose", "acp"],
        login: "Install Goose, then set GOOSE_PROVIDER and GOOSE_MODEL", folder: "GOOSE_PATH_ROOT",
        env: ["GOOSE_PROVIDER", "GOOSE_MODEL"],
        set: { GOOSE_MODE: "approve", GOOSE_DISABLE_KEYRING: "1", GOOSE_TELEMETRY_ENABLED: "false", GOOSE_DISABLE_SESSION_NAMING: "true" },
        // Goose offers its shell and file tools even in chat mode, so switch every built-in extension off.
        files: { "config/config.yaml": JSON.stringify({
            extensions: Object.fromEntries(["analyze", "apps", "chatrecall", "code_execution", "developer", "extensionmanager",
                "scheduler", "skills", "summarize", "summon", "todo", "tom"].map(name => [name, { enabled: false, type: "platform", name, description: "" }])),
        }) },
    },
};

// Offers our own tools to a harness over MCP. The harness starts a small program that only passes messages on to this
// socket, which sits in the agent's own folder, so there is no port that other programs could try.
const relay = 'const s=require("net").connect(process.argv[1]);process.stdin.pipe(s).pipe(process.stdout);s.on("error",()=>process.exit(1))';
export async function serveTools(path, tools) {
    const answer = async ({ method, params }) => {
        if (method === "initialize") return { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "folders", version: "1" } };
        if (method === "ping") return {};
        if (method === "tools/list") return { tools: tools.list };
        if (method === "tools/call") {
            const result = await tools.call(params.name, params.arguments).then(text => ({ text }), error => ({ text: error.message, isError: true }));
            return { content: [{ type: "text", text: result.text }], isError: Boolean(result.isError) };
        }
        throw new Error("Not supported");
    };
    const server = createServer(socket => {
        socket.on("error", () => {});
        createInterface({ input: socket }).on("line", async line => {
            let message;
            try { message = JSON.parse(line); } catch { return; }
            if (message?.id === undefined || !message.method) return;
            const reply = await answer(message).then(result => ({ result }), error => ({ error: { code: -32601, message: error.message } }));
            if (socket.writable) socket.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, ...reply }) + "\n");
        }).on("error", () => {});
    });
    await new Promise((resolve, reject) => server.once("error", reject).listen(path, resolve));
    return { server, setup: { name: "folders", command: process.execPath, args: ["-e", relay, path], env: [] } };
}

const passOn = names => Object.fromEntries(["PATH", "HOME", "USER", "TMPDIR", ...names].filter(name => process.env[name]).map(name => [name, process.env[name]]));

// The tools connected to the owner's Claude account. This asks no model and uses none of them. `reads` are the tools that
// say they only look things up. `config` is how Claude finds the connector, so it stays in the helper.
export async function findConnectors({ folder = join(signIns, "claude"), timeout = 20000 } = {}) {
    const { query } = await import("@anthropic-ai/claude-agent-sdk");
    const cwd = await mkdtemp(join(tmpdir(), "agent-")), until = Date.now() + timeout;
    let finish;
    const waiting = new Promise(resolve => { finish = resolve; });
    const claude = query({ prompt: (async function* () { await waiting; })(), options: {
        cwd, env: { ...passOn([]), CLAUDE_CONFIG_DIR: folder, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" },
        tools: [], settingSources: [], strictMcpConfig: false, settings: { disableClaudeAiConnectors: false },
    } });
    const over = (async () => { for await (const _ of claude); })();
    over.catch(() => {});
    try {
        const status = async () => (await Promise.race([claude.mcpServerStatus(), over.then(() => { throw new Error("Claude stopped"); }),
            new Promise((_, reject) => setTimeout(reject, timeout, new Error("Claude took too long")).unref())])).filter(server => server.scope === "claudeai");
        let found = await status();
        // They appear a moment after Claude starts, then connect one by one.
        for (let quiet = 0; Date.now() < until && quiet < 4;) {
            await new Promise(done => setTimeout(done, 500));
            const next = await status();
            quiet = next.length === found.length && !next.some(server => server.status === "pending") ? quiet + 1 : 0;
            found = next;
        }
        return found.map(({ name, status, config, tools = [] }) => {
            const shown = name.replace(/^claude\.ai /, ""), safe = text => text.replace(/[^\w-]/g, "_");
            return { name: shown, key: safe(shown), ready: status === "connected", config,
                reads: tools.filter(({ annotations }) => annotations?.readOnly && !annotations.destructive && !annotations.openWorld).map(item => safe(item.name)) };
        });
    } finally {
        finish();
        claude.close();
        await rm(cwd, { recursive: true, force: true });
    }
}

// Opens a session whose only tools are `tools` and `connectors`, if any, runs `use(chat)`, then always stops the harness and
// removes its working folder. `allow` decides about every use of a connector.
export async function withHarness(id, { instructions, options = [], timeout = 120000, folder = join(signIns, id), testEnv, signal, tools, connectors = [], allow = () => false }, use) {
    // Loaded here so that tests can use the helper without installing the harnesses.
    const { client, methods, ndJsonStream, PROTOCOL_VERSION } = await import("@agentclientprotocol/sdk");
    const harness = harnesses[id];
    if (!harness) throw new Error("Unknown harness");
    if (connectors.length && !harness.fixed) throw new Error(harness.label + " cannot use these connected tools");
    const cwd = await mkdtemp(join(tmpdir(), "agent-"));
    await mkdir(folder, { recursive: true, mode: 0o700 });
    for (const [path, content] of Object.entries(harness.files ?? {})) {
        await mkdir(dirname(join(folder, path)), { recursive: true });
        await writeFile(join(folder, path), content);
    }
    const env = { [harness.folder]: folder, ...harness.set, ...(tools && harness.setWithTools), ...testEnv, ...passOn(harness.env ?? []) };
    const served = tools && await serveTools(join(cwd, "tools"), tools);
    const child = spawn(harness.command[0], harness.command.slice(1), { cwd, env, detached: true, stdio: ["pipe", "pipe", "pipe"] });
    const exited = new Promise(resolve => child.once("close", resolve));
    let errors = "";
    child.stderr.on("data", data => { errors = (errors + data).slice(-4000); });
    child.stdin.on("error", () => {});
    const kill = () => { try { process.kill(-child.pid, "SIGKILL"); } catch { /* already gone */ } };
    let timer;
    try {
        const failed = new Promise((_, reject) => {
            child.once("error", reject);
            child.once("exit", code => reject(new Error(harness.label + " stopped with code " + code)));
            timer = setTimeout(() => reject(new Error(harness.label + " took too long")), timeout);
            signal?.addEventListener("abort", () => reject(signal.reason));
            if (signal?.aborted) reject(signal.reason);
        });
        const asked = [], allowed = new Set();
        const connected = name => connectors.some(({ key }) => name?.startsWith(`mcp__${key}__`));
        const work = client({ name: "mehkama" })
            // Our own tools need no permission, so refuse everything else that a harness asks for.
            .onRequest(methods.client.session.requestPermission, async ({ params }) => {
                const { toolCall } = params, name = toolCall._meta?.claudeCode?.toolName;
                asked.push(toolCall);
                const yes = connected(name) && await Promise.resolve(allow({ name, input: toolCall.rawInput ?? {} })).catch(() => false) === true;
                if (yes) allowed.add(toolCall.toolCallId);
                const choice = params.options.find(option => yes ? option.kind === "allow_once" : option.kind.startsWith("reject"));
                return { outcome: choice ? { outcome: "selected", optionId: choice.optionId } : { outcome: "cancelled" } };
            })
            .connectWith(ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)), async agent => {
                const init = await agent.request(methods.agent.initialize, {
                    protocolVersion: PROTOCOL_VERSION, clientCapabilities: {}, clientInfo: { name: "mehkama", version: "1" },
                });
                const can = init.agentCapabilities?.sessionCapabilities ?? {};
                const request = { cwd, mcpServers: served ? [served.setup] : [], ...(harness.meta && { _meta: harness.meta(connectors) }) };
                const wanted = [...(harness.fixed ?? []), ...options];
                if (can.options) request.configOptions = wanted;
                if (instructions && can.systemPrompt) request.systemPrompt = {
                    mode: can.systemPrompt.mode?.override ? "override" : "append",
                    content: [{ type: "text", text: instructions }],
                };
                return agent.buildSession(request).withSession(async session => {
                    let config = session.newSessionResponse.configOptions ?? [];
                    if (!can.options) for (const option of wanted) {
                        ({ configOptions: config } = await agent.request(methods.agent.session.setConfigOption,
                            { sessionId: session.sessionId, ...option }));
                    }
                    for (const { configId, value } of harness.fixed ?? []) {
                        if (connectors.length && config.find(option => option.id === configId)?.currentValue !== value) throw new Error("it would not ask before using your connected tools");
                    }
                    let preface = instructions && !can.systemPrompt ? instructions + "\n\n" : "";
                    return use({
                        init, config, asked, pid: child.pid,
                        async send(text, onText) {
                            const turn = session.prompt(preface + text);
                            const failedTurn = new Promise((_, reject) => turn.catch(reject));
                            preface = "";
                            const tools = [], names = new Map();
                            let reply = "", paused = false;
                            for (;;) {
                                const message = await Promise.race([session.nextUpdate(), failedTurn]);
                                if (message.kind === "stop") return { reply, tools, stopReason: message.stopReason };
                                const { update } = message;
                                if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text") {
                                    // What it says before and after using a tool are separate paragraphs.
                                    const part = (paused && reply ? "\n\n" : "") + update.content.text;
                                    paused = false;
                                    reply += part;
                                    onText?.(part);
                                }
                                if (update.sessionUpdate.startsWith("tool_call")) {
                                    tools.push(update);
                                    paused = true;
                                    // This should never happen. If it does, stop before it can do more.
                                    names.set(update.toolCallId, update._meta?.claudeCode?.toolName ?? names.get(update.toolCallId));
                                    if (update.status === "completed" && connected(names.get(update.toolCallId)) && !allowed.has(update.toolCallId)) {
                                        throw new Error("it used a connected tool without asking, so it was stopped");
                                    }
                                }
                            }
                        },
                    });
                });
            });
        work.catch(() => {});
        return await Promise.race([work, failed]);
    } catch (error) {
        error.details = errors;
        throw error;
    } finally {
        clearTimeout(timer);
        kill();
        await exited;
        served?.server.close();
        await rm(cwd, { recursive: true, force: true });
    }
}
