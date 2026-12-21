const $ = id => document.getElementById(id);
const ctx = document.querySelector("canvas").getContext("2d");
const status = document.querySelector("p");
let lane=1, x=160, distance=0, bonus=0, best=0, phase="start", next=0, previous=0;
const traffic = [];
const laneX = i => 100+i*60;
const score = () => Math.floor(distance/6)+bonus;
try { best=Number(localStorage.getItem("hoonr.race.best")) || 0; } catch {}
function box(c,x,y,w,h) {
    ctx.fillStyle=c;
    ctx.fillRect(Math.round(x),Math.round(y),w,h);
}
function car(x,y,paint) {
    box("#342e45",x-12,y-13,24,29);
    box("#342e45",x-10,y-16,20,34);
    box("#342e45",x-14,y-8,28,4);
    box(paint,x-10,y-13,20,28);
    box(paint,x-8,y-15,16,2);
    box("#3e405b",x-9,y-8,18,7);
    box("#9ddded",x-7,y-7,11,3);
    box("#ffe1df",x-8,y,2,7);
    box("#403451",x-8,y+7,16,4);
    box("#fff8ba",x-8,y-14,5,2);
    box("#fff8ba",x+3,y-14,5,2);
    for (const i of [-9,4]) box("#ff6948",x+i,y+12,5,3);
    box("#fff3df",x-3,y+14,6,2);
}
function tree(x,y) {
    box("#709969",x-13,y+9,29,6);
    box("#654058",x-3,y,6,14);
    box("#574369",x-14,y-9,28,13);
    box("#574369",x-9,y-15,18,23);
    box("#9463ad",x-12,y-10,24,12);
    box("#bd8acd",x-9,y-15,18,13);
    box("#f2c7ec",x-7,y-12,8,5);
    box("#f2c7ec",x-11,y-6,4,4);
}
function draw() {
    box("#a9ce87",0,0,320,240);
    box("#e8c8ac",51,0,218,240);
    box("#faf3e0",63,0,194,240);
    box("#46425d",70,0,180,240);
    for(let i=-1;i<9;i++) {
        const y=i*32+distance%32;
        for (const b of [63,250]) box("#d4778e",b,y,7,16);
        for (const b of [129,189]) box("#e2d8db",b,y,2,14);
        for (const b of [8,37,276,307]) {
            box("#faf3ca",b,y+3,2,2);
            box("#7daf77",b-3,y+6,4,2);
        }
    }
    for(let i=-1;i<5;i++) {
        tree(25,i*64+distance%64);
        tree(294,i*64+distance%64-24);
    }
    for (const item of traffic) {
        const pos = laneX(item.lane);
        if (item.star) {
            box("#ffe692",pos-2,item.y-8,4,16);
            box("#ffe692",pos-8,item.y-2,16,4);
            box("#ffba38",pos-5,item.y-5,10,10);
            box("#fffbe1",pos-2,item.y-3,4,5);
        } else car(pos,item.y,item.paint);
    }
    car(x,199,"#bb91f4");
    if (phase !== "go") {
        box("#342741ed",48,74,224,72);
        box("#dfc5ff",48,74,224,2);
        ctx.textAlign="center";
        ctx.fillStyle="#fff8ee";
        ctx.font="bold 20px monospace";
        ctx.fillText(phase==="end"?"Finish · "+score()+" m":phase==="pause"?"PAUSED":"VIOLET RUN",160,106);
        ctx.font="11px monospace";
        ctx.fillText(phase==="end"?"Race again?":"Press Enter or tap below",160,127);
    }
    $("score").textContent = score()+" m · Best "+best+" m";
}
function control() {
    if (phase==="go") {
        phase="pause";
        $("start").textContent="Resume";
    } else {
        if (phase!=="pause") {
            traffic.length=0;
            lane=1; x=160; distance=bonus=next=0;
        }
        phase="go";
        previous=performance.now();
        $("start").textContent="Pause";
        status.textContent="Dodge the cars. Gold stars add 50 m.";
        requestAnimationFrame(tick);
    }
    draw();
}
function steer(direction) {
    if (phase==="go") lane=Math.max(0,Math.min(2,lane+direction));
}
function tick(now) {
    if (phase!=="go") return;
    const dt=Math.max(0,Math.min((now-previous)/1000,.05));
    previous=now;
    const advance=dt*Math.min(258,95+distance/70);
    distance+=advance;
    x+=Math.sign(laneX(lane)-x)*Math.min(Math.abs(laneX(lane)-x),dt*500);
    if (distance>=next) {
        const i=Math.floor(Math.random()*3);
        const paint=["#f29d6e","#78d9c3","#ee7497"][i];
        traffic.push({lane:i, y:-20, paint});
        if (Math.random()<.55) traffic.push({lane:(i+1+Math.floor(Math.random()*2))%3,y:-20,star:true});
        next=distance+120+Math.random()*48;
    }
    for(let i=traffic.length-1;i>=0;i--) {
        const item=traffic[i];
        item.y+=advance;
        if(item.y>270) traffic.splice(i,1);
        else if(Math.abs(laneX(item.lane)-x)<21 && Math.abs(item.y-199)<(item.star?20:29)) {
            if(item.star) { bonus+=50; traffic.splice(i,1); }
            else {
                phase="end";
                best=Math.max(best,score());
                try { localStorage.setItem("hoonr.race.best",best); } catch {}
                $("start").textContent="Race again";
                status.textContent="You hit traffic. Your score was "+score()+" m.";
                break;
            }
        }
    }
    draw();
    if(phase==="go") requestAnimationFrame(tick);
}
$("left").onclick=()=>steer(-1);
$("right").onclick=()=>steer(1);
$("start").onclick=control;
document.addEventListener("keydown",e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||e.repeat)return;
    const k=e.key.toLowerCase();
    if(!["arrowleft","arrowright","a","d","enter"].includes(k))return;
    e.preventDefault();
    if(k==="enter")control();
    else steer(k==="arrowleft"||k==="a"?-1:1);
});
document.addEventListener("visibilitychange",()=>{ if(document.hidden && phase==="go")control(); });
draw();
