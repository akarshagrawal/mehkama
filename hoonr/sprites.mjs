// 32px frames, left stride / idle / right stride. Rows follow Phaser's Player/Animation.ts.
import { writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { characters, desks, seat } from "./web/desks.mjs";

function uint(value) {
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32BE(value);
    return bytes;
}
function chunk(tag, data) {
    const body = Buffer.concat([Buffer.from(tag), data]);
    return Buffer.concat([uint(data.length), body, uint(crc32(body))]);
}
export function canvas(width, height) {
    const stride = 1 + 4 * width;
    const pixels = Buffer.alloc(height * stride);
    return {
        pixel(x, y, color) {
            if (x < 0 || x >= width || y < 0 || y >= height) throw new RangeError("Pixel outside canvas");
            pixels.writeUInt32BE(parseInt(color + "ff", 16), y * stride + 1 + x * 4);
        },
        save(path) {
            const header = Buffer.concat([uint(width), uint(height), Buffer.from([8, 6, 0, 0, 0])]);
            writeFileSync(path, Buffer.concat([
                Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header),
                chunk("IDAT", deflateSync(pixels)), chunk("IEND", Buffer.alloc(0)),
            ]));
        },
    };
}

// Face, shade, hair, glint, fabric, fold, trim, silhouette.
const crew = {
    Mango: ["d98b59","a7533e","382639","674252","f6a526","c15c31","ffe993","phones"],
    Iris:  ["f6b983","d47b5a","502d62","945087","957aff","6442a8","f5d5fa","bun"],
    Fern:  ["a95a41","773a36","31263e","563b51","41c89b","217f78","aaffce","curls"],
    Reef:  ["f4b78c","cd795e","274051","42718a","55b9ed","3266a3","bbefff","cap"],
    Chai:  ["bd795a","8d493d","372d37","705048","f57567","ab394e","ffe1ad","glasses"],
    Plum:  ["804236","5c3134","231e35","49365c","db73ac","994d83","ffd0b3","puffs"],
    Lake:  ["ed9e6d","b86550","863a40","d46749","32b8bd","146a83","a7ffef","bob"],
    Ash:   ["dc9668","ab5844","544556","a491a0","6875cd","42457d","fff0c8","beanie"],
};

function draw(sheet, colors, facing, step) {
    const [skin, shade, hair, light, cloth, fold, trim, style] = colors;
    const ink = "39283f", shoe = "fff4db", jeans = "424566";
    const side = facing === 1 || facing === 2, back = facing === 3;
    const lift = step ? -1 : 0;
    const box = (x,y,w,h,c) => {
        for (let j = y; j < y+h; j++) for (let i = x; i < x+w; i++) {
            sheet.pixel((step+1)*32 + (facing === 2 ? 31-i : i), facing*32+j+lift, c);
        }
    };
    const round = (x,y,w,h,c) => {
        box(x+1,y,w-2,h,c);
        box(x,y+1,w,h-2,c);
    };
    const edge = (x,y,w,h,c) => {
        round(x,y,w,h,ink);
        round(x+1,y+1,w-2,h-2,c);
    };
    // Narrower silhouettes leave a clear aisle between two café chairs.
    // Six pixels of visible trouser leg separate the jacket hem and the trainers.
    for (const sign of [-1,1]) {
        const stride = sign*step;
        const x = side ? 14+sign+stride*3 : sign < 0 ? 11 : 16;
        const y = 27 + stride;
        box(x,20,5,y-18,ink);
        box(x+1,21,3,y-20,jeans);
        box(x+1,23,1,y-23,"696181");
        const toe = x + (side || sign<0 ? -1 : 0);
        round(toe,y,6,4,ink);
        box(toe+1,y+1,4,2,shoe);
        box(toe+1,y+1,3,1,fold);
    }
    if (style === "bob" || style === "bun") edge(9,7,14,12,hair);
    const torso = side ? 12 : 11;
    edge(torso,13,32-2*torso,10,fold);
    box(torso+1,14,29-2*torso,6,cloth);
    if (!back && !side) {
        box(14,15,4,6,shoe);
        box(14,15,4,1,shade);
        box(13,16,1,5,fold);
        box(18,16,1,5,fold);
        box(19,17,1,1,trim);
    } else if (back) {
        round(12,14,8,5,fold);
        box(14,17,4,1,trim);
    }
    for (const sign of side ? [1] : [-1,1]) {
        const x = side ? 14-step*3 : sign<0 ? 9 : 19;
        const y = 14+(side ? 1 : sign*step);
        edge(x,y,4,9,fold);
        box(x+1,y+1,2,5,cloth);
        box(x+1,y+1,1,2,trim);
        box(x+1,y+6,2,2,skin);
        box(x+1,y+7,2,1,shade);
    }

    if (style === "bun") {
        edge(side?17:12,1,7,6,hair);
        box(side?19:14,2,3,1,light);
        box(side?17:13,5,5,1,trim);
    }
    if (style === "puffs") for (const x of side ? [19] : [6,19]) {
        edge(x,3,7,7,hair);
        round(x+1,4,4,3,light);
    }
    edge(9,4,14,11,hair);
    box(11,3,10,2,ink);
    box(11,4,10,3,hair);
    box(12,14,8,2,ink);
    if (!back) {
        const x = 10;
        round(x,7,side?9:12,7,shade);
        round(x,8,side?8:11,6,skin);
        box(12,14,side?4:8,1,shade);
        box(13,14,side?2:6,1,skin);
        for (const eye of side ? [12] : [12,18]) {
            box(eye,10,1,2,ink);
            box(eye-1,12,2,1,shade);
        }
        box(side?10:15,13,2,1,"8a4b4a");
        box(side?17:21,10,side?2:1,3,shade);
        box(side?17:21,10,1,2,skin);
        if (!side) box(10,10,1,2,skin);
        if (style === "glasses") {
            for (const lens of side ? [10] : [10,17]) {
                box(lens,9,5,1,ink); box(lens,12,5,1,ink);
                box(lens,10,1,2,ink); box(lens+4,10,1,2,ink);
            }
            box(15,10,2,1,ink);
        }
    }
    round(10,5,12,3,hair);
    if (!back) {
        box(side?15:20,7,2,3,hair);
        box(side?13:18,7,3,2,hair);
        box(10,7,2,2,hair);
        if (side) box(19,7,3,6,hair);
    }
    box(11,6,4,1,light); box(13,5,4,1,light); box(10,7,2,1,light);
    if (style === "curls") for (const [x,y] of [[8,5],[10,3],[13,2],[16,3],[19,5]]) {
        round(x,y,5,5,hair); box(x+1,y+1,2,1,light);
    }
    if (style === "bob") {
        box(20,8,2,8,hair); box(21,9,1,4,light);
        if (!side) box(10,8,1,8,hair);
    }
    if (style === "cap" || style === "beanie") {
        edge(9,2,14,7,fold);
        round(11,3,10,4,cloth);
        box(12,4,3,1,trim);
        if (style === "beanie") {
            edge(8,6,16,4,cloth);
            for (let x=10; x<23; x+=3) box(x,7,1,2,fold);
        } else if (!back) {
            box(side?6:9,7,side?11:14,2,ink);
            box(side?7:10,7,side?9:12,1,cloth);
            box(side?11:15,5,3,2,trim);
        }
    }
    if (style === "phones") {
        box(12,3,8,1,trim);
        for (const x of side ? [16] : [7,21]) {
            box(x+1,6,1,5,fold); edge(x,9,4,5,cloth); box(x+1,10,2,2,trim);
        }
    }
}

