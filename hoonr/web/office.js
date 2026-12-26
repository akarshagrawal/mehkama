import { desks, seat, seatedTiles } from "./desks.mjs";
import { helper } from "./helper.mjs";

await WA.onInit();
const current = new URL(WA.room.mapURL).pathname.split("/").pop().split(".")[0];

function openPanel(file, title, position = "right", allowApi = false) {
    WA.ui.modal.openModal({
        src: new URL(file, import.meta.url).href,
        title, position, allowApi, allowFullScreen: false,
    });
}
const teams = mode => openPanel("teams.html#" + mode, "Hoonr · Microsoft Teams");
const guide = () => openPanel("campus.html#" + current, "Hoonr campus", "center", true);
const agents = (id = "") => openPanel("agents.html#" + id, "Hoonr · AI agents");
const arcade = () => openPanel("arcade.html", "Pocket pairs", "center");
WA.ui.actionBar.addButton({
    id: "hoonr-campus", label: "Campus", toolTip: "Explore Hoonr", callback: guide,
    bgColor: "#5f4a80", textColor: "#ffffff", isGradient: false,
});
WA.ui.actionBar.addButton({
    id: "hoonr-teams", label: "Teams", toolTip: "Open Microsoft Teams", callback: () => teams("chat"),
    bgColor: "#f4f1fa", textColor: "#554675", isGradient: false,
});
WA.ui.actionBar.addButton({
    id: "hoonr-agents", label: "Agents", toolTip: "Make and chat with AI agents", callback: () => agents(),
    bgColor: "#f4f1fa", textColor: "#554675", isGradient: false,
});
WA.ui.registerMenuCommand("Campus map", { callback: guide });
WA.ui.registerMenuCommand("Microsoft Teams", { callback: () => teams("chat") });
WA.ui.registerMenuCommand("AI agents", { callback: () => agents() });

const interactions = {
    office: [
        ["Lounge", "Chat or call in Teams", () => teams("chat")],
        ["Boardroom", "Schedule a Teams meeting", () => teams("meeting")],
    ],
    garden: [["Telephone", "Call in Teams", () => teams("call")]],
    cafe: [["Cooler", "Water cooler · Start a Teams chat", () => teams("chat")]],
    games: [
        ["ArcadeCabinets", "Play Pocket pairs", arcade],
        ["Console", "Race on Violet Run", () => openPanel("race.html", "Violet Run", "center")],
        ["Billiards", "Shoot pool", () => openPanel("pool.html", "Corner pocket", "center")],
        ["PianoKeys", "Play the piano", () => openPanel("studio.html#piano", "Music studio", "center")],
        ["DrumKit", "Play the drums", () => openPanel("studio.html#drums", "Music studio", "center")],
    ],
};
for (const [layer, action, callback] of interactions[current] ?? []) {
    let prompt;
    WA.room.onEnterLayer(layer).subscribe(() => {
        prompt = WA.ui.displayActionMessage({ message: action + " · Press SPACE", callback });
    });
    WA.room.onLeaveLayer(layer).subscribe(() => {
        prompt?.remove().catch(console.error);
        prompt = undefined;
    });
}

// Seats this person's own agents. They come from the helper on this computer, so nobody else sees them.
const seated = new Map();
function sit(agent, key, url) {
    const { x, floor } = desks[agent.desk], { left, top } = seat(agent.desk);
    WA.room.setTiles(seatedTiles(agent.desk, agent.character));
    // Shows the name and takes clicks.
    const site = WA.room.website.create({ name: key, url, position: { x: left, y: top - 12, width: 96, height: 108 }, visible: true, origin: "map" });
    // The game does not redraw after adding a website, but it does after changing one.
    site.visible = true;
    WA.room.area.create({ name: key, x: x - 48, y: floor, width: 96, height: 64 });
    let prompt;
    const turn = turned => WA.room.setTiles(seatedTiles(agent.desk, agent.character, turned));
    const hide = () => { prompt?.remove().catch(console.error); prompt = undefined; };
    const watching = [
        WA.room.area.onEnter(key).subscribe(() => {
            hide();
            turn(true);
            prompt = WA.ui.displayActionMessage({ message: `Chat with ${seated.get(key).name} · Press SPACE`, callback: () => agents(agent.id) });
        }),
        WA.room.area.onLeave(key).subscribe(() => { hide(); turn(false); }),
    ];
    return { site, leave() {
        hide();
        WA.room.setTiles(seatedTiles(agent.desk));
        for (const item of watching) item.unsubscribe();
        WA.room.website.delete(key).catch(console.error);
        WA.room.area.delete(key).catch(console.error);
    } };
}
async function updateSeats() {
    const found = await helper("/agents").then(state => state.agents, () => undefined);
    const wanted = new Map((found ?? []).map(agent => [`agent-${agent.id}-${agent.desk}-${agent.character}`, agent]));
    for (const [key, { leave }] of seated) if (!wanted.has(key)) { leave(); seated.delete(key); }
    for (const [key, agent] of wanted) {
        const { id, name, busy, waiting } = agent;
        const url = new URL("agent.html#" + new URLSearchParams({ id, name, ...(busy && { busy }), ...(waiting && { waiting }) }), import.meta.url).href;
        const known = seated.get(key) ?? sit(agent, key, url);
        if (known.url && known.url !== url) known.site.url = url;
        seated.set(key, { ...known, url, name });
    }
    return Boolean(found);
}
// Walks you to an agent's desk, from any room.
async function find(id) {
    const { x, y } = seat((await helper("/agents")).agents.find(agent => agent.id === id).desk).spot;
    WA.ui.modal.closeModal();
    if (current === "office") await WA.player.moveTo(x, y);
    else WA.nav.goToRoom(`./office.tmj#moveTo=${x},${y}`);
}
let update = () => {};
if (current === "office") {
    let timer, updating = Promise.resolve();
    update = () => {
        clearTimeout(timer);
        // One at a time. Look less often while the helper is off.
        updating = updating.then(updateSeats).catch(console.error).then(running => {
            clearTimeout(timer);
            timer = setTimeout(update, running ? 5000 : 30000);
        });
    };
    update();
}
new BroadcastChannel("mehkama-agents").onmessage = ({ data }) => {
    if (data.open) agents(data.open);
    else if (data.find) find(data.find).catch(console.error);
    else update();
};

// Each map owns one live chat panel. WorkAdventure disposes it on room changes.
await WA.ui.website.open({
    url: new URL("talk.html", import.meta.url).href, allowApi: true,
    position: { horizontal: "left", vertical: "bottom" },
    size: { width: "172px", height: "60px" },
    margin: { left: "8px", bottom: "8px" },
});
