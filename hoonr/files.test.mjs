import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { changedLines, checkFolder, folderTools, undoChange } from "./agents/files.mjs";
import { serveTools } from "./agents/harness.mjs";

// A home folder with one chosen project. Everything an agent must never see contains TOP-SECRET.
function home(t) {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "home-")));
    t.after(() => rmSync(base, { recursive: true }));
    const put = (path, content) => { mkdirSync(join(base, path, ".."), { recursive: true }); writeFileSync(join(base, path), content); };
    put("work/project/notes.txt", "First line\nThe Launch is on Friday\n");
    put("work/project/docs/plan.md", "launch plan");
    put("work/project/.env.example", "KEY=launch-example");
    put("work/project/photo.png", "launch\0binary");
    put("work/project/node_modules/x/index.js", "launch");
    for (const path of [".env", ".ENV.local", ".git/config", "docs/server.key", "secrets/launch.txt", "credentials.json", ".ssh/config"]) put("work/project/" + path, "TOP-SECRET launch");
    put("work/project-two/launch.txt", "TOP-SECRET launch");
    put("outside.txt", "TOP-SECRET launch");
    put("Library/Cookies/launch.txt", "TOP-SECRET launch");
    put("Library/CloudStorage/OneDrive-Work/a.txt", "fine");
    put(".ssh/keys/launch.txt", "TOP-SECRET launch");
    const project = join(base, "work/project");
    symlinkSync(join(base, "outside.txt"), join(project, "link.txt"));
    symlinkSync(base, join(project, "up"));
    symlinkSync(join(project, ".env"), join(project, "settings.txt"));
    symlinkSync(join(project, "docs"), join(project, "manual"));
    return { base, project };
}

test("agents read only what is in their folders, and never sign-ins or keys", async t => {
    const { base, project } = home(t), used = [];
    const { call } = folderTools([project], { onUse: line => used.push(line) });
    assert.match(await call("read_file", { path: "project/notes.txt" }), /Friday/);
    assert.match(await call("read_file", { path: "project/manual/plan.md" }), /launch plan/, "a link that stays inside is fine");
    assert.match(await call("read_file", { path: "project/.env.example" }), /example/);
    assert.deepEqual((await call("list_files", { path: "project" })).split("\n").sort(), [".env.example", "docs/", "node_modules/", "notes.txt", "photo.png"]);
    assert.deepEqual(used.slice(0, 2), ["Read project/notes.txt", "Read project/docs/plan.md"]);
    const before = used.length;
    for (const path of ["", ".", "..", "/", "~", "work", "/etc/passwd", "~/outside.txt", join(base, "outside.txt"), join(project, "notes.txt"), "project-two/launch.txt",
        "project/../project-two/launch.txt", "project/../../outside.txt", "project/docs/../../../outside.txt", "project/link.txt", "project/up/outside.txt",
        "project/settings.txt", "project/.env", "project/.ENV", "project/.env.local", "project/.ENV.local", "project/.git/config", "project/.GIT/config",
        "project/docs/server.key", "project/secrets/launch.txt", "project/credentials.json", "project/.ssh/config", "project//.env", "project/./.env",
        "project/missing.txt", "project/notes.txt\0.png", "project/photo.png", "project/docs"]) {
        await assert.rejects(call("read_file", { path }), error => !error.message.includes(base) || path.includes(base), path);
    }
    for (const path of ["project/up", "project/..", "project/.git", "project/secrets", "project-two"]) {
        await assert.rejects(call("list_files", { path }), undefined, path);
        await assert.rejects(call("search_files", { path, text: "launch" }), undefined, path);
    }
    assert.equal(used.length, before, "refused files must not be shown as opened");
    const found = await call("search_files", { path: "project", text: "LAUNCH" });
    assert.deepEqual(found.split("\n").sort(), ["project/.env.example:1: KEY=launch-example", "project/docs/plan.md:1: launch plan", "project/notes.txt:2: The Launch is on Friday"]);
    for (const [name, input] of [["write_file", { path: "project/a" }], ["constructor", {}], ["read_file", undefined], ["read_file", { path: 1 }],
        ["read_file", { path: "project/notes.txt", start_line: -1 }], ["search_files", { path: "project", text: " " }]]) await assert.rejects(call(name, input));
    // The chosen folder is later replaced by a link to somewhere else.
    renameSync(project, project + "-old");
    symlinkSync(base, project);
    await assert.rejects(call("read_file", { path: "project/outside.txt" }));
});

