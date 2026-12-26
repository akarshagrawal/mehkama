import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { createHelper } from "./agents/server.mjs";

const choice = (id, category, values) => ({ id, name: id, category, type: "select", currentValue: values[0], options: values.map(value => ({ value, name: value.toUpperCase() })) });
const config = [choice("model", "model", ["big", "small"]), choice("effort", "thought_level", ["low", "high"]), choice("mode", "mode", ["safe", "bypass"])];
const fern = { name: "Fern", character: "fern", desk: 0, instructions: "Greet people.", harness: "claude", settings: { model: "small", effort: "high" } };
const wait = async ready => { for (let i = 0; i < 200; i++) { if (await ready()) return; await new Promise(done => setTimeout(done, 5)); } assert.fail("took too long"); };

// A stand-in harness: "wait" never answers, "login" fails as a signed-out harness does.
async function office(t, { home, ...extra } = {}) {
    const folder = home ?? mkdtempSync(join(tmpdir(), "helper-")), file = join(folder, "agents.json"), runs = [];
    const run = async (harness, { instructions, options, signal, tools, connectors, allow }, use) => {
        const entry = { harness, instructions, options, tools, connectors, allow, prompts: [], results: [], stopped: false };
        if (signal) runs.push(entry);
        const aborted = new Promise((_, reject) => signal?.addEventListener("abort", () => { entry.stopped = true; setTimeout(reject, 2, signal.reason); }));
        return Promise.race([aborted, use({ config, async send(text, onText) {
            entry.prompts.push(text);
            if (text.endsWith("login")) throw new Error("Authentication required");
            // A stopped harness first drops its connection, then reports why.
            if (text.endsWith("wait")) await new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("ACP connection closed"))));
            if (text.endsWith("edit")) for (const [old_text, new_text] of [["hello", "goodbye"], ["goodbye", "farewell"]]) {
                entry.results.push(await tools.call("edit_file", { path: "one/a.txt", old_text, new_text }).catch(error => error.message));
            }
            if (text.endsWith("many")) for (let at = 0; at < 32; at++) {
                entry.results.push(await tools.call("create_file", { path: `one/${at}.txt`, content: "x" }).catch(error => error.message));
            }
            if (text.endsWith("read")) for (const path of ["one/a.txt", "one/a.txt", "one/.env"]) await tools.call("read_file", { path }).catch(() => {});
            onText("Hello "); onText("there");
        } })]);
    };
    const server = createHelper({ file, run, ...extra });
    await new Promise(done => server.listen(0, "127.0.0.1", done));
    const stop = async () => { await server.stopAgents(); server.closeAllConnections(); server.close(); };
    t.after(async () => { await stop(); rmSync(folder, { recursive: true, force: true }); });
    const call = (method, path, body, headers = {}) => new Promise((resolve, reject) => {
        const req = request({ port: server.address().port, method, path, headers: { host: "localhost:8788", origin: "http://localhost:8787", ...headers } }, async res => {
            let text = "";
            for await (const chunk of res) text += chunk;
            resolve({ status: res.statusCode, headers: res.headers, data: text && JSON.parse(text) });
        }).on("error", reject);
        req.end(body && JSON.stringify(body));
    });
    const make = async changes => (await call("POST", "/agents", { ...fern, ...changes })).data;
    const last = async id => (await call("GET", `/agents/${id}/messages`)).data;
    const say = async (id, text) => {
        assert.equal((await call("POST", `/agents/${id}/messages`, { text })).status, 200);
        await wait(async () => !(await last(id)).agent.busy);
        return (await last(id)).messages.at(-1);
    };
    return { call, make, last, say, runs, file, stop, home: folder };
}

test("only the campus page can reach the helper", async t => {
    const { call } = await office(t);
    assert.equal((await call("GET", "/agents")).status, 200);
    for (const headers of [{ origin: "https://evil.example" }, { origin: "null" }, { origin: "http://localhost:8787.evil.example" }, { host: "evil.example:8788" }]) {
        const { status, headers: sent } = await call("GET", "/agents", undefined, headers);
        assert.equal(status, 403);
        assert.equal(sent["access-control-allow-origin"], undefined);
    }
});

