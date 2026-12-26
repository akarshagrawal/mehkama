// Opens the Mac's own folder window. A web page is never told where a chosen folder is, but this program may be.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const script = `const app = Application.currentApplication();
app.includeStandardAdditions = true;
// In front of the browser.
app.activate();
JSON.stringify(app.chooseFolder({ withPrompt: "Choose the folders this agent can read", multipleSelectionsAllowed: true }).map(String));`;

// Returns the chosen folders, none if the person cancels, or undefined where there is no such window.
export async function chooseFolders() {
    if (process.platform !== "darwin") return undefined;
    try {
        const { stdout } = await promisify(execFile)("osascript", ["-l", "JavaScript", "-e", script], { timeout: 240000 });
        return JSON.parse(stdout);
    } catch (error) {
        // The Mac's own code for Cancel.
        if (error.stderr?.includes("(-128)")) return [];
        throw error;
    }
}
