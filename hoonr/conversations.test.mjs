import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { contactLabels, readMessage, sendMessage, meetingSpot, eventName } from "./web/conversations.mjs";
import { world } from "./world.mjs";

test("duplicate display names are distinct in the recipient list and confirmation", () => {
    const contacts = new Map([[7, "Iris"], [8, "Iris"], [9, "Fern"]]);
    assert.deepEqual([...contactLabels(contacts)], [[7, "Iris · #7"], [8, "Iris · #8"], [9, "Fern"]]);
    contacts.delete(7);
    assert.equal(contactLabels(contacts).get(8), "Iris");
});

test("only room posts go to everyone, direct messages and invitations target one connection", async () => {
    const events = [];
    const api = {
        event: { broadcast: (...args) => events.push(["room", ...args]) },
        players: { get: id => id === 8 ? { sendEvent: (...args) => events.push([id, ...args]) } : undefined },
    };
    await sendMessage(api, null, " hello ");
    await sendMessage(api, 8, "hi");
    await sendMessage(api, 8, "", true);
    await assert.rejects(sendMessage(api, null, "", true));
    await assert.rejects(sendMessage(api, 7, "don’t broadcast"));
    await assert.rejects(sendMessage(api, null, "  "));
    await assert.rejects(sendMessage(api, 8, "x".repeat(501)));
    assert.deepEqual(events, [
        ["room", eventName, { kind: "text", to: null, text: "hello" }],
        [8, eventName, { kind: "text", to: 8, text: "hi" }],
        [8, eventName, { kind: "invite", to: 8, text: "" }],
    ]);
});

test("messages use the sender ID from the server, ignore echoes and reject invalid audiences", () => {
    const receive = (data, senderId = 7) => readMessage({ senderId, data }, 8, { name: "Iris" });
    const msg = { kind: "text", text: "Hello", to: 8, author: "Someone else" };
    assert.deepEqual(receive(msg), { author: "Iris", text: "Hello", thread: 7, mine: false, invite: false });
    assert.equal(receive({ ...msg, to: null }).thread, null);
    assert.equal(receive(msg, 8), undefined);
    assert.equal(receive(msg, null), undefined);
    for (const invalid of [null, {}, { ...msg, to: 11 }, { ...msg, kind: "invite", to: null },
        { ...msg, text: "" }, { ...msg, text: 42 }, { ...msg, text: "x".repeat(501) }, { ...msg, kind: "teleport" }]) {
        assert.equal(receive(invalid), undefined);
    }
    const request = receive({ kind: "invite", to: 8, x: -1, y: 100, text: "custom" });
    assert.equal(request.invite, true);
    assert.ok(!("x" in request) && !("y" in request));
});

test("an invitation targets an existing group's center using local player positions", async () => {
    const map = JSON.parse(readFileSync(new URL("./.generated/public/garden.tmj", import.meta.url)));
    const inviter = { x: 752, y: 624 }, peer = { x: 720, y: 624 }, from = { x: 816, y: 656 };
    let payload;
    const recipient = { sendEvent: async (_, data) => { payload = data; } };
    const api = { players: { get: () => recipient } };
    await sendMessage(api, 9, "", true, { participants: [{ playerId: 7, position: peer }] });
    assert.deepEqual(payload, { kind: "invite", text: "", to: 9, peers: [7] });
    const item = readMessage({ senderId: 8, data: payload }, 9);
    const positions = new Map([[7, peer]]);
    const spot = meetingSpot(map, inviter, from, item.peers.map(id => positions.get(id)));
    // The engine subtracts the character's 16px collider offset from a moveTo destination.
    assert.ok(Math.hypot(spot.x - 736, spot.y - 16 - 624) <= 48);
    assert.deepEqual(meetingSpot(map, inviter, from, [undefined, { x: 0, y: 0 }]),
        meetingSpot(map, inviter, from));
    const invalid = readMessage({ senderId: 8, data: { ...payload, peers: [8, 9, "7"] } }, 9);
    assert.deepEqual(invalid.peers, []);
});

test("meeting invitations stop within conversation range on clear tiles across all five maps", () => {
    for (const [id, area] of Object.entries(world)) {
        const map = JSON.parse(readFileSync(new URL("./.generated/public/" + id + ".tmj", import.meta.url)));
        for (const [name,x,y] of Object.values(area.places)) {
            const target = { x: x * 32 + 16, y: y * 32 + 16 };
            const spot = meetingSpot(map, target, { x: 500, y: 400 });
            assert.ok(spot, name);
            const distance = Math.hypot(spot.x - target.x, spot.y - 16 - target.y);
            assert.ok(distance > 0 && distance < 64, name);
            const at = Math.floor(spot.y / 32) * map.width + Math.floor(spot.x / 32);
            for (const layer of map.layers) {
                if (layer.name === "collisions" || layer.properties?.some(p => p.name === "exitUrl")) {
                    assert.equal(layer.data[at], 0, name);
                }
            }
        }
    }
});
