import { makeMap, makeMarkers } from "./decor.mjs";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { world } from "./world.mjs";
import { makeAvatars, makeSeated, preview } from "./sprites.mjs";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const read = path => JSON.parse(readFileSync(path, "utf8"));
const output = ".generated/public";
mkdirSync(output, { recursive: true });
if (!existsSync(".env")) {
    const keys = ["SECRET_KEY", "ROOM_KEY", "STORAGE_TOKEN"].map(key => key + "=" + randomBytes(32).toString("hex"));
    writeFileSync(".env", [...keys, "WA_VERSION=master-cb8df1ddb4b563fc3a2a9a3dd571a0a8a3c8f796", ""].join("\n"),
        { flag: "wx", mode: 0o600 });
}

makeMarkers(output + "/markers.png");
const guide = {};
for (const [id, { name, description, places }] of Object.entries(world)) {
    const image = readFileSync("art/" + id + ".png");
    if (image.readUInt32BE(16) !== 1536 || image.readUInt32BE(20) !== 1024) throw Error("Wrong art dimensions for " + id);
    writeFileSync(output + "/" + id + ".png", image);
    writeFileSync(output + "/" + id + ".tmj", JSON.stringify(makeMap(id)));
    guide[id] = { name, description, places };
}
writeFileSync(output + "/campus.json", JSON.stringify(guide));

const catalog = read("../play/src/pusher/data/woka.json");
const team = makeAvatars(output);
makeSeated(output + "/agents.png");
preview(".generated/crew.png");
catalog.woka.collections[0].position = 1;
catalog.woka.collections.unshift({
    name: "Hoonr HQ", position: 0, textures: team.map((texture, position) => ({ ...texture, position })),
});
writeFileSync(".generated/woka.json", JSON.stringify(catalog));

// The matching upstream Play image runs these TypeScript modules directly via tsx.
for (const file of ["enums/EnvironmentVariable", "enums/EnvironmentVariableValidator", "services/LocalAdmin", "services/MatrixProvider"]) {
    mkdirSync(".generated/pusher/" + file.split("/")[0], { recursive: true });
    copyFileSync("../play/src/pusher/" + file + ".ts", ".generated/pusher/" + file + ".ts");
}

mkdirSync(".generated/patches", { recursive: true });
copyFileSync("../patches/phaser+4.2.0.patch", ".generated/patches/phaser+4.2.0.patch");
mkdirSync(".generated/front/Phaser/Entity", { recursive: true });
copyFileSync("../play/src/front/Phaser/Entity/Character.ts", ".generated/front/Phaser/Entity/Character.ts");
mkdirSync(".generated/front/Phaser/Services", { recursive: true });
copyFileSync("../play/src/front/Phaser/Services/WaScaleManager.ts", ".generated/front/Phaser/Services/WaScaleManager.ts");
mkdirSync(".generated/front/Phaser/Game", { recursive: true });
copyFileSync("../play/src/front/Phaser/Game/GameScene.ts", ".generated/front/Phaser/Game/GameScene.ts");
