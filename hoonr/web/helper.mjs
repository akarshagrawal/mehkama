// Talks to the agents helper running on this computer.
export async function helper(path, method = "GET", body) {
    let response;
    try {
        response = await fetch("http://localhost:8788" + path, {
            method, ...(body && { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
        });
    } catch {
        throw Object.assign(new Error("The agents helper is not running on this computer. Start it from the Mehkama folder, then try again."),
            { command: "npm start --prefix hoonr/agents" });
    }
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error), { command: data.command });
    return data;
}