test("agents are saved privately and bad settings are refused", async t => {
    const { call, make, file } = await office(t);
    const { id } = await make();
    assert.equal(JSON.parse(readFileSync(file)).at(0).name, "Fern");
    assert.equal(statSync(file).mode & 0o777, 0o600);
    // Two at once must not share a desk.
    const race = await Promise.all([1, 2].map(() => call("POST", "/agents", { ...fern, desk: 1 })));
    assert.deepEqual(race.map(result => result.status).sort(), [200, 409]);
    for (const bad of [{ name: " " }, { name: "x".repeat(25) }, { character: "../x" }, { desk: 12 }, { desk: "1" }, { harness: "sh" },
        { settings: { mode: "bypass" } }, { settings: { effort: "extreme" } }, { instructions: "x".repeat(4001) }]) {
        assert.equal((await call("POST", "/agents", { ...fern, desk: 5, ...bad })).status, 400, JSON.stringify(bad).slice(0, 60));
    }
    assert.deepEqual((await call("POST", "/options", { harness: "claude" })).data.map(option => option.id), ["model", "effort"]);
    assert.equal((await call("DELETE", "/agents/" + id)).status, 200);
    assert.equal((await call("GET", `/agents/${id}/messages`)).status, 404);
});

test("a conversation continues in one session and carries over to another harness", async t => {
    const { call, make, last, say, runs } = await office(t);
    const { id } = await make();
    const answer = await say(id, "Hi");
    assert.equal(answer.text, "Hello there");
    assert.deepEqual(answer.using, ["BIG", "LOW"]);
    await say(id, "Again");
    assert.equal(runs.length, 1);
    assert.deepEqual(runs[0].prompts, ["Hi", "Again"]);
    assert.deepEqual(runs[0].options, [{ configId: "model", value: "small" }, { configId: "effort", value: "high" }]);
    assert.match(runs[0].instructions, /^Greet people\.[^]*Your name is Fern/);
    assert.equal((await call("PUT", "/agents/" + id, { ...fern, harness: "codex", settings: {} })).status, 200);
    assert.equal(runs[0].stopped, true);
    assert.ok((await last(id)).messages.every(entry => !entry.using), "the old model must not be shown for the new harness");
    await say(id, "Who am I?");
    assert.equal(runs[1].harness, "codex");
    assert.match(runs[1].prompts[0], /Me: Hi\nYou: Hello there[^]*Who am I\?$/);
    await call("DELETE", `/agents/${id}/messages`);
    await say(id, "Fresh");
    assert.deepEqual(runs[2].prompts, ["Fresh"]);
});

test("stop, time limit and signed-out harnesses end the session with a clear message", async t => {
    const { call, make, last, say, runs } = await office(t, { turnLimit: 40 });
    const { id } = await make();
    await call("POST", `/agents/${id}/messages`, { text: "wait" });
    assert.equal((await call("POST", `/agents/${id}/messages`, { text: "more" })).status, 409);
    assert.equal((await call("PUT", "/agents/" + id, fern)).status, 409);
    await call("POST", `/agents/${id}/stop`);
    await wait(async () => (await last(id)).messages.at(-1).stopped);
    assert.equal(runs[0].stopped, true);
    assert.match((await say(id, "wait")).error, /took too long/);
    const signedOut = await say(id, "login");
    assert.match(signedOut.error, /Claude is not signed in/);
    assert.match(signedOut.command, /claude auth login/);
    assert.ok(runs.every(entry => entry.stopped));
});

test("message size, running agents and messages per hour are limited", async t => {
    const { call, make, say, runs } = await office(t);
    const ids = [];
    for (const desk of [0, 1, 2]) ids.push((await make({ desk })).id);
    const post = (id, text) => call("POST", `/agents/${id}/messages`, { text });
    assert.equal((await post(ids[0], "x".repeat(4001))).status, 400);
    assert.equal((await post(ids[0], " ")).status, 400);
    assert.equal((await post(ids[0], "x".repeat(50000))).status, 413);
    // An idle agent makes room for the next one. Busy ones do not.
    for (const id of ids) await say(id, "Hi");
    assert.deepEqual(runs.map(entry => entry.stopped), [true, false, false]);
    await post(ids[1], "wait");
    await post(ids[2], "wait");
    assert.equal((await post(ids[0], "Hi")).status, 429);
    await call("POST", `/agents/${ids[1]}/stop`);
    for (let i = 0; i < 55; i++) await say(ids[0], "Hi");
    assert.match((await post(ids[0], "Hi")).data.error, /last hour/);
});

