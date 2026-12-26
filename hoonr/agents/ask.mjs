// Asks a harness one real question, using your own sign-in on this computer. Counts towards your plan.
//   node hoonr/agents/ask.mjs claude codex
import { harnesses, withHarness } from "./harness.mjs";

for (const id of process.argv.slice(2)) {
    const { label, login } = harnesses[id] ?? {};
    try {
        await withHarness(id, { instructions: "You are Fern, who works at the front desk. Always mention your name." }, async chat => {
            const { reply } = await chat.send("Who are you? Answer in one short sentence.");
            if (!/fern/i.test(reply)) throw new Error("Unexpected reply: " + reply);
            console.log(`PASS ${label}: ${reply.trim()}\n     ${chat.config.map(option => `${option.name}: ${option.currentValue}`).join(", ")}`);
        });
    } catch (error) {
        console.log(`FAIL ${label ?? id}: ${error.message}${login ? `\n     Not signed in? ${login}` : ""}`);
        process.exitCode = 1;
    }
}