export function makeAvatars(output) {
    return Object.entries(crew).map(([name, colors]) => {
        const sheet = canvas(96,128);
        for (let row=0; row<4; row++) for (let step=-1; step<=1; step++) draw(sheet,colors,row,step);
        const file = name.toLowerCase() + ".png";
        sheet.save(output + "/" + file);
        return { id: "hoonr-" + name.toLowerCase(), name, url: "hoonr/" + file };
    });
}

// The chairs in the office art face the desks, so a seated person is seen from behind and the chair back hides
// them from the shoulders down. Sizes are in map pixels, from the middle of the chair and the top of its back.
function behindChair(x, y) {
    const side = Math.abs(x), corner = 7;
    if (y < 0 || side > 19) return false;
    return side <= 19-corner || y >= corner || Math.hypot(side-(19-corner), corner-y) <= corner;
}

// Every character at every desk, for the AI agents. See web/desks.mjs.
export function makeSeated(path) {
    const atlas = canvas(desks.length*128,2*characters.length*128);
    const palettes = Object.fromEntries(Object.entries(crew).map(([name,palette]) => [name.toLowerCase(),palette]));
    for (const [half,facing] of [3,0].entries()) characters.forEach((name,index) => desks.forEach((_,desk) => {
        const row = half*characters.length+index;
        const { left, top, columns: [from,to] } = seat(desk);
        draw({ pixel(x,y,color) {
            for (let i=0; i<3; i++) for (let j=0; j<3; j++) {
                // The frame is 96 wide with the chair in its middle. The chair back starts 54 down, and legs start at 69.
                if (y-facing*32>=23 || behindChair(3*(x-32)+i-47.5,3*(y-facing*32)+j-54)) continue;
                const at = left+3*(x-32)+i, column = Math.floor(at/32);
                if (column<from || column>to) throw new RangeError(name + " does not fit at desk " + desk);
                atlas.pixel(desk*128+at-Math.floor(left/32)*32,row*128+top%32+3*(y-facing*32)+j,color);
            }
        } }, palettes[name],facing,0);
    }));
    atlas.save(path);
}

// A single idle frame per character, at 3× scale for a quick art review.
export function preview(path) {
    const banner = canvas(8*120,120);
    for (let y=0; y<120; y++) for (let x=0; x<960; x++) {
        banner.pixel(x,y,Math.floor(x/120)%2 ? "e9dff4" : "f6f1f9");
    }
    Object.values(crew).forEach((palette,index) => {
        draw({ pixel(x,y,color) {
            for (let i=0; i<3; i++) for (let j=0; j<3; j++) {
                banner.pixel(index*120+12+3*(x-32)+i,12+3*y+j,color);
            }
        } }, palette,0,0);
    });
    banner.save(path);
}