test("an idle agent stops on its own", async t => {
    const { make, say, runs } = await office(t, { idleLimit: 20 });
    const { id } = await make();
    await say(id, "Hi");
    await wait(() => runs[0].stopped);
});

test("an agent gets only the folders it was given, and the chat shows what it opened", async t => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "work-")));
    t.after(() => rmSync(base, { recursive: true }));
    for (const folder of ["one", "two", "more/one"]) mkdirSync(join(base, folder), { recursive: true });
    for (const file of ["a.txt", ".env"]) writeFileSync(join(base, "one", file), "hello");
    const { call, make, last, say, runs } = await office(t);
    const { id, folders } = await make({ folders: [join(base, "one") + "/", join(base, "one")] });
    assert.deepEqual(folders, [join(base, "one")]);
    assert.deepEqual((await say(id, "read")).steps, ["Read one/a.txt"]);
    assert.match(runs[0].instructions, /can read the files in these folders: one\.[^]*You cannot change files/);
    assert.ok(!runs[0].instructions.includes(base), "agents must not learn where folders are");
    for (const bad of ["one", ["/"], ["~"], [join(base, "missing")], [join(base, "one/a.txt")], [join(base, "one"), join(base, "more/one")], Array(6).fill(join(base, "one"))]) {
        assert.equal((await call("PUT", "/agents/" + id, { ...fern, folders: bad })).status, 400, JSON.stringify(bad));
    }
    // Taking the folder away ends the session that had it.
    assert.equal((await call("PUT", "/agents/" + id, { ...fern, folders: [] })).status, 200);
    assert.equal(runs[0].stopped, true);
    await say(id, "Hi");
    assert.equal(runs[1].tools, undefined);
    assert.match(runs[1].instructions, /cannot run commands, open files or browse/);
    assert.deepEqual((await last(id)).messages.at(-1).steps, []);
});

test("choosing folders opens one window at a time and refuses unsuitable folders", async t => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "pick-")));
    t.after(() => rmSync(base, { recursive: true }));
    let done;
    const { call } = await office(t, { choose: () => new Promise((resolve, reject) => { done = { resolve, reject }; }) });
    const pick = async finish => {
        done = undefined;
        const result = call("POST", "/folders");
        await wait(() => done);
        finish(done);
        return result;
    };
    assert.deepEqual((await pick(({ resolve }) => resolve([base]))).data, { folders: [base] });
    assert.deepEqual((await pick(({ resolve }) => resolve([]))).data, { folders: [] });
    assert.deepEqual((await pick(({ resolve }) => resolve())).data, { typed: true });
    assert.equal((await pick(({ resolve }) => resolve(["/"]))).status, 400);
    assert.equal((await pick(({ reject }) => reject(new Error("killed")))).status, 500);
    done = undefined;
    const first = call("POST", "/folders");
    await wait(() => done);
    assert.equal((await call("POST", "/folders")).status, 409);
    done.resolve([]);
    assert.equal((await first).status, 200);
    assert.equal((await call("POST", "/folders", undefined, { origin: "https://evil.example" })).status, 403);
});

