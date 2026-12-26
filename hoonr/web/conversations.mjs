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
    const item = {
        thread: direct ? senderId : null,
        author: player?.name ?? "Visitor #" + senderId,
        text: invite ? "Join me for an audio or video chat?" : data.text.trim(),
        invite, mine: false,
    };
    // Treat connection numbers only as hints. Never walk to a position supplied in a message.
    if (invite && Array.isArray(data.peers)) {
        item.peers = data.peers.slice(0, 3).filter(id => Number.isSafeInteger(id) && id !== self && id !== senderId);
    }
    return item;
}

export async function sendMessage(api, thread, text, invite = false, meeting) {
    if (invite && thread === null) throw new Error("Choose a person to invite.");
    if (!invite && (!text.trim() || text.length > 500)) throw new Error("Write up to 500 characters.");
    const data = { to: thread, kind: invite ? "invite" : "text", text: invite ? "" : text.trim() };
    if (thread === null) {
        await api.event.broadcast(eventName, data);
    } else {
        const player = api.players.get(thread);
        if (!player) throw new Error("That person is out of view.");
        if (invite && meeting) data.peers = meeting.participants.map(person => person.playerId);
        await player.sendEvent(eventName, data);
    }
    return { thread, author: "You", text: invite ? "You invited them to walk over." : data.text, invite, mine: true };
}

// The server uses a 64px radius for a pair and 48px from the center of an existing group.
export function meetingSpot(map, target, from, peers = []) {
    const size = map.tilewidth;
    const x = Math.floor(target.x / size), y = Math.floor(target.y / size);
    const avoid = map.layers.filter(layer => layer.name === "collisions" ||
        layer.properties?.some(property => property.name === "exitUrl"));
    const distance = (a,b) => Math.hypot(a.x - b.x, a.y - b.y);
    // Ignore stale hints. Two members can be at most two group radii apart.
    const members = [target, ...peers.filter(p => p && distance(p, target) <= 96)];
    const center = {
        x: members.reduce((sum,p) => sum + p.x, 0) / members.length,
        y: members.reduce((sum,p) => sum + p.y, 0) / members.length,
    };
    const radius = members.length > 1 ? 48 : 64;
    // WorkAdventure walks to the requested point with the avatar's origin 16px above it.
    const arrival = point => ({ x: point.x, y: point.y - 16 });
    const spots = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1],[0,0]]
        .map(([dx,dy]) => [x + dx, y + dy])
        .filter(([i,j]) => i >= 0 && i < map.width && j >= 0 && j < map.height &&
            !avoid.some(layer => layer.data[j * map.width + i]))
        .map(([i,j]) => ({ x: (i + .5) * size, y: (j + .5) * size }))
        .filter(point => distance(arrival(point), target) < 64 && distance(arrival(point), center) <= radius)
        .sort((a,b) => distance(arrival(a), from) - distance(arrival(b), from));
    // Keep the avatars apart when there is space beside the group.
    return spots.find(point => members.every(p => distance(arrival(point), p) >= 24)) ?? spots[0];
}
