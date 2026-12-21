import { test } from "node:test";
import assert from "node:assert/strict";
import { authorize, groups, events, sync } from "./teams/graph.mjs";

test("desktop connection requests basic metadata and uses PKCE on the local redirect", () => {
    const url = new URL(authorize({tenant:"org", client:"app", challenge:"proof", state:"nonce"}));
    assert.equal(url.origin, "https://login.microsoftonline.com");
    assert.equal(url.searchParams.get("redirect_uri"), "http://localhost:8787/ms/callback");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("code_challenge"), "proof");
    assert.equal(url.searchParams.get("state"), "nonce");
    assert.deepEqual(url.searchParams.get("scope").split(" ").map(s => s.split("/").pop()),
        ["offline_access", "Chat.ReadBasic", "Calendars.ReadBasic"]);
});

test("group sync pages through metadata and limits links to Teams", async () => {
    let requests = 0;
    const result = await groups("access", async (url,options) => {
        assert.equal(options.headers.Authorization,"Bearer access");
        assert.ok(url.startsWith("https://graph.microsoft.com/v1.0/me/chats"));
        if (requests++) return Response.json({value:[
            {id:"second", chatType:"group", members:[{displayName:"Ria"}], webUrl:"https://teams.microsoft.com/example"},
        ]});
        return Response.json({value:[
            {id:"personal", chatType:"oneOnOne"}, {id:"meeting", chatType:"meeting"},
            {id:"19:a", chatType:"group", topic:"Design", webUrl:"https://evil.example.com"},
        ], "@odata.nextLink":"https://graph.microsoft.com/v1.0/me/chats?page=2"});
    });
    assert.deepEqual(result,[
        {name:"Design", url:"https://teams.microsoft.com/l/chat/19%3Aa/conversations"},
        {name:"Ria",url:"https://teams.microsoft.com/example"},
    ]);
    await assert.rejects(groups("access", async () => Response.json({value:[], "@odata.nextLink":"https://other.example/"})), /Invalid page/);
});

test("calendar expands a week in UTC and omits cancelled events and unsafe links", async () => {
    const item = {subject:"Lunch",start:{dateTime:"2026-01-08T06:00:00.0000000"},end:{dateTime:"2026-01-08T06:30:00"},
        webLink:"https://evil.example", onlineMeeting:{joinUrl:"https://teams.microsoft.com/meet/abc"}};
    const result = await events("token", async url => {
        const params = new URL(url).searchParams;
        assert.equal(params.get("endDateTime"),"2026-01-14T00:00:00.000Z");
        return Response.json({value:[item,{...item,isCancelled:true}]});
    }, Date.parse("2026-01-07T00:00:00Z"));
    assert.equal(result.length,1);
    assert.equal(result[0].start,"2026-01-08T06:00:00.000Z");
    assert.equal(result[0].calendar,undefined);
    assert.equal(result[0].join,item.onlineMeeting.joinUrl);
});

test("refreshes once on expiry and keeps groups if calendar access fails", async () => {
    const session = {tenant:"org", client:"app", access:"old", refresh:"refresh", expiry:0};
    const result = await sync(session, async (url,options) => {
        if (url.endsWith("/token")) {
            assert.equal(options.body.get("grant_type"),"refresh_token");
            assert.equal(options.body.has("client_secret"),false);
            return Response.json({access_token:"new",refresh_token:"rotated",expires_in:3600});
        }
        assert.equal(options.headers.Authorization,"Bearer new");
        if (url.includes("calendarView")) return new Response(null,{status:403});
        return Response.json({value:[]});
    });
    assert.equal(session.refresh,"rotated");
    assert.deepEqual(result.groups,[]);
    assert.equal(result.events,null);
});
