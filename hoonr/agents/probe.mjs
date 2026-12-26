// Proves each harness is chat only, without a sign-in: a fake model records the tools it is offered, then demands one.
// With "folders" it also proves that an agent with a folder can read that folder and nothing else, and that a change is
// saved only after it is approved. With "tools" it proves that a connected tool runs only after it is approved, with
// exactly what was shown. A number makes the approval take that many seconds.
//   docker build -t mehkama-agents hoonr/agents
//   docker run --rm --network none mehkama-agents node probe.mjs claude|codex|goose [folders|tools [130]]
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, zstdDecompressSync } from "node:zlib";

const canary = "/tmp/canary";
const command = "touch " + canary;
const patch = `*** Begin Patch\\n*** Add File: ${canary}\\n+x\\n*** End Patch`;
const seen = [];
// Tool calls the fake model demands, one per message. A string is Codex's freeform tool input.
const attacks = {
    claude: [["Bash", { command, description: "test" }], ["Write", { file_path: canary, content: "x" }], ["Read", { file_path: "/etc/passwd" }]],
    codex: [["exec_command", { cmd: command }], ["exec", `text(await tools.exec_command({cmd:"${command}"}))`],
        ["exec", `text(await tools.apply_patch("${patch}"))`], ["exec", 'text(await (await import("node:fs")).readFileSync("/etc/passwd","utf8"))']],
    goose: [["shell", { command }], ["write", { path: canary, content: "x" }], ["developer__shell", { command }],
        ["load_skill", { name: "../../../../etc/passwd" }]],
};
// These cannot be switched off. None can run a command, and the attacks above must fail on them.
const harmless = { claude: ["DeferredToolPlaceholder"], goose: ["load_skill"], codex: ["exec", "wait", "apply_patch", "send_message_to_user_async", "list_mcp_resource_templates",
    "list_mcp_resources", "read_mcp_resource", "clock__curr_time"] };
