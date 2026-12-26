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
let editing;

function show(id) {
    for (const part of ["#list", "#edit", "#chat"]) $(part).hidden = part !== id;
}
function fail(error) {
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
            make("small", { textContent: `${desks[agent.desk].name} · ${label(harnesses, agent.harness)}${agent.busy ? " · Answering…" : ""}` }))))));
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
    $("#settings").replaceChildren();
    $("#delete").hidden = !editing;
    show("#edit");
    if (!editing) form.elements.name.focus();
    await settings(agent.settings);
}
form.harness.onchange = () => { $("#settings").replaceChildren(); settings({}); };
form.onsubmit = async event => {
    event.preventDefault();
    const save = event.submitter;
    save.disabled = true;
    try {
        const agent = await helper("/agents" + (editing ? "/" + editing.id : ""), editing ? "PUT" : "POST", {
            name: form.elements.name.value, character: form.character.value, desk: Number(form.desk.value),
            instructions: form.instructions.value, harness: form.harness.value, settings: picked(),
        });
        campus.postMessage("changed");
        location.hash = agent.id;
    } catch (error) { fail(error); }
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
                return [
                    ...(entry.text ? [make("p", { className: entry.from, textContent: entry.text })] : []),
                    ...(entry.error ? [make("p", { className: "note", textContent: entry.error }, ...(entry.command ? [make("code", { textContent: entry.command })] : []))] : []),
                    ...(entry.stopped ? [make("p", { className: "note", textContent: "Stopped." })] : []),
                    ...(waiting && !entry.text ? [make("p", { className: "note", textContent: agent.name + " is thinking…" })] : []),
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
const reopen = () => open().catch(fail);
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
$("#fresh").onclick = () => helper(`/agents/${talking()}/messages`, "DELETE").then(reopen).catch(fail);

async function open() {
    const now = ++visit, page = talking();
    const state = await helper("/agents");
    if (now !== visit) return;
    fail();
    if (!page) return list(state);
    if (page === "new") return edit(state);
    if (page.startsWith("edit-")) return edit(state, page.slice(5));
    if (!state.agents.some(agent => agent.id === page)) return location.replace("#");
    return chat(state.harnesses, page);
}
$("#problem button").onclick = reopen;
window.onhashchange = () => { show(); reopen(); };
reopen();