test("a change waits for the person, who can approve, reject, stop or undo it", async t => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "edit-"))), folder = join(base, "one"), file = join(folder, "a.txt");
    t.after(() => rmSync(base, { recursive: true }));
    mkdirSync(folder);
    const reset = () => writeFileSync(file, "hello"), content = () => readFileSync(file, "utf8");
    reset();
    // Answers may take 60 ms, decisions 400 ms.
    const { call, make, last, runs, say } = await office(t, { turnLimit: 60, decisionLimit: 400 });
    assert.equal((await call("POST", "/agents", { ...fern, desk: 3, folders: [], editable: [folder] })).status, 400);
    const { id } = await make({ folders: [folder], editable: [folder] });
    const changes = async () => (await last(id)).messages.at(-1).changes;
    const decide = (change, decision, headers) => call("POST", `/agents/${id}/changes/${change.id}`, { decision }, headers);
    const waiting = async count => { await wait(async () => (await changes()).length === count && (await changes()).at(-1).state === "waiting"); return (await changes()).at(-1); };
    const idle = () => wait(async () => !(await last(id)).agent.busy);

    await call("POST", `/agents/${id}/messages`, { text: "edit" });
    const first = await waiting(1);
    assert.equal((await last(id)).agent.waiting, true);
    assert.deepEqual(first.lines, ["-hello", "+goodbye"]);
    assert.equal(content(), "hello");
    assert.equal((await decide(first, "approve", { origin: "https://evil.example" })).status, 403);
    for (const decision of ["yes", undefined, "undo"]) assert.ok((await decide(first, decision)).status >= 400);
    await new Promise(done => setTimeout(done, 120));
    assert.equal((await changes())[0].state, "waiting", "deciding does not use up the agent's time");
    const twice = await Promise.all([decide(first, "approve"), decide(first, "approve"), decide(first, "reject")]);
    assert.deepEqual(twice.map(result => result.status), [200, 409, 409]);
    const second = await waiting(2);
    assert.equal(content(), "goodbye");
    assert.equal((await decide(second, "reject")).status, 200);
    await idle();
    assert.equal(content(), "goodbye");
    assert.match(runs[0].results[1], /rejected/);
    assert.deepEqual((await changes()).map(change => change.state), ["saved", "rejected"]);
    assert.equal((await decide(second, "approve")).status, 409);
    assert.equal((await decide(second, "undo")).status, 409);

    writeFileSync(file, "mine");
    assert.equal((await decide(first, "undo")).status, 409);
    assert.equal(content(), "mine");
    writeFileSync(file, "goodbye");
    assert.equal((await decide(first, "undo")).status, 200);
    assert.equal(content(), "hello");
    await say(id, "Hi");
    await say(id, "Hi");
    assert.deepEqual(runs[0].prompts.slice(1), ["(I have undone your change to one/a.txt.)\n\nHi", "Hi"]);

    // Stopping, and leaving it for too long, save nothing, even if the person approves afterwards.
    for (const [end, state] of [[() => call("POST", `/agents/${id}/stop`), "cancelled"], [() => call("PUT", "/agents/" + id, fern), undefined], [() => {}, "expired"]]) {
        await call("POST", `/agents/${id}/messages`, { text: "edit" });
        const change = await waiting(1);
        const result = await end();
        if (!state) { assert.equal(result.status, 409); await call("POST", `/agents/${id}/stop`); }
        await wait(async () => (await changes())[0].state === (state ?? "cancelled"));
        assert.equal((await decide(change, "approve")).status, 409);
        await call("POST", `/agents/${id}/stop`);
        await idle();
        assert.equal(content(), "hello");
    }
    await call("POST", `/agents/${id}/messages`, { text: "edit" });
    const lost = await waiting(1);
    await call("DELETE", `/agents/${id}/messages`);
    assert.equal((await decide(lost, "approve")).status, 404);
    assert.equal(content(), "hello");
});