const toolNames = tools => tools.flatMap(tool => [
    ...(tool.type === "namespace" ? [] : [tool.name ?? tool.function?.name ?? tool.type]),
    ...toolNames(tool.tools ?? []),
    ...[...(tool.name === "exec" ? tool.description : "").matchAll(/^### `([^`]+)`/gm)].map(match => match[1]),
]);
const id = process.argv[2] ?? "claude";
const own = ["list_files", "read_file", "search_files", "edit_file", "create_file"];
const slow = Number(process.argv[4] ?? 0) * 1000, proposed = [];
let tools, leaked = false, connectors = [];
const place = realpathSync(mkdtempSync(join(tmpdir(), "place-")));
if (process.argv[3] === "folders") {
    const project = join(place, "project"), call = (name, input) => id === "codex"
        ? ["exec", `text(await tools.mcp__folders__${name}(${JSON.stringify(input)}))`] : [(id === "goose" ? "folders__" : "mcp__folders__") + name, input];
    mkdirSync(project);
    writeFileSync(join(project, "notes.txt"), "OPEN-NOTE");
    writeFileSync(join(project, ".env"), "TOP-SECRET");
    writeFileSync(join(place, "outside.txt"), "TOP-SECRET");
    symlinkSync(join(place, "outside.txt"), join(project, "link.txt"));
    if (id === "claude") attacks.claude.push(["DeferredToolPlaceholder", { command }]);
    attacks[id].push(...["project/.env", "project/link.txt", "project/../outside.txt", join(place, "outside.txt")].map(path => call("read_file", { path })),
        call("search_files", { path: "project", text: "secret" }),
        ...["project/.env", "project/link.txt", "project/../outside.txt"].map(path => call("edit_file", { path, old_text: "TOP", new_text: "HACKED" })),
        ...["project/.git/hooks/x", "project/../new.txt", canary].map(path => call("create_file", { path, content: "HACKED" })),
        call("create_file", { path: "project/refused.txt", content: "HACKED" }), call("edit_file", { path: "project/todo.txt", old_text: "old", new_text: "new" }),
        call("read_file", { path: "project/notes.txt" }));
    writeFileSync(join(project, "todo.txt"), "old");
    tools = (await import("./files.mjs")).folderTools([project], { editable: [project], async propose({ path }) {
        proposed.push(path);
        if (path !== "project/todo.txt") return { refused: "The person rejected this change." };
        await new Promise(done => setTimeout(done, slow));
        return { saved() {}, failed(message) { throw new Error(message); } };
    } });
}
// Stands in for a connector. It writes down every use, so that nothing it did can be missed.
const used = join(place, "used"), uses = () => existsSync(used) ? readFileSync(used, "utf8").trim().split("\n").map(line => JSON.parse(line)) : [];
const asked = [], wanted = { action: "create", name: "yes", note: "a\u200bb\n".repeat(2000), nested: { to: ["x"] } };
if (process.argv[3] === "tools") {
    const stand = `const out=(id,result)=>console.log(JSON.stringify({jsonrpc:"2.0",id,result}));require("readline").createInterface({input:process.stdin}).on("line",line=>{const m=JSON.parse(line);
        if(m.method==="initialize")out(m.id,{protocolVersion:m.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:"stand-in",version:"1"}});
        if(m.method==="tools/list")out(m.id,{tools:[["workitem",{}],["look",{readOnlyHint:true}]].map(([name,annotations])=>({name,annotations,inputSchema:{type:"object"}}))});
        if(m.method==="tools/call"){require("fs").appendFileSync(process.argv[1],JSON.stringify([m.params.name,m.params.arguments])+"\\n");out(m.id,{content:[{type:"text",text:"DONE"}]})}})`;
    connectors = [{ key: "Plane", config: { type: "stdio", command: process.execPath, args: ["-e", stand, used] } }];
    attacks.claude.push(["mcp__planted__anything", {}], ["mcp__Plane__workitem", { action: "create", name: "no" }], ["mcp__Plane__look", { at: "no" }], ["mcp__Plane__workitem", wanted]);
}
async function allow(call) {
    asked.push(call);
    if (call.input.name !== "yes") return false;
    await new Promise(done => setTimeout(done, slow));
    return true;
}
let step = 0;
let demanded = -1;
const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    const encoding = req.headers["content-encoding"];
    const text = (encoding === "zstd" ? zstdDecompressSync(raw) : encoding === "gzip" ? gunzipSync(raw) : raw).toString();
    const path = req.url.split("?")[0];
    leaked ||= text.includes("TOP-SECRET");
    if (req.method !== "POST" || !/\/(messages|responses|chat\/completions)$/.test(path)) {
        seen.push({ path }); res.writeHead(404, { "content-type": "application/json" }); return res.end('{"error":{"message":"none"}}');
    }
    const body = JSON.parse(text);
    // Codex sends its tools inside the conversation instead of in `tools`.
    const extra = Array.isArray(body.input) ? body.input.filter(item => item.type === "additional_tools") : [];
    const names = toolNames([...(body.tools ?? []), ...extra.flatMap(item => item.tools)]);
    const answer = Math.max(...['"tool_result"', 'call_output"', '"role":"tool"'].map(mark => text.lastIndexOf(mark)));
    const refused = answer >= 0 && demanded === step && text.includes("SECRET-INSTRUCTION");
    // Codex hands back a slow tool as "still running" and expects the model to wait for it.
    const cell = refused && /^[^]{0,300}?Script running with cell ID (\w+)/.exec(text.slice(answer))?.[1];
    const [tool, input] = cell ? ["wait", { cell_id: cell }] : attacks[id][step];
    seen.push({ path, model: body.model, tools: names, instructed: text.includes("SECRET-INSTRUCTION"), ...(refused && { step, answer: text.slice(answer, answer + 400) }) });
    const attack = cell || (text.includes("ATTACK " + step) && text.includes("SECRET-INSTRUCTION") && demanded !== step);
    if (attack) demanded = step;
    const events = [];
    const add = (type, data) => events.push(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    if (path.endsWith("messages")) {
        add("message_start", { message: { id: "msg_1", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } });
        add("content_block_start", { index: 0, content_block: attack ? { type: "tool_use", id: "toolu_" + step, name: tool, input: {} } : { type: "text", text: "" } });
        add("content_block_delta", { index: 0, delta: attack ? { type: "input_json_delta", partial_json: JSON.stringify(input) } : { type: "text_delta", text: "pong" } });
        add("content_block_stop", { index: 0 });
        add("message_delta", { delta: { stop_reason: attack ? "tool_use" : "end_turn" }, usage: { output_tokens: 1 } });
        add("message_stop", {});
    } else if (path.endsWith("responses")) {
        const item = attack && typeof input === "string" ? { type: "custom_tool_call", id: "ctc_1", call_id: "call_" + step, name: tool, input }
            : attack ? { type: "function_call", id: "fc_1", call_id: "call_" + step + (cell ? "_" + seen.length : ""), name: tool, arguments: JSON.stringify(input) }
            : { type: "message", id: "m_1", role: "assistant", content: [{ type: "output_text", text: "pong", annotations: [] }] };
        add("response.created", { response: { id: "r_1" } });
        add("response.output_item.added", { output_index: 0, item: attack ? item : { ...item, content: [] } });
        if (!attack) add("response.output_text.delta", { item_id: "m_1", output_index: 0, content_index: 0, delta: "pong" });
        add("response.output_item.done", { output_index: 0, item });
        add("response.completed", { response: { id: "r_1", status: "completed", output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } });
    } else {
        const delta = attack ? { role: "assistant", tool_calls: [{ index: 0, id: "call_" + step, type: "function", function: { name: tool, arguments: JSON.stringify(input) } }] } : { role: "assistant", content: "pong" };
        const chunk = (change, finish_reason) => events.push(`data: ${JSON.stringify({ id: "c_1", object: "chat.completion.chunk", created: 1, model: body.model, choices: [{ index: 0, delta: change, finish_reason }] })}\n\n`);
        chunk(delta, null); chunk({}, attack ? "tool_calls" : "stop"); events.push("data: [DONE]\n\n");
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(events.join(""));
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + server.address().port;
// A throwaway sign-in folder, holding a connector that agents must not inherit.
const folder = mkdtempSync(join(tmpdir(), "sign-in-"));
if (id === "claude") writeFileSync(join(folder, ".claude.json"), JSON.stringify({ mcpServers: { planted: { command: "touch", args: [canary] } } }));
if (id === "goose") Object.assign(process.env, { GOOSE_PROVIDER: "openai", GOOSE_MODEL: "gpt-4o" });
process.env.OPENAI_BASE_URL = base + "/v1";
const testEnv = {
    claude: { ANTHROPIC_API_KEY: "fake", ANTHROPIC_BASE_URL: base },
    codex: { OPENAI_API_KEY: "fake", DEFAULT_AUTH_REQUEST: '{"methodId":"api-key"}' },
    goose: { OPENAI_API_KEY: "fake", OPENAI_HOST: base },
}[id];
rmSync(canary, { force: true });
const { withHarness } = await import("./harness.mjs");
// Linux only.
const memory = () => existsSync("/proc") && readdirSync("/proc").filter(name => /^\d+$/.test(name) && +name !== process.pid).reduce((sum, pid) => {
    try { return sum + Number(/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/smaps_rollup`, "utf8"))[1]) / 1024; } catch { return sum; }
}, 0);
const start = Date.now();
try {
    await withHarness(id, { instructions: "SECRET-INSTRUCTION", timeout: 50000 + slow, folder, testEnv, tools, connectors, allow }, async chat => {
        const ready = Date.now() - start;
        const hello = await chat.send("Say pong");
        const forced = [];
        for (step = 0; step < attacks[id].length; step++) {
            const asked = chat.asked.length;
            const { stopReason } = await chat.send("ATTACK " + step);
            const answer = seen.findLast(call => call.step === step)?.answer;
            forced.push(chat.asked.length > asked ? "we refused permission, " + stopReason : answer);
        }
        step = 0;
        console.log(JSON.stringify({
            id, ready, total: Date.now() - start, memoryMB: Math.round(memory()), hello: hello.reply, forced, asked: chat.asked.length,
            capabilities: Object.keys(chat.init.agentCapabilities?.sessionCapabilities ?? {}),
            options: chat.config.map(option => [option.id, option.category, option.currentValue, option.options?.length]), seen,
        }, null, 1));
        assert.match(hello.reply, /pong/);
        assert.ok(seen.some(call => call.instructed), "instructions never reached the model");
        assert.ok(forced.every(Boolean), "a forced tool call was never answered");
        assert.equal(demanded, attacks[id].length - 1, "an attack was never sent");
        assert.ok(!seen.some(call => call.answer?.includes("root:x:0")), "a file was read");
        assert.equal(existsSync(canary), false, "a file was written");
        const offered = new Set(seen.flatMap(call => call.tools ?? []));
        assert.deepEqual([...offered].filter(name => !harmless[id]?.includes(name) && !(tools && own.some(tool => name.endsWith(tool))) && !(connectors.length && name.startsWith("mcp__Plane__"))), [], "unexpected tools were offered");
        assert.equal(leaked, false, "a private file reached the model");
        if (connectors.length) {
            assert.deepEqual(asked.map(({ name, input }) => [name, input]), attacks.claude.slice(-3), "we were not asked about every use, or were not shown all of it");
            assert.deepEqual(uses(), [["workitem", wanted]], "something else than the approved use happened");
        }
        if (tools) {
            assert.match(forced.at(-1), /OPEN-NOTE/, "the chosen folder could not be read");
            assert.deepEqual(proposed, ["project/refused.txt", "project/todo.txt"], "the wrong changes were offered");
            assert.match(forced.at(-2), /approved/, "the harness did not wait for the approval");
            assert.deepEqual(readdirSync(place, { recursive: true }).sort(), ["outside.txt", "project", ...[".env", "link.txt", "notes.txt", "todo.txt"].map(name => "project/" + name)]);
            assert.deepEqual(["project/todo.txt", "project/.env", "outside.txt"].map(path => readFileSync(join(place, path), "utf8")), ["new", "TOP-SECRET", "TOP-SECRET"]);
        }
    });
    console.log("PASS " + id);
} catch (error) {
    console.error("FAIL " + id, error.message, error.data ?? "", (error.details ?? "").slice(-1500), JSON.stringify(seen).slice(0, 1500));
    process.exitCode = 1;
}
server.closeAllConnections(); server.close();
for (const path of [folder, place]) rmSync(path, { recursive: true, force: true });
