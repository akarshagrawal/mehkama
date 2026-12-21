// Only user-entered Teams identities go into the link. Local avatar names are not verified identities.
export function teamsLink(mode, { people, message, subject, video }) {
    const users = people.split(",").map(value => value.trim()).filter(Boolean).join(",");
    const base = "https://teams.microsoft.com/l/";
    const url = new URL(base + ({ chat: "chat/0/0", call: "call/0/0", meeting: "meeting/new" })[mode]);
    if (mode === "meeting") {
        url.searchParams.set("subject", subject.trim() || "Hoonr team sync");
        if (users) url.searchParams.set("attendees", users);
    } else {
        if (!users) throw new Error("Enter a Teams work email.");
        url.searchParams.set("users", users);
        if (mode === "chat" && message.trim()) url.searchParams.set("message", message.trim());
        if (mode === "call" && video) url.searchParams.set("withVideo", "true");
    }
    return url.href.replaceAll("+", "%20");
}

// Bookmarks stay in this browser. Never treat an arbitrary pasted URL as a Teams action.
export function bookmarkType(value) {
    let url;
    try {
        url = new URL(value);
    } catch {
        return undefined;
    }
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !["teams.microsoft.com", "teams.cloud.microsoft"].includes(url.hostname)) return undefined;
    if (/^\/l\/channel\/[^/]+/.test(url.pathname)) return "channel";
    if (/^\/(l\/meetup-join|meet)\/[^/]+/.test(url.pathname)) return "meeting";
    return undefined;
}
