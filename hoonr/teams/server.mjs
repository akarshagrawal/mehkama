import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { authorize, exchange, origin, sync } from "./graph.mjs";

const sessions = new Map();
const random = () => randomBytes(32).toString("base64url");
const guid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const clientId = process.env.MS_TEAMS_CLIENT_ID;
const tenantId = process.env.MS_TEAMS_TENANT_ID;
const configured = guid.test(clientId) && guid.test(tenantId);
const cookie = (key, seconds) => "mehkama_ms=" + key + "; HttpOnly; SameSite=Lax; Path=/ms; Max-Age=" + seconds;
setInterval(() => {
    for (const [key, entry] of sessions) if (entry.until < Date.now()) sessions.delete(key);
}, 60000).unref();

createServer(async (req,res) => {
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Referrer-Policy","no-referrer");
    res.setHeader("Content-Security-Policy","default-src 'none'; frame-ancestors 'none'");
    const send = (status,data) => {
        res.writeHead(status, {"Content-Type":"application/json"});
        res.end(JSON.stringify(data));
    };
    const jump = url => { res.writeHead(303,{Location:url}); res.end(); };
    const key = req.headers.cookie?.match(/(?:^|; *)mehkama_ms=([\w-]+)/)?.[1];
    const session = sessions.get(key);
    const url = new URL(req.url,origin);
    const path = url.pathname;
    const valid = session && session.until > Date.now();
    const signedIn = Boolean(valid && session.access);
    try {
        if (path === "/ms/callback" && req.method === "GET") {
            const code = url.searchParams.get("code");
            if (!valid || signedIn || !code || !session.state || session.state !== url.searchParams.get("state")) {
                return jump("/hoonr/connected.html#error");
            }
            sessions.delete(key);
            await exchange(session,code);
            delete session.verifier;
            delete session.state;
            const next = random();
            session.until = Date.now() + 8*3600000;
            sessions.set(next,session);
            res.setHeader("Set-Cookie",cookie(next,28800));
            return jump("/hoonr/connected.html#ok");
        }
        if (req.method === "POST" && req.headers.origin !== origin) return send(403,{});
        if (path === "/ms/connect" && req.method === "POST") {
            let body = "";
            for await (const chunk of req) {
                body += chunk;
                if (body.length > 512) return send(413,{});
            }
            const form = new URLSearchParams(body);
            const client = configured ? clientId : form.get("client");
            const tenant = configured ? tenantId : form.get("tenant");
            if (!guid.test(client) || !guid.test(tenant)) return send(400,{error:"Invalid registration IDs"});
            const id = random(), verifier = random(), state = random();
            const challenge = createHash("sha256").update(verifier).digest("base64url");
            sessions.delete(key);
            sessions.set(id,{ client,tenant,verifier,state,until:Date.now()+600000 });
            res.setHeader("Set-Cookie",cookie(id,600));
            return jump(authorize({tenant,client,state,challenge}));
        }
        if (path === "/ms/status" && req.method === "GET") return send(200,{ configured,signedIn });
        if (path === "/ms/disconnect" && req.method === "POST") {
            sessions.delete(key);
            res.setHeader("Set-Cookie",cookie("",0));
            return send(200,{signedIn:false});
        }
        if (path === "/ms/sync" && req.method === "POST") {
            if (!signedIn) return send(401,{});
            if (!session.flight) session.flight = sync(session).finally(() => { delete session.flight; });
            const result = await session.flight;
            return sessions.has(key) ? send(200,result) : send(401,{});
        }
        send(404,{});
    } catch (error) {
        if (path === "/ms/callback") return jump("/hoonr/connected.html#error");
        if (error.message === "Reconnect to Microsoft") {
            sessions.delete(key);
            return send(401,{});
        }
        send(502,{error:"Microsoft is unavailable. Try again shortly."});
    }
}).listen(3030,"0.0.0.0");
