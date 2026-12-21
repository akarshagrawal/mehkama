const board = document.querySelector("#board");
const names = ["Mango", "Iris", "Fern", "Reef", "Chai", "Plum", "Lake", "Ash"];
let first, pending, moves, pairs;
function status() {
    document.querySelector("p").textContent = pairs === names.length
        ? "All eight pairs found in " + moves + " moves!"
        : "Match the crew · " + pairs + " / 8 pairs · " + moves + " moves";
}
function hide(card) {
    card.className = "";
    card.textContent = "?";
    card.setAttribute("aria-label", "Reveal card " + card.dataset.index);
}
function reveal(card) {
    if (pending || card.className) return;
    const name = card.dataset.name;
    card.className = "up";
    card.setAttribute("aria-label", name);
    const face = document.createElement("span");
    face.style.backgroundImage = "url(" + name.toLowerCase() + ".png)";
    card.replaceChildren(face);
    if (!first) {
        first = card;
        return;
    }
    moves++;
    const other = first;
    first = null;
    if (name === other.dataset.name) {
        pairs++;
        other.className = card.className = "matched";
    } else {
        pending = setTimeout(() => { hide(other); hide(card); pending = null; }, 850);
    }
    status();
}
function reset() {
    clearTimeout(pending);
    pending = first = null;
    moves = pairs = 0;
    const deck = [...names, ...names];
    for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i+1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    board.replaceChildren(...deck.map((name, index) => {
        const card = document.createElement("button");
        card.dataset.name = name;
        card.dataset.index = index+1;
        card.onclick = () => reveal(card);
        hide(card);
        return card;
    }));
    status();
}
document.querySelector("#reset").onclick = reset;
reset();
