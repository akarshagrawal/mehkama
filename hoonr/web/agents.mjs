import { characters, desks } from "./desks.mjs";
import { helper } from "./helper.mjs";

const $ = selector => document.querySelector(selector);
const make = (tag, props, ...children) => {
    const element = Object.assign(document.createElement(tag), props);
    element.append(...children);
    return element;
};
const portrait = character => make("img", { src: character + ".png", width: 96, height: 128, alt: "" });
const campus = new BroadcastChannel("mehkama-agents");
const form = $("#edit"), log = $("#log"), message = $("#message");
// Counts page changes, so a slow answer never draws over the page that replaced it.
let visit = 0;
let editing, folders = [], editable = [], trusted = [], connectors = [];

function show(id) {
    for (const part of ["#list", "#edit", "#chat"]) $(part).hidden = part !== id;
}
// Trying again redraws the page, so do not offer it where that would lose what was typed.
function fail(error, retry = true) {
    $("#problem button").hidden = !retry;
    $("#problem").hidden = !error;
    if (!error) return;
    $("#problem p").textContent = error.message;
    $("#problem code").textContent = error.command ?? "";
    $("#problem code").hidden = !error.command;
    $("#problem").scrollIntoView({ block: "nearest" });
}
const label = (harnesses, id) => harnesses.find(item => item.id === id)?.label ?? id;

async function list({ agents, harnesses }) {
    $("#empty").hidden = agents.length > 0;
    $("#list ul").replaceChildren(...agents.map(agent => make("li", {}, make("a", { href: "#" + agent.id }, portrait(agent.character),
        make("span", {}, make("b", { textContent: agent.name }),
            make("small", { textContent: `${desks[agent.desk].name} · ${label(harnesses, agent.harness)}${agent.waiting ? " · Waiting for you" : agent.busy ? " · Answering…" : ""}` }))))));
    $("#list .button").hidden = agents.length >= desks.length;
    show("#list");
}

// Asks the harness what it offers, because models and reasoning levels differ by plan.
async function settings(chosen) {
    const now = visit, harness = form.harness.value;
    const save = form.querySelector("button:not([type])");
    const current = () => now === visit && harness === form.harness.value;
    save.disabled = true;
    $("#settings-status").textContent = "Checking models…";
    try {
        const options = await helper("/options", "POST", { harness, model: chosen.model });
        if (!current()) return;
        $("#settings").replaceChildren(...options.map(option => {
            const select = make("select", { name: option.id }, ...option.options.flatMap(item => item.options ?? item).map(item =>
                make("option", { value: item.value, textContent: item.name, title: item.description ?? "" })));
            select.dataset.setting = option.id;
            select.value = chosen[option.id] ?? option.currentValue;
            // A level that the new model lacks goes back to that model's own default.
            if (!select.value) select.value = option.currentValue;
            if (option.category === "model") select.onchange = () => settings(picked());
            return make("label", {}, option.name, select);
        }));
        save.disabled = false;
        fail();
    } catch (error) {
        if (!current()) return;
        $("#settings").replaceChildren();
        fail(error);
    }
    $("#settings-status").textContent = "";
}
const picked = () => Object.fromEntries([...document.querySelectorAll("[data-setting]")].map(select => [select.dataset.setting, select.value]));

// What is connected to the person's Claude. Finding out takes a few seconds.
async function drawConnectors() {
    const now = visit, status = $("#connectors small"), current = () => now === visit && form.harness.value === "claude";
    $("#connectors").hidden = form.harness.value !== "claude";
    $("#connectors ul").replaceChildren();
    if (!current()) return;
    status.textContent = "Checking what is connected to your Claude…";
    try {
        const found = await helper("/connectors", "POST");
        if (!current()) return;
        connectors = connectors.filter(name => found.some(item => item.name === name));
        const [listed, others] = [true, false].map(wanted => found.filter(({ name, ready }) => (ready || connectors.includes(name)) === wanted));
        $("#connectors ul").replaceChildren(...listed.map(({ name, ready }) => make("li", {}, make("label", {}, make("input", {
            type: "checkbox", checked: connectors.includes(name),
            onchange({ target }) { connectors = connectors.filter(item => item !== name).concat(target.checked ? name : []); },
        }), ready ? name : `${name} (not connected)`))));
        status.textContent = (listed.length ? "" : "Nothing is connected yet. ") + (others.length ? `Connect ${others.map(item => item.name).join(", ")} in your Claude settings to use them here.` : "");
    } catch (error) { if (current()) status.textContent = `Your connected tools could not be checked. ${error.message}`; }
}

