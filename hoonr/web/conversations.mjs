export const eventName = "mehkama.chat.v1";

// Anonymous visitors can choose the same name. Use the room connection number
// to distinguish them without exposing a persistent account identifier.
export function contactLabels(contacts) {
    const counts = new Map();
    for (const name of contacts.values()) counts.set(name, (counts.get(name) ?? 0) + 1);
    const labels = new Map();
    for (const [id, name] of contacts) labels.set(id, counts.get(name) > 1 ? name + " · #" + id : name);
    return labels;
}

// Only the server-supplied sender ID and the tracked player identify a sender.
// A direct message must be addressed to us, even if a client broadcasts it.
export function readMessage({ senderId, data }, self, player) {
    if (!Number.isSafeInteger(senderId) || senderId === self || !data) return;
    const direct = data.to === self;
    if (!direct && data.to !== null) return;
    const invite = data.kind === "invite";
    if (invite ? !direct : data.kind !== "text") return;
    if (!invite && (typeof data.text !== "string" || !data.text.trim() || data.text.length > 500)) return;
    return {
        thread: direct ? senderId : null,
        author: player?.name ?? "Visitor #" + senderId,
        text: invite ? "Join me for an audio or video chat?" : data.text.trim(),
        invite, mine: false,
    };
}

export async function sendMessage(api, thread, text, invite = false) {
    if (invite && thread === null) throw new Error("Choose a person to invite.");
    if (!invite && (!text.trim() || text.length > 500)) throw new Error("Write up to 500 characters.");
    const data = { to: thread, kind: invite ? "invite" : "text", text: invite ? "" : text.trim() };
    if (thread === null) {
        await api.event.broadcast(eventName, data);
    } else {
        const player = api.players.get(thread);
        if (!player) throw new Error("That person is out of view.");
        await player.sendEvent(eventName, data);
    }
    return { thread, author: "You", text: invite ? "You invited them to walk over." : data.text, invite, mine: true };
}

// Approach from the closest walkable adjacent tile. Never accept coordinates from chat.
export function meetingSpot(map, target, from) {
    const size = map.tilewidth;
    const x = Math.floor(target.x / size), y = Math.floor(target.y / size);
    const avoid = map.layers.filter(layer => layer.name === "collisions" ||
        layer.properties?.some(property => property.name === "exitUrl"));
    const distance = point => Math.hypot(point.x - from.x, point.y - from.y);
    return [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]
        .map(([dx,dy]) => [x + dx, y + dy])
        .filter(([i,j]) => i >= 0 && i < map.width && j >= 0 && j < map.height &&
            !avoid.some(layer => layer.data[j * map.width + i]))
        .map(([i,j]) => ({ x: (i + .5) * size, y: (j + .5) * size }))
        .filter(point => Math.hypot(target.x - point.x, target.y - point.y) < 64)
        .sort((a,b) => distance(a) - distance(b))[0];
}
