const field = id => document.getElementById(id);
const status = message => { field("sync-status").textContent = message; };
const channel = new BroadcastChannel("mehkama-ms");
const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
let generation = 0;
let signedIn = false;
let syncing = false;

function link(label, href) {
    const node = document.createElement(href ? "a" : "span");
    node.textContent = label + (href ? " ↗" : "");
    if (href) {
        node.href = href;
        node.rel = "noopener noreferrer";
        node.target = "_blank";
    }
    return node;
}

function render(id, items) {
    const list = field(id);
    list.replaceChildren();
    if (!items?.length) {
        const empty = document.createElement("li");
        empty.textContent = items === null ? "Sync failed. Check your Microsoft permissions and refresh."
            : id === "groups" ? "No group chats found." : "No events this week.";
        list.append(empty);
        return;
    }
    for (const item of items) {
        const row = document.createElement("li");
        if (id === "groups") row.append(link(item.name, item.url));
        else {
            const when = document.createElement("small");
            const start = new Date(item.start), end = new Date(item.end);
            when.textContent = day.format(start) + " · " + (item.allDay ? "All day" : time.format(start) + " – " + time.format(end));
            row.append(when, link(item.title, item.calendar));
            if (item.join) row.append(" · ", link("Join", item.join));
        }
        list.append(row);
    }
}

async function refresh() {
    if (!signedIn || syncing) return;
    const current = generation;
    syncing = field("sync").disabled = true;
    status("Syncing with Microsoft…");
    try {
        const response = await fetch("/ms/sync", { method: "POST" });
        if (current !== generation) return;
        if (response.status === 401) return check();
        if (!response.ok) throw Error();
        const data = await response.json();
        if (current !== generation) return;
        render("groups", data.groups);
        render("events", data.events);
        status((data.groups && data.events ? "Updated " : "Some data unavailable · ") + time.format(new Date(data.updated)));
    } catch {
        if (current === generation) status("Could not refresh. Try again shortly.");
    } finally {
        if (current === generation) syncing = field("sync").disabled = false;
    }
}

async function check() {
    const current = ++generation;
    syncing = field("sync").disabled = signedIn = false;
    field("groups").replaceChildren();
    field("events").replaceChildren();
    field("signed-in").hidden = field("setup").hidden = true;
    try {
        const response = await fetch("/ms/status");
        if (!response.ok) throw Error();
        const info = await response.json();
        if (current !== generation) return;
        signedIn = info.signedIn;
        field("signed-in").hidden = !signedIn;
        field("setup").hidden = signedIn;
        if (signedIn) return refresh();
        field("registration").hidden = info.configured;
        for (const input of field("registration").querySelectorAll("input")) {
            input.disabled = info.configured;
            input.required = !info.configured;
            input.pattern = "[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}";
            input.title = "Enter the public ID from Microsoft Entra.";
            try { input.value = localStorage.getItem("mehkama.ms." + input.name) || ""; } catch {}
        }
        status("See group chats and upcoming events here. Message contents stay in Teams.");
    } catch {
        status("Sync service unavailable. You can still open Teams.");
    }
}

field("connect").onsubmit = () => {
    try {
        for (const [name, value] of new FormData(field("connect"))) localStorage.setItem("mehkama.ms." + name, value);
    } catch {}
    status("Complete sign-in in the new tab.");
};
field("disconnect").onclick = async () => {
    try {
        const response = await fetch("/ms/disconnect", { method: "POST" });
        if (!response.ok) throw Error();
        channel.postMessage("disconnect");
        await check();
    } catch { status("Could not disconnect. Try again."); }
};
field("sync").onclick = refresh;
channel.onmessage = event => event.data === "error" ? status("Sign-in failed. Check your registration and try again.") : check();
setInterval(() => { if (!document.hidden) refresh(); }, 300000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
check();