function drawFolders() {
    $("#folders ul").replaceChildren(...folders.map(folder => make("li", {},
        make("span", {}, make("b", { textContent: folder.split("/").at(-1) }), make("small", { textContent: folder })),
        make("select", { ariaLabel: `What the agent can do in ${folder}`, onchange({ target }) {
            [editable, trusted] = [editable, trusted].map(list => list.filter(item => item !== folder));
            if (target.value !== "read") editable.push(folder);
            if (target.value === "trust") trusted.push(folder);
        } }, make("option", { value: "read", textContent: "Read only" }), make("option", { value: "ask", textContent: "Ask before editing", selected: editable.includes(folder) }),
            make("option", { value: "trust", textContent: "Edit without asking", selected: trusted.includes(folder) })),
        make("button", { type: "button", className: "quiet", textContent: "Remove", ariaLabel: `Remove ${folder}`, onclick() {
            [folders, editable, trusted] = [folders, editable, trusted].map(list => list.filter(item => item !== folder));
            drawFolders();
            $("#folders > button").focus();
        } }))));
}
$("#folders > button").onclick = async ({ target }) => {
    const now = visit;
    target.disabled = true;
    target.textContent = "Choose in the window that opened…";
    try {
        let { folders: chosen, typed } = await helper("/folders", "POST");
        if (typed) chosen = [prompt("Full path of the folder")?.trim()].filter(Boolean);
        if (now === visit) {
            folders = [...new Set([...folders, ...chosen])];
            drawFolders();
            fail();
        }
    } catch (error) { if (now === visit) fail(error, false); }
    target.textContent = "Choose folder…";
    target.disabled = false;
};

async function edit({ agents, harnesses }, id) {
    editing = agents.find(agent => agent.id === id);
    if (id && !editing) return location.replace("#");
    const taken = new Set(agents.filter(agent => agent !== editing).map(agent => agent.desk));
    const free = desks.findIndex((_, index) => !taken.has(index));
    const agent = editing ?? { name: "", character: characters[(agents.length + 1) % characters.length], desk: free, instructions: "", harness: harnesses[0].id, settings: {} };
    form.querySelector("h1").textContent = editing ? "Agent settings" : "New agent";
    form.querySelector("a").href = editing ? "#" + id : "#";
    form.querySelector("a").textContent = editing ? "← Back to chat" : "← All agents";
    $("#characters").replaceChildren($("#characters legend"), ...characters.map(name => make("label", { title: name[0].toUpperCase() + name.slice(1) },
        make("input", { type: "radio", name: "character", value: name, checked: name === agent.character, ariaLabel: name }), portrait(name))));
    form.desk.replaceChildren(...desks.map((desk, index) => make("option", { value: index, textContent: desk.name + (taken.has(index) ? " (taken)" : ""), disabled: taken.has(index) })));
    form.harness.replaceChildren(...harnesses.map(item => make("option", { value: item.id, textContent: item.label })));
    // form.name is the form's own name in some browsers, so go through elements.
    form.elements.name.value = agent.name;
    form.desk.value = agent.desk;
    form.harness.value = agent.harness;
    form.instructions.value = agent.instructions;
    folders = agent.folders ?? [];
    editable = agent.editable ?? [];
    trusted = agent.trusted ?? [];
    connectors = agent.connectors ?? [];
    drawFolders();
    drawConnectors();
    $("#settings").replaceChildren();
    $("#delete").hidden = !editing;
    show("#edit");
    if (!editing) form.elements.name.focus();
    await settings(agent.settings);
}
form.harness.onchange = () => { drawConnectors(); $("#settings").replaceChildren(); settings({}); };
form.onsubmit = async event => {
    event.preventDefault();
    const save = event.submitter;
    save.disabled = true;
    try {
        const agent = await helper("/agents" + (editing ? "/" + editing.id : ""), editing ? "PUT" : "POST", {
            name: form.elements.name.value, character: form.character.value, desk: Number(form.desk.value),
            instructions: form.instructions.value, harness: form.harness.value, settings: picked(), folders, editable, trusted,
            connectors: form.harness.value === "claude" ? connectors : [],
        });
        campus.postMessage("changed");
        location.hash = agent.id;
    } catch (error) { fail(error, false); }
    save.disabled = false;
};
$("#delete").onclick = async () => {
    if (!confirm(`Delete ${editing.name} and this conversation? This cannot be undone.`)) return;
    try {
        await helper("/agents/" + editing.id, "DELETE");
        campus.postMessage("changed");
        location.hash = "";
    } catch (error) { fail(error); }
};

