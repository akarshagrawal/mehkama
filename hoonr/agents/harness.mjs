import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable, Writable } from "node:stream";

const bin = name => new URL("node_modules/.bin/" + name, import.meta.url).pathname;
// Harnesses run on the owner's computer with the owner's own sign-in. Each has its own folder here, so agents never
// inherit the connectors, hooks or API keys of the owner's everyday Claude or Codex. Mehkama never reads the sign-in.
const signIns = join(homedir(), ".mehkama");
export const harnesses = {
    claude: {
        label: "Claude", command: [bin("claude-agent-acp")],
        login: 'CLAUDE_CONFIG_DIR="$HOME/.mehkama/claude" claude auth login', folder: "CLAUDE_CONFIG_DIR",
        set: { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" },
        meta: { claudeCode: { options: { tools: [], settingSources: [], strictMcpConfig: true, settings: { disableClaudeAiConnectors: true } } } },
    },
    codex: {
        label: "OpenAI Codex", command: [bin("codex-acp")],
        login: 'mkdir -p "$HOME/.mehkama/codex" && CODEX_HOME="$HOME/.mehkama/codex" codex login', folder: "CODEX_HOME",
        set: {
            NO_BROWSER: "1", INITIAL_AGENT_MODE: "read-only",
            CODEX_CONFIG: JSON.stringify({
                web_search: "disabled",
                agents: { enabled: false },
                skills: { include_instructions: false, bundled: { enabled: false } },
                tools: { experimental_request_user_input: { enabled: false }, update_plan: { enabled: false } },
                features: Object.fromEntries(["shell_tool", "unified_exec", "view_image", "image_generation", "apps", "plugins",
                    "tool_suggest", "multi_agent", "model_catalog_lookup", "browser_use", "computer_use", "goals", "sleep_tool", "hooks"].map(name => [name, false])),
                ...(process.env.OPENAI_BASE_URL && { openai_base_url: process.env.OPENAI_BASE_URL }),
            }),
        },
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

// Opens a chat-only session, runs `use(chat)`, then always stops the harness and removes its working folder.
export async function withHarness(id, { instructions, options = [], timeout = 120000, folder = join(signIns, id), testEnv, signal }, use) {
    // Loaded here so that tests can use the helper without installing the harnesses.
    const { client, methods, ndJsonStream, PROTOCOL_VERSION } = await import("@agentclientprotocol/sdk");
    const harness = harnesses[id];
    if (!harness) throw new Error("Unknown harness");
    const cwd = await mkdtemp(join(tmpdir(), "agent-"));
    await mkdir(folder, { recursive: true, mode: 0o700 });
    for (const [path, content] of Object.entries(harness.files ?? {})) {
        await mkdir(dirname(join(folder, path)), { recursive: true });
        await writeFile(join(folder, path), content);
    }
    const env = { [harness.folder]: folder, ...harness.set, ...testEnv };
    for (const name of ["PATH", "HOME", "USER", "TMPDIR", ...(harness.env ?? [])]) if (process.env[name]) env[name] = process.env[name];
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
        const asked = [];
        const work = client({ name: "mehkama" })
            // Chat only: refuse every tool a harness asks to use.
            .onRequest(methods.client.session.requestPermission, ({ params }) => {
                asked.push(params.toolCall);
                const no = params.options.find(option => option.kind.startsWith("reject"));
                return { outcome: no ? { outcome: "selected", optionId: no.optionId } : { outcome: "cancelled" } };
            })
            .connectWith(ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)), async agent => {
                const init = await agent.request(methods.agent.initialize, {
                    protocolVersion: PROTOCOL_VERSION, clientCapabilities: {}, clientInfo: { name: "mehkama", version: "1" },
                });
                const can = init.agentCapabilities?.sessionCapabilities ?? {};
                const request = { cwd, mcpServers: [], ...(harness.meta && { _meta: harness.meta }) };
                if (can.options) request.configOptions = options;
                if (instructions && can.systemPrompt) request.systemPrompt = {
                    mode: can.systemPrompt.mode?.override ? "override" : "append",
                    content: [{ type: "text", text: instructions }],
                };
                return agent.buildSession(request).withSession(async session => {
                    let config = session.newSessionResponse.configOptions ?? [];
                    if (!can.options) for (const option of options) {
                        ({ configOptions: config } = await agent.request(methods.agent.session.setConfigOption,
                            { sessionId: session.sessionId, ...option }));
                    }
                    let preface = instructions && !can.systemPrompt ? instructions + "\n\n" : "";
                    return use({
                        init, config, asked, pid: child.pid,
                        async send(text, onText) {
                            const turn = session.prompt(preface + text);
                            const failedTurn = new Promise((_, reject) => turn.catch(reject));
                            preface = "";
                            const tools = [];
                            let reply = "";
                            for (;;) {
                                const message = await Promise.race([session.nextUpdate(), failedTurn]);
                                if (message.kind === "stop") return { reply, tools, stopReason: message.stopReason };
                                const { update } = message;
                                if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text") {
                                    reply += update.content.text;
                                    onText?.(update.content.text);
                                }
                                if (update.sessionUpdate.startsWith("tool_call")) tools.push(update);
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
        await rm(cwd, { recursive: true, force: true });
    }
}
