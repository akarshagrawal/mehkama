import { canvas } from "./sprites.mjs";
import { buildings, world } from "./world.mjs";
import { seatTiles } from "./web/desks.mjs";

const width = 48, height = 32, size = 32;
const index = (x, y) => y * width + x;
const cells = width * height;
const prop = (name, value) => ({ name, type: typeof value === "boolean" ? "bool" : "string", value });

// The first two tiles are transparent. One carries collisions and one marks zones.
// Small in-world chevrons mark the way back to the garden without permanent labels.
export function makeMarkers(path) {
    const atlas = canvas(128, 32);
    for (const [offset, sign] of [[64,1], [96,-1]]) {
        for (let x=-7; x<=7; x++) {
            const y = 16 + sign*(3-Math.floor(Math.abs(x)*0.8));
            for (let dy=0; dy<4; dy++) atlas.pixel(offset+16+x, y+dy, dy === 3 ? "746080" : "fffdfb");
        }
    }
    atlas.save(path);
}

function paint(data, rectangles, value) {
    for (const [left,top,right=left,bottom=top] of rectangles) {
        if (left<0 || top<0 || right>=width || bottom>=height || right<left || bottom<top) {
            throw new RangeError("Rectangle outside campus map");
        }
        for (let y=top; y<=bottom; y++) data.fill(value, index(left,y), index(right,y)+1);
    }
}

export function makeMap(id) {
    const area = world[id], layers = [];
    const layer = (name, data, properties=[]) => {
        layers.push({ id: layers.length+1, name, data, type: "tilelayer", opacity: 1, visible: true,
            width, height, x: 0, y: 0, properties });
    };
    const blocked = Array(cells).fill(1);
    paint(blocked, area.open, 0);
    paint(blocked, area.blocked, 1);
    const zone = (name, rectangles, properties) => {
        const data = Array(cells).fill(0);
        paint(data, rectangles, 2);
        layer(name, data.map((tile, i) => blocked[i] ? 0 : tile), properties);
    };
    const entry = (name, x, y) => zone(name, [[x,y]], [prop("startLayer",true)]);
    layer("collisions", blocked);
    zone("start", [area.spawn]);
    const wayfinding = Array(cells).fill(0);
    for (const [name, [,x,y]] of Object.entries(area.places)) entry(name,x,y);
    for (const [name, rectangles] of Object.entries(area.actions)) zone(name, rectangles);
    if (id === "garden") {
        for (const [building, { door, arrival }] of Object.entries(buildings)) {
            entry("from-"+building, ...arrival);
            zone("enter-"+building, [door], [prop("exitUrl", "./"+building+".tmj")]);
            wayfinding[index(arrival[0],10)] = 4;
        }
    } else {
        zone("exit-garden", area.exits, [prop("exitUrl", "./garden.tmj#from-"+id)]);
        for (const [x,y,right] of area.exits) wayfinding[index(Math.floor((x+right)/2),y-1)] = 3;
    }
    // Map the local artwork to one matching 32px tile per cell. The walk mesh stays independent.
    layer("Interior", Array.from({length:cells}, (_, i) => i+5));
    layer("Doorways", wayfinding);
    // Filled by web/office.js, below people so that they pass in front.
    if (id === "office") layer("Agents", Array(cells).fill(0));
    layers.push({ id: layers.length+1, type: "objectgroup", draworder: "topdown", name: "floorLayer",
        objects: [], opacity: 1, visible: true, x: 0, y: 0 });
    const tileset = (name, firstgid, columns, rows, tiles=[]) => ({
        firstgid, columns, image: name+".png", name, tilewidth:size, tileheight:size,
        imagewidth: columns*size, imageheight: rows*size, tilecount: columns*rows, margin:0, spacing:0, tiles,
    });
    return { type:"map", orientation:"orthogonal", version:"1.9", tiledversion:"1.9.2",
        width, height, tilewidth:size, tileheight:size, layers, nextlayerid:layers.length+1,
        nextobjectid:1, infinite:false, renderorder:"right-down", compressionlevel:-1,
        tilesets:[tileset("markers",1,4,1,[{id:0,properties:[prop("collides",true)]}]), tileset(id,5,width,height),
            ...(id === "office" ? [tileset("agents",seatTiles,width,2*height)] : [])],
        properties:[{name:"avatarScale",type:"float",value: {garden:2.65,office:3.15,cafe:4.25,games:4,library:4.5}[id]}, prop("mapCopyright","Mehkama · Hoonr campus"),prop("mapName",area.name),
            prop("mapImage",id+".png"),prop("mapDescription",area.description),prop("script","./office.js")] };
}