const outcomes = { deciding: "Saving…", saving: "Saving…", saved: "Saved", used: "Approved", rejected: "Rejected", cancelled: "Stopped before you decided, so nothing happened.",
    expired: "No decision after 10 minutes, so nothing happened.", undoing: "Putting it back…", undone: "Undone" };
// Newest first, because each change was made on top of the one before.
const act = (id, changes, textContent, decision, className = "") => make("button", { type: "button", textContent, className, async onclick() {
    for (const button of log.querySelectorAll(".change button")) button.disabled = true;
    let problem;
    try { for (const change of changes.toReversed()) await helper(`/agents/${id}/changes/${change.id}`, "POST", { decision }); } catch (error) { problem = error; }
    reopen(problem);
} });
// One change the agent wants to make, or made, or one use of a connected tool.
function changeCard(id, change, busy) {
    const count = [["+", "added"], ["-", "removed"]].map(([mark, word]) => [change.lines.filter(line => line[0] === mark).length, word]).filter(([lines]) => lines)
        .map(([lines, word], index) => `${lines} ${index ? "" : lines === 1 ? "line " : "lines "}${word}`).join(", ");
    const waiting = change.state === "waiting", kinds = { "-": "del", "+": "ins", " ": "span" };
    const title = change.use ? (waiting ? `Use ${change.path}` : change.path) : `${waiting ? change.created ? "Create" : "Change" : change.created ? "New file" : "Change to"} ${change.path} (${count})`;
    const lines = make("pre", { tabIndex: 0, ariaLabel: change.use ? "Everything it will send" : `Lines from ${change.line}. Removed lines start with minus, added lines with plus.` },
        ...change.lines.map(line => make(kinds[line[0]], { textContent: line + "\n" })));
    const outcome = change.state === "failed" ? `Not saved. ${change.problem}` : outcomes[change.state] + (change.auto && change.state === "saved" ? " without asking" : "");
    return make("div", { className: "change" }, ...(waiting
        ? [make("b", { textContent: title }), lines, ...(change.always ? [make("small", { textContent: "Hidden files, programs and instructions for AI tools always need your approval." })] : []),
            ...(change.use ? [make("small", { textContent: "It does this as you. It cannot be undone here." })] : []),
            make("div", {}, act(id, [change], "Approve", "approve"), act(id, [change], "Reject", "reject", "quiet"))]
        : [make("details", {}, make("summary", { textContent: title }), lines),
            make("div", {}, make("small", { textContent: outcome }), ...(change.state === "saved" && !busy ? [act(id, [change], "Undo", "undo", "quiet")] : []))]));
}