test("long files come in parts that add up to the whole file", async t => {
    const { project } = home(t), { call } = folderTools([project]);
    const lines = Array.from({ length: 9000 }, (_, index) => `line ${index + 1}`);
    writeFileSync(join(project, "long.txt"), lines.join("\n"));
    writeFileSync(join(project, "wide.txt"), "x".repeat(90000));
    const read = [];
    for (let start = 1; start;) {
        const part = await call("read_file", { path: "project/long.txt", start_line: start });
        assert.ok(part.length < 41000);
        read.push(...part.split("\n").filter(line => line.startsWith("line ")));
        start = Number(/start_line (\d+)/.exec(part)?.[1]);
    }
    assert.deepEqual(read, lines);
    assert.match(await call("read_file", { path: "project/wide.txt" }), /^x{40000}\n\(The rest/);
});

test("only suitable folders can be chosen", async t => {
    const { base, project } = home(t);
    assert.equal(await checkFolder(" ~/work/project/ ", base), project);
    assert.equal(await checkFolder(join(project, "manual"), base), join(project, "docs"));
    assert.equal(await checkFolder("~/Library/CloudStorage/OneDrive-Work", base), join(base, "Library/CloudStorage/OneDrive-Work"));
    for (const path of ["", 5, "work/project", "~", "/", join(base, ".."), "~/work/..", "~/work/project/up", "~/missing", "~/outside.txt", "~/.ssh", "~/.ssh/keys",
        "~/Library", "~/Library/Cookies", "~/Library/CloudStorage", "~/work/project/.git"]) await assert.rejects(checkFolder(path, base), undefined, String(path));
});

test("a harness reaches the tools through the relay and nothing else", async t => {
    const { base, project } = home(t);
    const { server, setup } = await serveTools(join(base, "tools"), folderTools([project]));
    const child = spawn(setup.command, setup.args, { stdio: ["pipe", "pipe", "inherit"] });
    t.after(() => { child.kill(); server.close(); });
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    const ask = async (method, params) => { child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) + "\n"); return JSON.parse((await lines.next()).value); };
    assert.equal((await ask("initialize", { protocolVersion: "2025-06-18" })).result.protocolVersion, "2025-06-18");
    child.stdin.write('not json\n{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    assert.deepEqual((await ask("tools/list")).result.tools.map(item => item.name), ["list_files", "read_file", "search_files"]);
    assert.match((await ask("tools/call", { name: "read_file", arguments: { path: "project/notes.txt" } })).result.content[0].text, /Friday/);
    const refused = (await ask("tools/call", { name: "read_file", arguments: { path: "project/.env" } })).result;
    assert.equal(refused.isError, true);
    assert.doesNotMatch(refused.content[0].text, /TOP-SECRET/);
    assert.ok((await ask("resources/list")).error);
});

// Approves everything unless told otherwise, and keeps what the person was shown.
function editor(folders, editable, answer = () => ({}), trusted = []) {
    const shown = [], undos = [], problems = [];
    const { call, list } = folderTools(folders, { editable, trusted, async propose(change) {
        shown.push(change);
        return { saved: undo => undos.push(undo), failed: message => problems.push(message), ...await answer(change) };
    } });
    return { call, list, shown, undos, problems };
}

test("changes are saved only after approval, exactly as shown, and can be undone", async t => {
    const { project } = home(t), at = name => join(project, name), read = name => readFileSync(at(name), "utf8");
    let refuse = true;
    const { call, shown, undos } = editor([project], [project], () => refuse ? { refused: "no" } : {});
    chmodSync(at("notes.txt"), 0o755);
    const change = { path: "project/notes.txt", old_text: "Friday", new_text: "Monday" };
    await assert.rejects(call("edit_file", change), /no/);
    await assert.rejects(call("create_file", { path: "project/new/deep/a.txt", content: "one\ntwo" }), /no/);
    assert.match(read("notes.txt"), /Friday/);
    assert.equal(existsSync(at("new")), false, "not even a folder is made before approval");
    refuse = false;
    await call("edit_file", change);
    assert.equal(read("notes.txt"), "First line\nThe Launch is on Monday\n");
    assert.equal(statSync(at("notes.txt")).mode & 0o777, 0o755);
    assert.deepEqual(shown.at(-1), { path: "project/notes.txt", line: 1, lines: [" First line", "-The Launch is on Friday", "+The Launch is on Monday"] });
    await call("create_file", { path: "project/new/deep/a.txt", content: "one\ntwo" });
    assert.equal(read("new/deep/a.txt"), "one\ntwo");
    assert.deepEqual(shown.at(-1), { path: "project/new/deep/a.txt", created: true, line: 1, lines: ["+one", "+two"] });
    // Undo never throws away what someone wrote since.
    writeFileSync(at("new/deep/a.txt"), "mine");
    await assert.rejects(undoChange(undos[1]), /changed since/);
    assert.equal(read("new/deep/a.txt"), "mine");
    writeFileSync(at("new/deep/a.txt"), "one\ntwo");
    await undoChange(undos[1]);
    assert.equal(existsSync(at("new")), false);
    await undoChange(undos[0]);
    assert.match(read("notes.txt"), /Friday/);
    await assert.rejects(undoChange(undos[0]), /changed since/);
});

