const graph = "https://graph.microsoft.com/v1.0/";
const scope = "offline_access https://graph.microsoft.com/Chat.ReadBasic https://graph.microsoft.com/Calendars.ReadBasic";
export const origin = "http://localhost:8787";
const redirect = origin + "/ms/callback";
const authority = tenant => "https://login.microsoftonline.com/" + tenant + "/oauth2/v2.0/";

export function authorize({ tenant, client, state, challenge }) {
    return authority(tenant) + "authorize?" + new URLSearchParams({
        client_id:client, redirect_uri:redirect, scope, response_type:"code", response_mode:"query",
        prompt:"select_account", state, code_challenge:challenge, code_challenge_method:"S256",
    });
}

// Public desktop client with delegated Graph permissions.
export async function exchange(session, code, request = fetch) {
    const grant = code
        ? { grant_type:"authorization_code", code, code_verifier:session.verifier, redirect_uri:redirect }
        : { grant_type:"refresh_token", refresh_token:session.refresh };
    const response = await request(authority(session.tenant) + "token", {
        method:"POST", body:new URLSearchParams({ client_id:session.client, scope, ...grant }),
        signal:AbortSignal.timeout(15000), redirect:"error",
    });
    const data = await response.json();
    if (!response.ok || !data.access_token) throw new Error("Reconnect to Microsoft");
    session.access = data.access_token;
    session.refresh = data.refresh_token || session.refresh;
    session.expiry = Date.now() + (data.expires_in - 90) * 1000;
}

async function pages(url, token, request) {
    const items = [];
    const seen = new Set();
    while (url) {
        const target = new URL(url);
        if (target.origin !== "https://graph.microsoft.com" || !target.pathname.startsWith("/v1.0/") ||
            seen.has(url) || seen.size >= 100) throw new Error("Invalid page");
        seen.add(url);
        const response = await request(target.href, {
            headers:{ Authorization:"Bearer " + token, Prefer:'outlook.timezone="UTC"' },
            redirect:"error", signal:AbortSignal.timeout(15000),
        });
        if (!response.ok) throw new Error(String(response.status));
        const data = await response.json();
        items.push(...data.value);
        url = data["@odata.nextLink"];
    }
    return items;
}

function trusted(url, domains) {
    if (!url || !URL.canParse(url)) return;
    const parsed = new URL(url);
    if (parsed.protocol === "https:" && !parsed.username && !parsed.password && !parsed.port &&
        domains.includes(parsed.hostname)) return url;
}
const teams = url => trusted(url, ["teams.microsoft.com","teams.cloud.microsoft","teams.live.com"]);
const utc = value => new Date(value.endsWith("Z") ? value : value + "Z").toISOString();

export async function groups(token, request = fetch) {
    const data = await pages(graph + "me/chats?$top=50&$expand=members",token,request);
    return data.filter(c => c.chatType === "group").map(c => ({
        name: c.topic?.trim() || c.members?.map(m => m.displayName).filter(Boolean).slice(0,5).join(", ") || "Group chat",
        url: teams(c.webUrl) || "https://teams.microsoft.com/l/chat/" + encodeURIComponent(c.id) + "/conversations",
    })).sort((a,b) => a.name.localeCompare(b.name));
}

export async function events(token, request = fetch, now = Date.now()) {
    const query = new URLSearchParams({
        startDateTime:new Date(now).toISOString(), endDateTime:new Date(now + 7*86400000).toISOString(),
        "$select":"subject,start,end,isAllDay,isCancelled,webLink,onlineMeeting", "$top":"100",
    });
    const data = await pages(graph + "me/calendarView?" + query, token, request);
    return data.filter(e => !e.isCancelled && Date.parse(utc(e.end.dateTime)) > now).map(e => ({
        title:e.subject || "Calendar event", start:utc(e.start.dateTime), end:utc(e.end.dateTime),
        allDay:e.isAllDay, join:teams(e.onlineMeeting?.joinUrl),
        calendar:trusted(e.webLink, ["outlook.office.com","outlook.office365.com","outlook.live.com","outlook.cloud.microsoft"]),
    })).sort((a,b) => a.start.localeCompare(b.start));
}

// A calendar permission failure should not hide a successful chat sync.
export async function sync(session, request = fetch) {
    if (session.expiry <= Date.now()) await exchange(session, undefined, request);
    const result = await Promise.allSettled([groups(session.access,request), events(session.access,request)]);
    if (result.some(r => r.status === "rejected" && r.reason.message === "401")) {
        if (!session.refresh) throw new Error("Reconnect to Microsoft");
        await exchange(session,undefined,request);
        return sync({ ...session, refresh:undefined },request);
    }
    const value = r => r.status === "fulfilled" ? r.value : null;
    return { groups:value(result[0]), events:value(result[1]), updated:Date.now() };
}