// Draws the conversation, then keeps asking for more while the agent answers. Closing the panel loses nothing.
async function chat(harnesses, id) {
    const now = visit;
    let drawn, wasBusy = false;
    for (;;) {
        const { agent, messages } = await helper(`/agents/${id}/messages`);
        if (now !== visit) return;
        const text = JSON.stringify(messages) + agent.busy;
        if (text !== drawn) {
            const following = log.scrollHeight - log.scrollTop - log.clientHeight < 60 || drawn === undefined;
            drawn = text;
            log.replaceChildren(...messages.flatMap((entry, index) => {
                const waiting = agent.busy && index === messages.length - 1;
                const saved = (entry.changes ?? []).filter(change => change.state === "saved");
                const steps = entry.steps ?? [], step = textContent => make("p", { className: "note", textContent });
                return [
                    ...(entry.missing ? [step(`Not connected right now: ${entry.missing.join(", ")}. Connect it again in your Claude settings.`)] : []),
                    ...(steps.length > 1 ? [make("details", {}, make("summary", { textContent: waiting ? steps.at(-1) : `Looked things up ${steps.length} times` }), ...steps.map(step))] : steps.map(step)),
                    ...(entry.text ? [make("p", { className: entry.from, textContent: entry.text })] : []),
                    ...(entry.error ? [make("p", { className: "note", textContent: entry.error }, ...(entry.command ? [make("code", { textContent: entry.command })] : []))] : []),
                    ...(entry.stopped ? [make("p", { className: "note", textContent: "Stopped." })] : []),
                    ...(entry.changes ?? []).map(change => changeCard(id, change, agent.busy)),
                    ...(saved.length > 1 && !agent.busy ? [make("div", { className: "change" }, act(id, saved, `Undo all ${saved.length} changes`, "undo", "quiet"))] : []),
                    ...(waiting && !entry.text && !agent.waiting ? [make("p", { className: "note", textContent: agent.name + " is thinking…" })] : []),
                ];
            }));
            if (!messages.length) log.append(make("p", { className: "note", textContent: `Say hello to ${agent.name}.` }));
            if (following) log.scrollTop = log.scrollHeight;
        }
        $("#chat h1").textContent = agent.name;
        $("#chat header img").src = agent.character + ".png";
        // Shows what the harness says it used, which can differ from what was chosen.
        const using = messages.findLast(entry => entry.using)?.using ?? [];
        $("#using").textContent = [desks[agent.desk].name, label(harnesses, agent.harness), ...using].join(" · ");
        const names = list => list.map(folder => folder.split("/").at(-1)).join(", ");
        const { folders: readable = [], editable: changeable = [], trusted: free = [] } = agent, asking = changeable.filter(folder => !free.includes(folder));
        const changes = [asking.length && `${names(asking)} when you approve`, free.length && `${names(free)} without asking`].filter(Boolean).join(", and ");
        const linked = agent.connectors?.length ? ` It can look things up in ${agent.connectors.join(", ")}, and asks before doing anything else there.` : "";
        $("#limits").textContent = readable.length
            ? `This agent can read ${names(readable)}. ${changes ? `It can change ${changes}. It cannot delete files,` : "It cannot change files,"} run commands or browse.${linked} It can be wrong.`
            : `${linked ? "This agent" : "Chat only: this agent"} cannot open files, run commands or browse.${linked} It can be wrong.`;
        $("#change").href = "#edit-" + id;
        $("#send").hidden = agent.busy;
        $("#stop").hidden = !agent.busy;
        if ($("#chat").hidden) { show("#chat"); log.scrollTop = log.scrollHeight; message.focus(); }
        if (agent.busy !== wasBusy) campus.postMessage("changed");
        if (!agent.busy) return;
        wasBusy = true;
        await new Promise(done => setTimeout(done, 400));
        if (now !== visit) return;
    }
}
const talking = () => location.hash.slice(1);
const reopen = problem => open(problem).catch(fail);
$("#write").onsubmit = async event => {
    event.preventDefault();
    if (!$("#stop").hidden) return;
    const text = message.value;
    $("#send").disabled = true;
    try {
        await helper(`/agents/${talking()}/messages`, "POST", { text });
        message.value = "";
        await reopen();
    } catch (error) { fail(error); } finally { $("#send").disabled = false; }
};
message.onkeydown = event => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    if (!$("#send").disabled) $("#write").requestSubmit();
};
$("#find").onclick = () => campus.postMessage({ find: talking() });
$("#stop").onclick = () => { message.focus(); helper(`/agents/${talking()}/stop`, "POST").catch(fail); };
$("#fresh").onclick = () => {
    if (log.querySelector(".you") && !confirm("Clear this conversation?" + (log.querySelector(".change") ? " You will no longer be able to undo its changes." : ""))) return;
    helper(`/agents/${talking()}/messages`, "DELETE").then(() => reopen()).catch(fail);
};

async function open(problem) {
    const now = ++visit, page = talking();
    const state = await helper("/agents");
    if (now !== visit) return;
    fail(problem, !problem);
    if (!page) return list(state);
    if (page === "new") return edit(state);
    if (page.startsWith("edit-")) return edit(state, page.slice(5));
    if (!state.agents.some(agent => agent.id === page)) return location.replace("#");
    return chat(state.harnesses, page);
}
$("#problem button").onclick = () => reopen();
window.onhashchange = () => { show(); reopen(); };
reopen();