test("agents cannot change anything outside the folders they may edit", async t => {
    const { base, project } = home(t), docs = join(project, "docs"), other = join(base, "work/project-two");
    const { call, shown } = editor([project, other], [project]);
    linkSync(join(base, "outside.txt"), join(project, "twin.txt"));
    writeFileSync(join(project, "old.txt"), Buffer.from([0x63, 0x61, 0x66, 0xe9]));
    writeFileSync(join(project, "twice.txt"), "same same");
    for (const [path, old_text] of [["project-two/launch.txt", "launch"], ["project/link.txt", "launch"], ["project/up/outside.txt", "launch"], ["project/../../outside.txt", "launch"],
        ["project/twin.txt", "launch"], ["project/.env", "launch"], ["project/settings.txt", "launch"], ["project/.git/config", "launch"], ["project/old.txt", "caf"],
        ["project/twice.txt", "same"], ["project/twice.txt", "missing"], ["project/twice.txt", ""], ["project/docs", "x"], ["project/missing.txt", "x"]]) {
        await assert.rejects(call("edit_file", { path, old_text, new_text: "HACKED" }), undefined, path);
    }
    await assert.rejects(call("edit_file", { path: "project/twice.txt", old_text: "same same", new_text: "same same" }));
    for (const path of ["project-two/new.txt", "project/notes.txt", "project/up/new.txt", "project/up/sub/new.txt", "project/link.txt", "project/link.txt/new.txt", "project/../new.txt", "project/docs/../../new.txt",
        "project", "project/", "project//new.txt", "project/.env.production", "project/.ENV", "project/.git/hooks/pre-commit", "project/new/.ssh/config", "project/docs/new.pem",
        "/tmp/new.txt", "~/new.txt", join(base, "new.txt"), "project/a\nb.txt", "project/a\u202etxt.sh", "project/notes.txt/new.txt"]) {
        await assert.rejects(call("create_file", { path, content: "HACKED" }), undefined, path);
    }
    assert.deepEqual(shown, [], "none of these may even be offered");
    assert.equal(readFileSync(join(base, "outside.txt"), "utf8"), "TOP-SECRET launch");
    // The folder closest to the file decides, whichever way they are nested and whichever name is used.
    const inner = editor([project, docs], [project]), outer = editor([project, docs], [docs]);
    for (const path of ["project/docs/plan.md", "docs/plan.md"]) {
        await assert.rejects(inner.call("edit_file", { path, old_text: "launch", new_text: "x" }), /not change/);
        await outer.call("edit_file", { path, old_text: "launch", new_text: "launch!" });
    }
    await assert.rejects(outer.call("create_file", { path: "project/new.txt", content: "x" }), /not change/);
    // Without a folder to change, the tools are not there at all.
    assert.deepEqual(folderTools([project]).list.map(item => item.name), ["list_files", "read_file", "search_files"]);
    await assert.rejects(folderTools([project]).call("edit_file", { path: "project/notes.txt", old_text: "First", new_text: "x" }));
});

test("a change made while the person decides is never overwritten", async t => {
    const { base, project } = home(t), file = join(project, "notes.txt");
    let meanwhile;
    const { call, undos, problems } = editor([project], [project], () => meanwhile());
    const change = { path: "project/notes.txt", old_text: "Friday", new_text: "Monday" };
    meanwhile = () => writeFileSync(file, "I wrote this. Friday");
    await assert.rejects(call("edit_file", change), /nothing was changed/);
    assert.equal(readFileSync(file, "utf8"), "I wrote this. Friday");
    meanwhile = () => { rmSync(file); symlinkSync(join(base, "outside.txt"), file); };
    await assert.rejects(call("edit_file", { ...change, old_text: "wrote" }), /nothing was changed/);
    meanwhile = () => writeFileSync(join(project, "new.txt"), "mine");
    await assert.rejects(call("create_file", { path: "project/new.txt", content: "theirs" }), /nothing was changed/);
    assert.equal(readFileSync(join(project, "new.txt"), "utf8"), "mine");
    meanwhile = () => symlinkSync(base, join(project, "later"));
    await assert.rejects(call("create_file", { path: "project/later/new.txt", content: "theirs" }), /nothing was changed/);
    assert.equal(existsSync(join(base, "new.txt")), false);
    assert.equal(readFileSync(join(base, "outside.txt"), "utf8"), "TOP-SECRET launch");
    assert.equal(problems.length, 4);
    assert.equal(undos.length, 0);
    // Two at once are offered one after the other, so the second builds on the first.
    writeFileSync(join(project, "list.txt"), "a b");
    meanwhile = () => {};
    await Promise.all([["a", "1"], ["b", "2"]].map(([old_text, new_text]) => call("edit_file", { path: "project/list.txt", old_text, new_text })));
    assert.equal(readFileSync(join(project, "list.txt"), "utf8"), "1 2");
});

