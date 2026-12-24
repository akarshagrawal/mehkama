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
const arcade = () => openPanel("arcade.html", "Pocket pairs", "center");
WA.ui.actionBar.addButton({
    id: "hoonr-campus", label: "Campus", toolTip: "Explore Hoonr", callback: guide,
    bgColor: "#5f4a80", textColor: "#ffffff", isGradient: false,
});
WA.ui.actionBar.addButton({
    id: "hoonr-teams", label: "Teams", toolTip: "Open Microsoft Teams", callback: () => teams("chat"),
    bgColor: "#f4f1fa", textColor: "#554675", isGradient: false,
});
WA.ui.registerMenuCommand("Campus map", { callback: guide });
WA.ui.registerMenuCommand("Microsoft Teams", { callback: () => teams("chat") });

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

// Each map owns one live chat panel. WorkAdventure disposes it on room changes.
await WA.ui.website.open({
    url: new URL("talk.html", import.meta.url).href, allowApi: true,
    position: { horizontal: "left", vertical: "bottom" },
    size: { width: "172px", height: "60px" },
    margin: { left: "8px", bottom: "8px" },
});