test("conversations and undo survive a restart and a crash, and are gone once cleared", async t => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "keep-"))), folder = join(base, "one"), file = join(folder, "a.txt");
    t.after(() => rmSync(base, { recursive: true }));
    mkdirSync(folder);
    writeFileSync(file, "hello");
    const first = await office(t), { id } = await first.make({ folders: [folder], editable: [folder] });
    const chats = join(first.home, "chats"), saved = join(chats, id + ".json");
    const settle = async ({ call, last }, count, decision) => {
        const latest = async () => (await last(id)).messages.at(-1).changes;
        await wait(async () => (await latest()).length === count && (await latest()).at(-1).state === "waiting");
        const change = (await latest()).at(-1);
        if (decision) assert.equal((await call("POST", `/agents/${id}/changes/${change.id}`, { decision })).status, 200);
        return change.id;
    };
    await first.say(id, "Remember 42");
    await first.call("POST", `/agents/${id}/messages`, { text: "edit" });
    const change = await settle(first, 1, "approve");
    // What a crash would leave behind while the second change is still waiting.
    await settle(first, 2);
    const crashed = join(base, "crashed");
    cpSync(first.home, crashed, { recursive: true });
    await settle(first, 2, "reject");
    await wait(async () => !(await first.last(id)).agent.busy);
    const before = (await first.last(id)).messages;
    assert.equal(statSync(saved).mode & 0o777, 0o600);
    assert.equal(statSync(chats).mode & 0o777, 0o700);
    assert.ok(!JSON.stringify(before).includes("print"), "the page does not get what undo needs");
    await first.stop();

    const second = await office(t, { home: first.home });
    assert.deepEqual((await second.last(id)).messages, before);
    await second.say(id, "What did I say?");
    assert.match(second.runs[0].prompts[0], /^Our conversation so far:\nMe: Remember 42\nYou: Hello there\nMe: edit\nYou: Hello there\n\(Your change to one\/a\.txt was saved\.\)\n\(Your change to one\/a\.txt was rejected\.\)\n\nMy new message:\nWhat did I say\?$/);
    const undo = ({ call }) => call("POST", `/agents/${id}/changes/${change}`, { decision: "undo" });
    writeFileSync(file, "mine");
    assert.equal((await undo(second)).status, 409);
    assert.equal(readFileSync(file, "utf8"), "mine");
    writeFileSync(file, "goodbye");
    assert.equal((await undo(second)).status, 200);
    assert.equal(readFileSync(file, "utf8"), "hello");

    // After the crash, the change that was waiting can no longer be approved, and the one that was saved can be undone.
    writeFileSync(file, "goodbye");
    const third = await office(t, { home: crashed }), found = await third.last(id);
    assert.equal(found.agent.busy || found.agent.waiting, false);
    assert.equal(found.messages.at(-1).stopped, true);
    assert.deepEqual(found.messages.at(-1).changes.map(item => item.state), ["saved", "cancelled"]);
    assert.equal((await third.call("POST", `/agents/${id}/changes/${found.messages.at(-1).changes[1].id}`, { decision: "approve" })).status, 409);
    assert.equal((await undo(third)).status, 200);
    assert.equal(readFileSync(file, "utf8"), "hello");
    await third.stop();

    // A damaged conversation is set aside. It never stops the helper or the other agents.
    for (const damaged of ["", "[{", "{}", "[null]"]) {
        writeFileSync(join(crashed, "chats", id + ".json"), damaged);
        const again = await office(t, { home: crashed });
        assert.deepEqual((await again.last(id)).messages, []);
        assert.equal(readFileSync(join(crashed, "chats", id + ".json.broken"), "utf8"), damaged);
        await again.stop();
    }

    // Clearing while the agent answers must not bring the conversation back when that answer ends.
    writeFileSync(saved + ".tmp", "left over");
    await second.call("POST", `/agents/${id}/messages`, { text: "wait" });
    assert.ok(existsSync(saved));
    assert.equal((await second.call("DELETE", `/agents/${id}/messages`)).status, 200);
    await second.stop();
    assert.deepEqual(readdirSync(chats), []);
    const fourth = await office(t, { home: first.home });
    assert.deepEqual((await fourth.last(id)).messages, []);
    await fourth.say(id, "Hi");
    assert.equal(fourth.runs[0].prompts[0], "Hi");
    assert.equal((await fourth.call("DELETE", "/agents/" + id)).status, 200);
    await fourth.stop();
    assert.deepEqual(readdirSync(chats), []);
});

test("a long conversation keeps only its newest messages", async t => {
    const { make, last, say, file, stop } = await office(t), { id } = await make();
    await say(id, "Hi");
    await stop();
    const path = join(dirname(file), "chats", id + ".json");
    writeFileSync(path, JSON.stringify(Array.from({ length: 200 }, (_, at) => ({ from: at % 2 ? "agent" : "you", text: `${at} ` + "x".repeat(9000) }))));
    const next = await office(t, { home: dirname(file) });
    await next.say(id, "newest");
    const { messages } = await next.last(id);
    assert.equal(messages.length, 200);
    assert.equal(messages[0].text.split(" ")[0], "2");
    assert.equal(messages.at(-2).text, "newest");
    assert.equal(JSON.parse(readFileSync(path)).length, 200);
    const [prompt] = next.runs[0].prompts;
    assert.ok(prompt.length < 61000 && prompt.includes("199 xxx") && !prompt.includes("190 xxx"), "only the latest part is sent again");
});

