import { teamsLink, bookmarkType } from "./links.mjs";

const form = document.querySelector("#compose");
const field = id => document.getElementById(id);
const modes = {
    chat: ["Open chat in Teams", "Review your draft in Teams before sending."],
    call: ["Open call in Teams", "Teams will ask you to confirm the call."],
    meeting: ["Schedule in Teams", "Choose a time and send the invitation in Teams."],
};
function refresh() {
    const mode = form.elements.mode.value;
    for (const name of Object.keys(modes)) field(name).hidden = name !== mode;
    field("people").required = mode !== "meeting";
    field("hint").textContent = (mode === "meeting" ? "Optional. " : "") + "Separate addresses with commas.";
    form.querySelector("button").textContent = modes[mode][0] + " ↗";
    field("note").textContent = modes[mode][1];
}
if (["#meeting", "#call"].includes(location.hash)) form.elements.mode.value = location.hash.slice(1);
form.addEventListener("change", refresh);
refresh();
form.addEventListener("submit", event => {
    event.preventDefault();
    const link = teamsLink(form.elements.mode.value, {
        people: field("people").value,
        subject: field("subject").value,
        message: field("message").value,
        video: field("video").checked,
    });
    window.open(link, "_blank", "noopener,noreferrer");
});

const labels = { channel: "Open team channel", meeting: "Join recurring meeting" };
const bookmarks = document.querySelector("nav");
const storageKey = kind => "mehkama.teams." + kind;
function showBookmarks() {
    bookmarks.replaceChildren();
    for (const [kind, label] of Object.entries(labels)) {
        const url = localStorage.getItem(storageKey(kind));
        if (!url || bookmarkType(url) !== kind) continue;
        const link = document.createElement("a");
        link.textContent = label + " ↗";
        link.href = url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        const remove = document.createElement("button");
        remove.textContent = "Unpin";
        remove.ariaLabel = "Unpin " + kind;
        remove.onclick = () => {
            localStorage.removeItem(storageKey(kind));
            showBookmarks();
            field("status").textContent = "Link removed.";
        };
        bookmarks.append(link, remove);
    }
}
try {
    showBookmarks();
} catch {
    field("pins").hidden = true;
}
field("pin").addEventListener("submit", event => {
    event.preventDefault();
    const url = field("destination").value.trim();
    const kind = bookmarkType(url);
    if (!kind) {
        field("status").textContent = "Use a Microsoft Teams channel or meeting join link.";
        return;
    }
    try {
        localStorage.setItem(storageKey(kind), url);
        showBookmarks();
        field("destination").value = "";
        field("pins").open = false;
        field("status").textContent = "Pinned above the Teams controls.";
    } catch {
        field("status").textContent = "Browser storage is unavailable.";
    }
});