test("the person sees every changed line, including characters that hide", async t => {
    const { project } = home(t), { call } = editor([project], [project]);
    assert.deepEqual(changedLines("a\nb\nc\nd\ne\nf", "a\nb\nc\nX\nY\ne\nf"), { line: 2, lines: [" b", " c", "-d", "+X", "+Y", " e", " f"] });
    assert.deepEqual(changedLines("a", "a\n").lines, [" a", "+"]);
    assert.deepEqual(changedLines("a\n", "").lines, ["-a", "-"]);
    assert.deepEqual(changedLines("", "a\nb\n").lines, ["+a", "+b"]);
    assert.deepEqual(changedLines("", "ok\u202e\u200b\u{e0041}\r\tend").lines, ["+ok\\u{202e}\\u{200b}\\u{e0041}\\u{d}\tend"]);
    writeFileSync(join(project, "windows.txt"), "one\r\ntwo\r\nthree\r\n");
    await call("edit_file", { path: "project/windows.txt", old_text: "one\ntwo", new_text: "one\n2\n2b" });
    assert.equal(readFileSync(join(project, "windows.txt"), "utf8"), "one\r\n2\r\n2b\r\nthree\r\n");
});

test("without asking, only ordinary files in the chosen folder are saved straight away", async t => {
    const { base, project } = home(t), docs = join(project, "docs"), other = join(base, "work/project-two");
    const { call, shown } = editor([project, docs, other], [project, docs], undefined, [project]);
    const rule = async (name, input) => { await call(name, input); const { auto, always } = shown.at(-1); return auto ? "saved" : always ? "always asks" : "asks"; };
    const add = path => rule("create_file", { path, content: "x" }), edit = path => rule("edit_file", { path, old_text: "x", new_text: "xx" });
    for (const path of ["project/ideas.md", "project/a/b/ideas.md", "project/claude-ideas.md", "project/agents/list.md"]) assert.equal(await add(path), "saved", path);
    // These can start programs, or tell other AI tools what to do.
    for (const path of ["project/.vscode/tasks.json", "project/.zshrc", "project/a/.github/workflows/x.yml", "project/CLAUDE.md", "project/claude.MD", "project/a/AGENTS.md", "project/CLAUDE.local.md", "project/GEMINI.md"]) {
        await rule("create_file", { path, content: "x" }).then(result => assert.equal(result, "always asks", path), error => assert.match(error.message, /already exists/, path));
    }
    assert.equal(await edit("project/ideas.md"), "saved");
    writeFileSync(join(project, "run.sh"), "x");
    chmodSync(join(project, "run.sh"), 0o744);
    assert.equal(await edit("project/run.sh"), "always asks");
    // The real file decides, not the harmless name of a link to it.
    symlinkSync(join(project, ".vscode"), join(project, "plain"));
    symlinkSync(join(project, ".zshrc"), join(project, "plain.txt"));
    assert.equal(await edit("project/plain.txt"), "always asks");
    assert.equal(await add("project/plain/new.json"), "always asks");
    // The closest folder decides here too.
    for (const path of ["project/docs/new.md", "docs/other.md"]) assert.equal(await add(path), "asks", path);
    await assert.rejects(call("create_file", { path: "project-two/new.txt", content: "x" }), /not change/);
    // Everything that was closed stays closed.
    const before = shown.length;
    for (const path of ["project/.env", "project/.git/hooks/pre-commit", "project/up/new.txt", "project/../new.txt", "project/new.pem"]) await assert.rejects(add(path), undefined, path);
    await assert.rejects(call("edit_file", { path: "project/link.txt", old_text: "launch", new_text: "x" }));
    assert.equal(shown.length, before);
    // A folder that is not editable cannot skip asking either.
    await assert.rejects(editor([other], [], undefined, [other]).call("create_file", { path: "project-two/new.txt", content: "x" }));
});