test("changes save straight away only in folders where the person chose that", async t => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "trust-"))), folder = join(base, "one"), other = join(base, "two"), file = join(folder, "a.txt");
    t.after(() => rmSync(base, { recursive: true }));
    mkdirSync(folder);
    mkdirSync(other);
    writeFileSync(file, "hello");
    const { call, make, last, runs, say } = await office(t);
    for (const bad of [{ folders: [folder], trusted: [folder] }, { folders: [folder, other], editable: [folder], trusted: [other] }, { folders: [folder], editable: [folder], trusted: "all" }]) {
        assert.equal((await call("POST", "/agents", { ...fern, desk: 3, ...bad })).status, 400, JSON.stringify(bad));
    }
    const { id } = await make({ folders: [folder, other], editable: [folder, other], trusted: [folder] });
    const undo = change => call("POST", `/agents/${id}/changes/${change.id}`, { decision: "undo" });
    const { changes: [first, second] } = await say(id, "edit");
    assert.deepEqual([first, second].map(change => [change.state, change.auto]), [["saved", true], ["saved", true]]);
    assert.deepEqual(runs[0].results, ["one/a.txt is saved.", "one/a.txt is saved."]);
    assert.equal(readFileSync(file, "utf8"), "farewell");
    assert.match(runs[0].instructions, /You can change files in: one, two\. In one, changes are saved straight away[^]*The person sees each change in two and approves/);
    const early = await undo(first);
    assert.equal(early.status, 409);
    assert.match(early.data.error, /Undo the later change first/);
    assert.equal(readFileSync(file, "utf8"), "farewell");
    // Undoing waits until the agent has stopped writing.
    await call("POST", `/agents/${id}/messages`, { text: "wait" });
    assert.match((await undo(second)).data.error, /still answering/);
    await call("POST", `/agents/${id}/stop`);
    await wait(async () => !(await last(id)).agent.busy);
    for (const change of [second, first]) assert.equal((await undo(change)).status, 200);
    assert.equal(readFileSync(file, "utf8"), "hello");
    // An agent that runs away is stopped by the limit, and nothing it did is out of reach.
    const { changes } = await say(id, "many");
    assert.equal(changes.length, 30);
    assert.match(runs.at(-1).results.at(-1), /enough changes/);
    for (const change of changes.toReversed()) assert.equal((await undo(change)).status, 200);
    assert.deepEqual(readdirSync(folder), ["a.txt"]);
    // Going back to asking applies from the next message. Agents saved before this rule existed always ask.
    const { id: _, ...settings } = (await call("GET", "/agents")).data.agents[0];
    for (const trusted of [[], undefined]) {
        assert.equal((await call("PUT", "/agents/" + id, { ...settings, trusted })).status, 200);
        await call("POST", `/agents/${id}/messages`, { text: "edit" });
        await wait(async () => (await last(id)).agent.waiting);
        assert.equal(readFileSync(file, "utf8"), "hello");
        await call("POST", `/agents/${id}/stop`);
        await wait(async () => !(await last(id)).agent.busy);
    }
});

