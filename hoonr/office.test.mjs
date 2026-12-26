import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, existsSync } from "node:fs";
import { bookmarkType, teamsLink } from "./web/links.mjs";

const read = path => readFileSync(new URL("./.generated/" + path, import.meta.url));
const people = "mango+dev@example.org, iris@example.org";
test("chat drafts preserve reserved characters and names never become recipients", () => {
    const message = "Lunch & review? #1 + #2";
    const link = new URL(teamsLink("chat", { people, message }));
    assert.equal(link.origin + link.pathname, "https://teams.microsoft.com/l/chat/0/0");
    assert.equal(link.searchParams.get("message"), message);
    assert.equal(link.searchParams.get("users"), people.replace(" ", ""));
    assert.throws(() => teamsLink("chat", { people: "", message }));
});
test("video is opt-in and a meeting can start with no attendee list", () => {
    const audio = new URL(teamsLink("call", { people }));
    assert.equal(audio.pathname, "/l/call/0/0");
    assert.equal(audio.searchParams.has("withVideo"), false);
    assert.equal(new URL(teamsLink("call", { people, video: true })).searchParams.get("withVideo"), "true");
    const meeting = new URL(teamsLink("meeting", { people: "", subject: "" }));
    assert.equal(meeting.pathname, "/l/meeting/new");
    assert.equal(meeting.searchParams.has("attendees"), false);
    assert.equal(meeting.searchParams.get("subject"), "Hoonr team sync");
    assert.equal(new URL(teamsLink("meeting", { people, subject: "Demo" })).searchParams.get("attendees"), people.replace(" ", ""));
});
test("pinned destinations must be HTTPS Teams meeting or channel links", () => {
    assert.equal(bookmarkType("https://teams.microsoft.com/l/channel/19%3Aexample/General"), "channel");
    assert.equal(bookmarkType("https://teams.microsoft.com/l/meetup-join/19%3Ameeting/0"), "meeting");
    assert.equal(bookmarkType("https://teams.cloud.microsoft/meet/123456?p=test"), "meeting");
    for (const bad of ["javascript:alert(1)", "https://teams.microsoft.com.example.org/meet/1",
        "https://teams.microsoft.com@other.example/meet/1","http://teams.microsoft.com/meet/123",
        "https://teams.microsoft.com/l/call/0/0", "https://teams.microsoft.com/meet/"]) {
        assert.equal(bookmarkType(bad), undefined);
    }
});
test("office keeps collisions, spawn and Teams zones and removes automatic calls", () => {
    const office = JSON.parse(read("public/office.tmj"));
    for (const name of ["start", "collisions", "Lounge", "Boardroom"]) {
        const layer = office.layers.find(item => item.name === name);
        assert.equal(layer.data.length, office.width*office.height);
        assert.ok(layer.data.some(Boolean));
    }
    assert.doesNotMatch(JSON.stringify(office.layers), /jitsi|liveZone/);
    assert.ok(office.properties.find(p => p.name === "mapCopyright"));
    for (const tiles of office.tilesets) assert.ok(read("public/" + tiles.image).length);
    assert.ok(existsSync(new URL("./web/office.js", import.meta.url)));
});
test("Hoonr avatars fit the engine's 3 × 4 frame grid and retain the original picker", () => {
    const [hoonr, original] = JSON.parse(read("woka.json")).woka.collections;
    assert.equal(hoonr.textures.length, 8);
    assert.equal(original.name, "default");
    assert.equal(new Set(hoonr.textures.map(t => t.id)).size, 8);
    for (const texture of hoonr.textures) {
        const png = read(texture.url.replace(/^hoonr\//, "public/"));
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [96,128]);
    }
});

import { buildings, world } from "./world.mjs";
for (const [id, area] of Object.entries(world)) {
    test(id + " has reachable furniture zones, destinations and working return links", () => {
        const map = JSON.parse(read("public/" + id + ".tmj"));
        const layer = name => map.layers.find(l => l.name === name);
        const blocked = layer("collisions").data;
        const exits = map.layers.filter(l => l.properties?.some(p => p.name === "exitUrl"));
        const spawn = layer("start").data.findIndex(Boolean);
        const door = i => exits.some(l => l.data[i]);
        const visited = new Set([spawn]);
        assert.ok(spawn >= 0 && !blocked[spawn] && !door(spawn));
        for (const i of visited) {
            if (door(i)) continue;
            for (const j of [i-1, i+1, i-map.width, i+map.width]) {
                if (blocked[j] === 0 && Math.abs(i%map.width-j%map.width) <= 1) visited.add(j);
            }
        }
        const unreachable = blocked.flatMap((b,i) => b || visited.has(i) ? [] : [[i%map.width, Math.floor(i/map.width)]]);
        assert.deepEqual(unreachable, []);
        for (const key of [...Object.keys(area.places), ...Object.keys(area.actions)]) {
            assert.ok(layer(key).data.some((tile,i) => tile && visited.has(i) && !door(i)), key);
        }
        for (const exit of exits) {
            assert.ok(exit.data.some(Boolean));
            const target = new URL(exit.properties.find(p => p.name === "exitUrl").value, "http://localhost/");
            const dest = JSON.parse(read("public" + target.pathname));
            const spawnLayer = dest.layers.find(l => l.name === (target.hash.slice(1) || "start"));
            assert.ok(spawnLayer.data.some(Boolean));
            for (const l of dest.layers.filter(l => l.properties?.some(p => p.name === "exitUrl"))) {
                assert.ok(!l.data.some((v,i) => v && spawnLayer.data[i]));
            }
        }
        assert.equal(exits.length, id === "garden" ? Object.keys(buildings).length : 1);
        assert.ok(map.properties.find(p => p.name === "avatarScale").value >= 2);
    });
}

import { characters, desks, seat, seatedTiles, seatTiles } from "./web/desks.mjs";
test("every agent has its own desk, is solid, and leaves room to walk up to and past it", () => {
    const map = JSON.parse(read("public/office.tmj"));
    const layer = name => map.layers.find(l => l.name === name).data;
    const at = ({ x, y }) => y*map.width+x;
    const tiles = map.tilesets.find(t => t.name === "agents");
    const taken = new Set(), drawn = new Set(), order = map.layers.map(l => l.name);
    assert.equal(tiles.firstgid, seatTiles);
    const png = read("public/agents.png");
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [tiles.imagewidth, tiles.imageheight]);
    assert.ok(order.indexOf("Interior") < order.indexOf("Agents") && order.indexOf("Agents") < order.indexOf("floorLayer"));
    desks.forEach((_, desk) => {
        for (const character of characters) for (const turned of [false, true]) {
            for (const { tile, layer: name } of seatedTiles(desk, character, turned)) {
                if (name !== "Agents") continue;
                assert.ok(tile >= seatTiles && tile < seatTiles+tiles.tilecount);
                assert.ok(!drawn.has(tile), "each desk, character and direction has its own picture");
                drawn.add(tile);
            }
        }
        for (const cell of seatedTiles(desk, characters[0])) {
            const key = cell.layer + at(cell);
            assert.ok(!taken.has(key), key);
            taken.add(key);
            if (cell.layer !== "collisions") continue;
            assert.equal(layer("collisions")[at(cell)], 0, "clearing must not open a wall");
            assert.equal(layer("collisions")[at(cell)+map.width], 0, "the aisle must stay open");
            for (const l of map.layers.filter(l => l.properties?.some(p => p.name === "startLayer"))) assert.ok(!l.data[at(cell)], l.name);
        }
        const { spot } = seat(desk);
        assert.equal(layer("collisions")[at({ x: Math.floor(spot.x/32), y: Math.floor(spot.y/32) })], 0);
    });
});

test("every clubhouse shortcut lands in its matching playable station", () => {
    const map = JSON.parse(read("public/games.tmj"));
    const layer = name => map.layers.find(l => l.name === name).data;
    const stations = {
        Arcade:"ArcadeCabinets", Race:"Console", Pool:"Billiards", Piano:"PianoKeys", Drums:"DrumKit",
    };
    for (const [spawn,station] of Object.entries(stations)) {
        const at = layer(spawn).findIndex(Boolean);
        assert.ok(layer(station)[at],spawn);
        assert.equal(Object.keys(world.games.actions).filter(key => layer(key)[at]).length,1);
    }
    for (const game of ["arcade","studio","race","pool"]) {
        const html = readFileSync(new URL("./web/" + game + ".html", import.meta.url), "utf8");
        assert.ok(html.includes(game + ".mjs"));
        assert.ok(existsSync(new URL("./web/" + game + ".mjs", import.meta.url)));
    }
});
