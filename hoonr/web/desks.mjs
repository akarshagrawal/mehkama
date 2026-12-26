// The campus, its panels and the agents helper share these. Positions are map pixels at each chair.
export const characters = ["mango", "iris", "fern", "lake", "chai", "plum", "ash", "reef"];
export const desks = [736, 908].flatMap((floor, row) => [["West", [172, 272, 371]], ["East", [1177, 1277, 1376]]]
    .flatMap(([side, chairs]) => chairs.map((x, seat) => ({ name: `${side} desk ${row * 3 + seat + 1}`, x, floor }))));

// Agents are drawn as map tiles, so people pass in front of them and cannot walk through them.
// Each desk has a 4 × 4 block of tiles per character in agents.png, because chairs do not line up with the grid.
// The top half shows them at work, seen from behind. The bottom half shows them turned to a visitor.
export const seatTiles = 1541;
export function seat(desk) {
    const { x, floor } = desks[desk], left = x - 48, top = floor - 107;
    const columns = [18, 79].map(edge => Math.floor((left + edge) / 32)), rows = [top, top + 68].map(y => Math.floor(y / 32));
    const solid = Math.floor(floor / 32);
    // Visitors stop beside the chair, so that they do not cover the agent.
    return { left, top, columns, rows, solid, spot: { x: x + 44, y: (solid + 1) * 32 + 8 } };
}
// The tiles that show a character at a desk. With no character, the tiles that clear it.
export function seatedTiles(desk, character, turned = false) {
    const { left, columns: [from, to], rows: [first, last], solid } = seat(desk), tiles = [];
    for (let x = from; x <= to; x++) {
        for (let y = first; y <= last; y++) tiles.push({ x, y, layer: "Agents", tile: character ? seatTiles
            + ((characters.indexOf(character) + (turned ? characters.length : 0)) * 4 + y - first) * 48 + desk * 4 + x - Math.floor(left / 32) : null });
        tiles.push({ x, y: solid, layer: "collisions", tile: character ? 1 : null });
    }
    return tiles;
}