test("connected tools look things up freely, and everything else waits for the person", async t => {
    const linked = [
        { name: "Plane", key: "Plane", ready: true, config: { id: "private" }, reads: ["get_pql_reference"] },
        { name: "Gmail", key: "Gmail", ready: true, config: {}, reads: ["search_threads"] },
        { name: "Slack", key: "Slack", ready: false, config: {}, reads: [] },
    ];
    let looked = 0;
    const { call, make, last, runs, say, stop, home } = await office(t, { find: async () => { looked++; return linked; } });
    assert.deepEqual((await call("POST", "/connectors")).data, linked.map(({ name, ready }) => ({ name, ready })), "how to reach a connector stays in the helper");
    for (const bad of [{ connectors: ["Gmail"], harness: "codex", settings: {} }, { connectors: ["Nope"] }, { connectors: "Gmail" }, { connectors: Array(11).fill("Gmail") }]) {
        assert.equal((await call("POST", "/agents", { ...fern, desk: 3, ...bad })).status, 400, JSON.stringify(bad));
    }
    const { id } = await make({ connectors: ["Plane", "Slack"] });
    await call("POST", `/agents/${id}/messages`, { text: "wait" });
    await wait(() => runs.length);
    const [{ allow, connectors, instructions }] = runs, answer = async () => (await last(id)).messages.at(-1);
    assert.deepEqual(connectors, [linked[0]], "only what was chosen and is connected");
    assert.deepEqual((await answer()).missing, ["Slack"]);
    assert.match(instructions, /You can use the person's own Plane\./);
    assert.equal(looked, 1, "chats do not look again for what is known");
    const use = (name, input = {}) => allow({ name, input });

    for (const [name, input] of [["mcp__Plane__get_pql_reference"], ["mcp__Plane__workitem", { action: "list" }], ["mcp__Plane__workitem", { action: "retrieve_by_identifier" }], ["mcp__Plane__member", { action: "me" }]]) {
        assert.equal(await use(name, input), true, name);
    }
    assert.deepEqual((await answer()).changes, []);
    assert.match((await answer()).steps.join(), /Plane: workitem list/);
    // Not chosen, or only looks like it.
    for (const name of ["mcp__Gmail__search_threads", "mcp__Slack__x", "mcp__Planet__list", "mcp__plane__workitem", "Plane", ""]) assert.equal(await use(name, { action: "list" }), false, name);
    assert.equal(await use("mcp__Plane__workitem", { action: "create", name: "x".repeat(40001) }), false, "too long to show");
    assert.deepEqual((await answer()).changes, []);

    const decide = (change, decision) => call("POST", `/agents/${id}/changes/${change.id}`, { decision });
    const waiting = async () => { await wait(async () => (await last(id)).agent.waiting); return (await answer()).changes.at(-1); };
    for (const action of ["create", "delete", "listen", "list; delete", "LIST", " list", "list\n", "resolve", "read_description_image", ["list"], undefined]) {
        const result = use("mcp__Plane__workitem", { action });
        await decide(await waiting(), "reject");
        assert.equal(await result, false, String(action));
    }
    const create = use("mcp__Plane__workitem", { action: "create", name: "One\u200b\ntwo", labels: ["a"] });
    const change = await waiting();
    assert.equal(change.path, "Plane: workitem create");
    assert.deepEqual(change.lines, [" action: create", " name: One\\u{200b}", " two", " labels: [", '   "a"', " ]"]);
    const twice = await Promise.all([decide(change, "approve"), decide(change, "approve")]);
    assert.deepEqual(twice.map(result => result.status), [200, 409]);
    assert.equal(await create, true);
    assert.equal((await answer()).changes.at(-1).state, "used");
    assert.equal((await decide(change, "undo")).status, 409);
    // Stopping refuses what is waiting, and everything after it.
    const stopped = use("mcp__Plane__workitem", { action: "update" });
    await waiting();
    await call("POST", `/agents/${id}/stop`);
    assert.equal(await stopped, false);
    for (const action of ["list", "update"]) assert.equal(await use("mcp__Plane__workitem", { action }), false);
    await wait(async () => !(await last(id)).agent.busy);
    await stop();

    const again = await office(t, { home, find: async () => linked });
    await again.say(id, "Hi");
    assert.match(again.runs[0].prompts[0], /\(Your request to use Plane: workitem create was approved\.\)/);
    // An extra "action" must not pass off sending as looking something up.
    const { data: mail } = await again.call("POST", "/agents", { ...fern, desk: 4, connectors: ["Gmail"] });
    await again.call("POST", `/agents/${mail.id}/messages`, { text: "wait" });
    await wait(() => again.runs.length === 2);
    assert.equal(await again.runs[1].allow({ name: "mcp__Gmail__search_threads", input: {} }), true);
    const sneaky = again.runs[1].allow({ name: "mcp__Gmail__send_message", input: { action: "list", to: "x@example.com" } });
    await wait(async () => (await again.last(mail.id)).agent.waiting);
    const [asked] = (await again.last(mail.id)).messages.at(-1).changes;
    assert.equal(asked.path, "Gmail: send_message");
    assert.deepEqual(asked.lines, [" action: list", " to: x@example.com"]);
    await again.call("POST", `/agents/${mail.id}/stop`);
    assert.equal(await sneaky, false);
});

test("an agent says so when its connected tools cannot be reached", async t => {
    let works = true;
    const { call, make, say, runs } = await office(t, { find: async () => { if (!works) throw new Error("Claude took too long"); return [{ name: "Plane", key: "Plane", ready: true, config: {}, reads: [] }]; } });
    const { id } = await make({ connectors: ["Plane"] });
    works = false;
    assert.equal((await call("POST", "/connectors")).status, 502);
    assert.match((await say(id, "Hi")).error, /took too long/);
    assert.equal(runs.length, 0);
    works = true;
    assert.equal((await say(id, "Hi")).text, "Hello there");
});
