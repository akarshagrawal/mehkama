import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createHelper } from "./agents/server.mjs";

const choice = (id, category, values) => ({ id, name: id, category, type: "select", currentValue: values[0], options: values.map(value => ({ value, name: value.toUpperCase() })) });
const config = [choice("model", "model", ["big", "small"]), choice("effort", "thought_level", ["low", "high"]), choice("mode", "mode", ["safe", "bypass"])];
const fern = { name: "Fern", character: "fern", desk: 0, instructions: "Greet people.", harness: "claude", settings: { model: "small", effort: "high" } };
const wait = async ready => { for (let i = 0; i < 200; i++) { if (await ready()) return; await new Promise(done => setTimeout(done, 5)); } assert.fail("took too long"); };

// A stand-in harness: "wait" never answers, "login" fails as a signed-out harness does.
async function office(t, extra = {}) {
    const folder = mkdtempSync(join(tmpdir(), "helper-")), file = join(folder, "agents.json"), runs = [];
    const run = async (harness, { instructions, options, signal }, use) => {
        const entry = { harness, instructions, options, prompts: [], stopped: false };
        if (signal) runs.push(entry);
        const aborted = new Promise((_, reject) => signal?.addEventListener("abort", () => { entry.stopped = true; setTimeout(reject, 2, signal.reason); }));
        return Promise.race([aborted, use({ config, async send(text, onText) {
            entry.prompts.push(text);
            if (text.endsWith("login")) throw new Error("Authentication required");
            // A stopped harness first drops its connection, then reports why.
            if (text.endsWith("wait")) await new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("ACP connection closed"))));
            onText("Hello "); onText("there");
        } })]);
    };
    const server = createHelper({ file, run, ...extra });
    await new Promise(done => server.listen(0, "127.0.0.1", done));
    t.after(async () => { await server.stopAgents(); server.closeAllConnections(); server.close(); rmSync(folder, { recursive: true }); });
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
    return { call, make, last, say, runs, file };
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
