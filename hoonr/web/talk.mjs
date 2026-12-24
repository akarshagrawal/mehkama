import { contactLabels, eventName, readMessage, sendMessage, meetingSpot } from "./conversations.mjs";

const $ = id => document.getElementById(id);
// The meeting API maintains the participant list as visitors join and leave.
let proximity, leaveSubscription;
const joinedWith = id => proximity?.participants.some(player => player.playerId === id);
const joinSubscription = WA.player.meetings.onJoin().subscribe(meeting => {
    if (meeting.kind !== "default" && meeting.kind !== "proximity") return;
    leaveSubscription?.unsubscribe();
    proximity = meeting;
    leaveSubscription = meeting.onLeave().subscribe(() => { proximity = undefined; });
});
await WA.onInit();
const panel = (await WA.ui.website.getAll()).find(item => item.url === location.href);
const map = await fetch(WA.room.mapURL).then(response => response.json());
$("place").textContent = map.properties.find(p => p.name === "mapName").value;
await WA.players.configureTracking({ players: true, movement: true });

const messages = [];
let thread = null;
let walking = false;
const isOpen = () => !$("panel").hidden;
const unread = id => messages.filter(item => item.unread && item.thread === id).length;
const badge = count => count ? " (" + count + ")" : "";

function refresh() {
    const current = WA.players.get(thread);
    const total = messages.filter(item => item.unread).length;
    $("unread").hidden = !total;
    $("unread").textContent = total > 9 ? "9+" : total;
    $("room").textContent = "Room" + badge(unread(null));
    $("room").setAttribute("aria-pressed", String(thread === null));
    const people = $("people");
    const contacts = new Map([...WA.players.list()].map(person => [person.playerId, person.name]));
    for (const item of messages) {
        if (!item.mine && item.thread !== null && !contacts.has(item.thread)) contacts.set(item.thread, item.author);
    }
    if (thread !== null && !contacts.has(thread)) contacts.set(thread, "Visitor #" + thread);
    const pending = total - unread(null);
    people.replaceChildren(new Option(contacts.size ? "Direct message" + badge(pending) : "No one in view", ""));
    const labels = contactLabels(contacts);
    for (const [id, name] of labels) {
        people.add(new Option(name + (WA.players.get(id) ? "" : " · away") + badge(unread(id)), id));
    }
    people.value = thread ?? "";
    people.classList.toggle("active", thread !== null);
    $("audience").textContent = thread === null ? "Everyone in this room can read and reply." :
        current ? "Direct message to " + labels.get(thread) : "Out of view. Messaging is paused.";
    $("invite").hidden = !current;
    $("send").disabled = $("text").disabled = thread !== null && !current;
}

async function join({ thread: id, peers = [] }) {
    if (walking) return;
    if (!WA.players.get(id)) {
        $("status").textContent = "They’re out of view. Try again when they return.";
        return;
    }
    walking = true;
    try {
        if (!joinedWith(id)) {
            const from = await WA.player.getPosition();
            const target = WA.players.get(id);
            if (!target) throw Error();
            const positions = [...new Set(peers)].map(peer => WA.players.get(peer)?.position);
            const spot = meetingSpot(map, target.position, from, positions);
            if (!spot) throw Error();
            $("status").textContent = "Walking over…";
            const result = await WA.player.moveTo(spot.x, spot.y);
            if (result.cancelled) throw Error();
            // Joining is asynchronous and a full or locked group may reject us.
            for (let i = 0; i < 40 && !joinedWith(id) && WA.players.get(id); i++) {
                await new Promise(resolve => setTimeout(resolve, 100));
            }
        }
        if (thread === id) $("status").textContent = joinedWith(id)
            ? "You’re in the same circle. Check your mic and camera above."
            : "Couldn’t confirm the call. Move closer or check whether the group is full or locked.";
    } catch {
        if (thread === id) $("status").textContent = "Couldn’t walk there. Move closer and try again.";
    } finally {
        walking = false;
    }
}

function render() {
    const list = $("messages");
    list.replaceChildren();
    for (const item of messages) {
        if (item.thread !== thread) continue;
        if (isOpen()) item.unread = false;
        const row = document.createElement("article");
        const by = document.createElement("b"), body = document.createElement("p");
        if (item.mine) row.className = "mine";
        by.textContent = item.author;
        body.textContent = item.text;
        row.append(by, body);
        if (item.invite && !item.mine) {
            const button = document.createElement("button");
            button.className = "join";
            button.textContent = "Walk over to join";
            button.onclick = () => join(item);
            row.append(button);
        }
        list.append(row);
    }
    if (!list.childElementCount) list.textContent = thread === null ?
        "Say hello to the room, or choose someone in view for a direct message." :
        "Send a note or invite them to come over. Anyone standing close can join the call.";
    list.scrollTop = list.scrollHeight;
    refresh();
}

function select(id) {
    if (thread !== id) $("text").value = "";
    thread = id;
    $("status").textContent = "";
    render();
}

function show(open) {
    panel.size = open ? { width: "min(376px, 96vw)", height: "min(565px, 78vh)" } :
        { width: "172px", height: "60px" };
    $("panel").hidden = !open;
    $("launcher").hidden = open;
    $("launcher").setAttribute("aria-expanded", String(open));
    if (open) {
        select(messages.find(item => item.unread)?.thread ?? (unread(null) ? null : thread));
        $("text").focus();
    } else {
        document.activeElement?.blur();
        window.parent.focus();
    }
}

function add(item) {
    messages.push(item);
    if (messages.length > 100) messages.shift();
    if (item.thread === thread && isOpen()) render();
    else refresh();
}

async function send(invite) {
    const destination = thread, text = $("text").value;
    try {
        const item = await sendMessage(WA, destination, text, invite, proximity);
        add(item);
        if (thread === destination) {
            $("status").textContent = "";
            if (!invite && $("text").value === text) $("text").value = "";
        }
    } catch {
        $("status").textContent = "Couldn’t send. Check the recipient and your connection.";
    }
}

const subscriptions = [
    joinSubscription,
    WA.event.on(eventName).subscribe(event => {
        const item = readMessage(event, WA.player.playerId, WA.players.get(event.senderId));
        if (item) add({ ...item, unread: true });
    }),
    WA.players.onPlayerEnters.subscribe(refresh),
    WA.players.onPlayerLeaves.subscribe(refresh),
];
window.addEventListener("pagehide", () => {
    leaveSubscription?.unsubscribe();
    subscriptions.forEach(sub => sub.unsubscribe());
}, { once: true });
$("launcher").onclick = () => show(true);
$("launcher").disabled = false;
$("close").onclick = () => show(false);
$("room").onclick = () => select(null);
$("people").onchange = event => select(event.target.value ? Number(event.target.value) : null);
$("nearby").onclick = () => { show(false); WA.chat.open(); };
$("invite").onclick = () => send(true);
document.querySelector("form").onsubmit = event => {
    event.preventDefault();
    if ($("text").value.trim()) void send(false);
};
document.onkeydown = event => { if (event.key === "Escape") show(false); };
refresh();
