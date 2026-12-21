const table = document.querySelector("canvas");
const ctx = table.getContext("2d");
const $ = id => document.getElementById(id);
const status = document.querySelector("p");
const r = 12, pockets = [[37,37],[400,33],[763,37],[37,403],[400,407],[763,403]];
let balls, cue, aim, running, two=false, turn, scores, shots, scored, last, frame, done;
function rack() {
    cancelAnimationFrame(frame);
    aim = null;
    running = done = false;
    turn = shots = 0;
    scores = [0,0];
    cue = {x:210,y:220,color:"#fffbee",vx:0,vy:0};
    balls = [cue];
    const colors = ["#d69529","#9e62dd","#cf405c","#4478c9","#d16d48","#362e43"];
    for (let col=0; col<3; col++) for(let row=0; row<=col; row++) {
        balls.push({x:542+col*21.3,y:220+(row-col/2)*24.5,color:colors.shift(),vx:0,vy:0});
    }
    $("two").setAttribute("aria-pressed",two);
    $("solo").setAttribute("aria-pressed",!two);
    update();
    draw();
}
function update() {
    $("score").textContent = two ? "P1  "+scores[0]+"  ·  "+scores[1]+"  P2" : scores[0]+" / 6  ·  "+shots+" shots";
    status.textContent = done ? (two ? (scores[0]===scores[1]?"Draw!":"Player "+(scores[0]>scores[1]?1:2)+" wins!") : "Cleared in "+shots+" shots!")
        : (two?"Player "+(turn+1)+" · ":"")+(running?"Rolling…":"Drag back from the white ball. Release to shoot.");
}
function circle(x,y,r,fill) {
    ctx.fillStyle=fill;
    ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
}
function draw() {
    ctx.fillStyle="#674159"; ctx.fillRect(0,0,800,440);
    ctx.fillStyle="#aa7363"; ctx.fillRect(6,6,788,428);
    ctx.fillStyle="#175254"; ctx.fillRect(20,20,760,400);
    ctx.fillStyle="#25787a"; ctx.fillRect(34,34,732,372);
    for (const [x,y] of pockets) { circle(x,y,22,"#d7ac7e"); circle(x,y,19,"#20172a"); }
    for (const y of [13,427]) for(const x of [125,216,307,493,584,675]) circle(x,y,3,"#ffedbd");
    for (const b of balls) if (!b.potted) {
        circle(b.x+2,b.y+3,r+1,"#13253266");
        circle(b.x,b.y,r,b.color);
        circle(b.x-4,b.y-5,3,"#ffffffae");
    }
    if (aim) {
        const dx=cue.x-aim.x,dy=cue.y-aim.y;
        const d=Math.hypot(dx,dy);
        if (d<1) return;
        ctx.save();
        ctx.translate(cue.x,cue.y); ctx.rotate(Math.atan2(dy,dx));
        ctx.strokeStyle="#fffedb"; ctx.lineWidth=2; ctx.setLineDash([6,5]); ctx.beginPath();
        ctx.moveTo(16,0);ctx.lineTo(170,0);ctx.stroke();
        ctx.fillStyle="#f8d49b";ctx.fillRect(-184-Math.min(70,d/2),-3,165,6);
        ctx.restore();
        ctx.fillStyle="#ffdd97";ctx.fillRect(220,424,Math.min(360,d*2),6);
    }
}
function step(dt) {
    for (const b of balls) {
        if (b.potted) continue;
        b.x+=b.vx*dt; b.y+=b.vy*dt;
        const speed=Math.hypot(b.vx,b.vy);
        const friction=speed ? Math.max(0,1-170*dt/speed) : 0;
        b.vx*=friction; b.vy*=friction;
        if (pockets.some(([x,y])=>Math.hypot(b.x-x,b.y-y)<21)) {
            b.potted=true;
            if (b!==cue) { scores[turn]++; scored=true; update(); }
            continue;
        }
        for (const [k,v,limit] of [["x","vx",800],["y","vy",440]]) {
            if (b[k]<46 || b[k]>limit-46) {
                b[k]=Math.max(46,Math.min(limit-46,b[k]));
                b[v]*=-.86;
            }
        }
    }
    for (let i=0;i<balls.length;i++) for(let j=i+1;j<balls.length;j++) {
        const a=balls[i],b=balls[j];
        if(a.potted||b.potted)continue;
        const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);
        if(d>=r*2||!d)continue;
        const nx=dx/d,ny=dy/d;
        const push=(2*r-d)/2;
        a.x-=nx*push; a.y-=ny*push; b.x+=nx*push;b.y+=ny*push;
        const impulse=.98*((a.vx-b.vx)*nx+(a.vy-b.vy)*ny);
        if(impulse<=0)continue;
        a.vx-=impulse*nx; a.vy-=impulse*ny; b.vx+=impulse*nx;b.vy+=impulse*ny;
    }
}
function tick(t) {
    const dt=Math.max(0,Math.min((t-last)/1000,.05));
    last=t;
    const steps=Math.max(1,Math.ceil(dt*180));
    for(let i=0;i<steps;i++)step(dt/steps);
    if (balls.every(b=>b.potted||(!b.vx&&!b.vy))) {
        running=false;
        done=scores[0]+scores[1]===6;
        if(two&&(!scored||cue.potted))turn=1-turn;
        if (cue.potted) {
            Object.assign(cue,{x:210,y:220,vx:0,vy:0,potted:false});
            while(balls.some(b=>b!==cue&&!b.potted&&Math.hypot(b.x-cue.x,b.y-cue.y)<25))cue.x+=26;
        }
        update();
    } else frame=requestAnimationFrame(tick);
    draw();
}
function pointer(e) {
    const rect=table.getBoundingClientRect();
    return {x:(e.clientX-rect.left)*800/rect.width,y:(e.clientY-rect.top)*440/rect.height};
}
table.onpointerdown=e=>{
    if(done||running||aim)return;
    const p=pointer(e);
    if (Math.hypot(cue.x-p.x,cue.y-p.y)>45) return;
    table.setPointerCapture(e.pointerId); aim=p;draw();
};
table.onpointermove=e=>{ if(aim){aim=pointer(e);draw();} };
table.onpointercancel=()=>{aim=null;draw();};
table.onpointerup=e=>{
    if(!aim)return;
    aim=null;
    const p=pointer(e);
    const dx=cue.x-p.x,dy=cue.y-p.y,d=Math.hypot(dx,dy);
    if(d<6)return draw();
    const power=Math.min(5,900/d);
    cue.vx=dx*power;cue.vy=dy*power;
    shots++;scored=false;running=true;last=performance.now();update();
    frame=requestAnimationFrame(tick);
};
$("two").onclick=()=>{two=true;rack();};
$("solo").onclick=()=>{two=false;rack();};
$("reset").onclick=rack;
rack();
