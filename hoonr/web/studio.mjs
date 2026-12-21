const $ = id => document.getElementById(id);
const volume = document.querySelector("input");
let audio, master, noise;
function init() {
    if (!audio) {
        audio = new AudioContext();
        master = audio.createGain();
        master.gain.value = volume.value / 100;
        const compressor = audio.createDynamicsCompressor();
        master.connect(compressor).connect(audio.destination);
        noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i=0; i<samples.length; i++) samples[i] = Math.random()*2-1;
    }
    if (audio.state === "suspended") audio.resume();
}
volume.oninput = () => { if (master) master.gain.value = volume.value / 100; };

function strike(freq, endFreq, level, duration, noisy=false) {
    const t = audio.currentTime, gain = audio.createGain();
    const src = noisy ? audio.createBufferSource() : audio.createOscillator();
    if (noisy) {
        src.buffer = noise;
        const filter = audio.createBiquadFilter();
        filter.type = "highpass";
        filter.frequency.value = freq;
        src.connect(filter).connect(gain);
    } else {
        src.frequency.setValueAtTime(freq,t);
        src.frequency.exponentialRampToValueAtTime(endFreq,t+Math.min(duration*.6,.11));
        src.connect(gain);
    }
    gain.gain.setValueAtTime(0,t);
    gain.gain.linearRampToValueAtTime(level,t+.005);
    gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
    gain.connect(master);
    src.start(t);
    src.stop(t+duration+.01);
}
const pads = ["Kick","Snare","Hi-hat","Low tom","High tom","Crash"];
const drums = [
    () => strike(155,42,1,.6),
    () => { strike(190,140,.45,.2); strike(900,0,.55,.28,true); },
    () => strike(7000,0,.6,.12,true),
    () => strike(172,96,.75,.55),
    () => strike(245,165,.65,.42),
    () => strike(3900,0,.55,.94,true),
];
const pitches = "awsedftgyhujkolp;".split("");
const notes = "C C♯ D D♯ E F F♯ G G♯ A A♯ B".split(" ");
let mode, keys, started, length, loop, stopTimer;
let take = [];
const timers = new Set();
function sound(kind, index) {
    init();
    if (kind === "drums") drums[index]();
    else {
        const hz = 261.625565 * 2**(index/12);
        // A quiet hammer transient and faster decaying upper partials.
        strike(hz,hz,.38,2.8);
        strike(hz*2.001,hz*2.001,.15,1.7);
        strike(hz*3.004,hz*3.004,.07,.8);
        strike(hz*4.01,hz*4.01,.035,.35);
        strike(1600,0,.04,.055,true);
    }
    if (mode !== kind) return;
    const key = $("instrument").children[index];
    clearTimeout(key.release);
    key.classList.add("active");
    key.release = setTimeout(() => key.classList.remove("active"),180);
}
function play(i) {
    sound(mode,i);
    if (started !== undefined) take.push([performance.now()-started, mode, i]);
}
function select(kind) {
    mode = kind;
    const piano = kind === "piano";
    $("piano").setAttribute("aria-pressed",piano);
    $("drums").setAttribute("aria-pressed",!piano);
    keys = piano ? pitches : Array.from("asdfgh");
    $("instructions").textContent = piano ? "Tap the keys or use the letters below. Press several keys together for chords." : "Tap the pads or play with A S D F G H.";
    const board = $("instrument");
    board.className = kind;
    board.replaceChildren();
    let white = 0;
    const labels = piano ? Array.from({length:25},(_,i)=>notes[i%12]+(4+Math.floor(i/12))) : pads;
    labels.forEach((name,i) => {
        const button = document.createElement("button");
        const label = document.createElement("span"), shortcut = document.createElement("kbd");
        shortcut.textContent = keys[i]?.toUpperCase() || " ";
        label.textContent = name;
        button.append(label,shortcut);
        button.setAttribute("aria-label", name);
        if (name.includes("♯")) {
            button.className = "sharp";
            button.style.left = white / 15 * 100 + "%";
        } else white++;
        button.onpointerdown = e => { if (e.button === 0) play(i); };
        button.onclick = e => { if (!e.detail) play(i); };
        board.append(button);
    });
}
window.addEventListener("keydown",e => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
    const index = keys.indexOf(e.key.toLowerCase());
    if (index >= 0) { e.preventDefault(); play(index); }
});
function stop() {
    clearInterval(loop);
    loop = undefined;
    for (const t of timers) clearTimeout(t);
    timers.clear();
    $("loop").textContent = "Play loop";
    $("state").textContent = take.length ? "Loop ready" : "Ready";
}
function finish() {
    length = Math.max(300,performance.now()-started);
    started = undefined;
    clearTimeout(stopTimer);
    $("record").setAttribute("aria-pressed",false);
    $("record").textContent = "Record loop";
    $("loop").disabled = !take.length;
    stop();
}
$("record").onclick = () => {
    if (started !== undefined) return finish();
    init();
    stop();
    take = [];
    $("record").setAttribute("aria-pressed",true);
    $("record").textContent = "Finish";
    $("loop").disabled = true;
    $("state").textContent = "Recording…";
    started = performance.now();
    stopTimer = setTimeout(finish,15000);
};
$("loop").onclick = () => {
    if (loop !== undefined) return stop();
    const repeat = () => {
        for (const [delay,kind,index] of take) {
            const timer = setTimeout(() => { timers.delete(timer); sound(kind,index); },delay);
            timers.add(timer);
        }
    };
    repeat();
    loop = setInterval(repeat,length);
    $("loop").textContent = "Stop";
    $("state").textContent = "Looping";
};
$("piano").onclick = () => select("piano");
$("drums").onclick = () => select("drums");
select(location.hash === "#drums" ? "drums" : "piano");
window.addEventListener("pagehide", () => { stop(); audio?.close(); });
