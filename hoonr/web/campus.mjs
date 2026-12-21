const current = location.hash.slice(1);
const campus = await fetch("./campus.json").then(response => response.json());
await WA.onInit();

const $ = selector => document.querySelector(selector);
const button = (label, callback) => {
    const element = document.createElement("button");
    element.textContent = label;
    element.onclick = callback;
    return element;
};

function visit(id, destination) {
    const target = "./" + id + ".tmj" + (destination ? "#" + destination : "");
    WA.nav.goToRoom(target);
    WA.ui.modal.closeModal();
}
function select(id) {
    const { name, description, places } = campus[id];
    for (const tab of $("nav").children) tab.setAttribute("aria-pressed", String(tab.dataset.id === id));
    $("h1").textContent = name;
    $("p").textContent = description;
    $("img").src = "./" + id + ".png";
    $("img").alt = name;
    $("figure").replaceChildren($("img"));
    $("#places").replaceChildren();
    Object.entries(places).forEach(([key, [label, x, y]], index) => {
        const go = () => visit(id, key);
        const marker = button(index + 1, go);
        marker.setAttribute("aria-label", "Go to " + label);
        marker.title = label;
        marker.style.left = (x + 0.5) / 48 * 100 + "%";
        marker.style.top = (y + 0.5) / 32 * 100 + "%";
        $("figure").append(marker);
        const item = button(label, go);
        const count = document.createElement("span");
        count.textContent = index + 1;
        item.prepend(count);
        $("#places").append(item);
    });
    $("#visit").textContent = id === current ? "Back to room" : "Visit " + name;
    $("#visit").onclick = () => id === current ? WA.ui.modal.closeModal() : visit(id);
}
for (const [id, { name }] of Object.entries(campus)) {
    const tab = button(name, () => select(id));
    tab.dataset.id = id;
    if (id === current) tab.setAttribute("aria-current", "location");
    $("nav").append(tab);
}
select(Object.hasOwn(campus, current) ? current : "garden");
