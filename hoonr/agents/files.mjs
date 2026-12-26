// The only way an agent can reach files. Harnesses keep their own file and command tools switched off, so every limit
// is here and is the same for all of them. Agents see "project/notes.txt", never where the folder is on the computer.
import { createHash } from "node:crypto";
import { constants, realpath as realpathCallback } from "node:fs";
import { lstat, mkdir, open, readdir, rmdir, stat, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { promisify } from "node:util";

// The native version returns names as they are on disk, so ".ENV" cannot stand in for ".env".
const realpath = promisify(realpathCallback.native);
const limits = { file: 10_000_000, searched: 1_000_000, text: 40_000, entries: 500, matches: 100, line: 300, time: 10_000, input: 1000 };

// Sign-ins, keys and passwords stay private even inside a chosen folder. Git keeps passwords in its settings too.
const privateNames = [
    /^\.env(?!\.(example|sample|template)$)/, /^\.envrc$/, /^\.(git|ssh|aws|azure|gnupg|kube|docker|mehkama|claude|codex|gcloud|password-store|terraform\.d)$/,
    /^\.(netrc|npmrc|yarnrc\.yml|pypirc|git-credentials|pgpass|my\.cnf|htpasswd|claude\.json|vault-token)$/, /^_netrc$/,
    /^id_(rsa|dsa|ecdsa|ed25519)/, /\.(pem|key|p12|pfx|jks|keystore|ppk|kdbx|keychain|keychain-db|tfstate|tfvars)$/,
    /^(credentials|secrets?)(\.(json|ya?ml|toml|ini|txt|env))?$/, /^service-?account.*\.json$/,
];
// Changes to these always ask, even where others do not: hidden files such as .vscode can start programs, and the
// others tell AI tools what to do. Programs ask too, see `ruleFor`.
const careful = /^\.|^(claude|agents|gemini)(\.\w+)?\.md$/i;
const isPrivate = path => path.split(sep).some(name => privateNames.some(rule => rule.test(name.toLowerCase())));
const within = (folder, path) => { const rest = relative(folder, path); return rest === "" || (rest !== ".." && !rest.startsWith(".." + sep) && !isAbsolute(rest)); };

// Checks a folder that the person chose and returns its real location.
export async function checkFolder(input, home = homedir()) {
    const no = message => { throw new Error(message); };
    if (typeof input !== "string" || !input.trim() || input.length > 1000) no("Enter the folder's full path.");
    const typed = input.trim(), path = typed === "~" || typed.startsWith("~/") ? join(home, typed.slice(1)) : typed;
    if (!isAbsolute(path)) no(`Enter the full path of "${typed}", for example ~/Documents/project.`);
    const [folder, base] = await Promise.all([realpath(path), realpath(home)]).catch(() => no(`There is no folder at ${typed}.`));
    if (!(await stat(folder)).isDirectory()) no(`${typed} is a file. Choose a folder.`);
    if (within(folder, base)) no(`${typed} holds your whole home folder. Choose a folder inside it.`);
    const library = join(base, "Library");
    const synced = ["Mobile Documents", "CloudStorage"].some(name => folder !== join(library, name) && within(join(library, name), folder));
    if (isPrivate(folder) || (within(library, folder) && !synced)) no(`${typed} can hold sign-ins or keys, so agents cannot use it.`);
    return folder;
}

// Characters that show nothing, or that make text look different from what is saved, are spelled out.
export const visible = line => line.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu,
    character => character === "\t" ? character : `\\u{${character.codePointAt(0).toString(16)}}`);

// What the person sees before they decide: every changed line, with two lines around them.
export function changedLines(before, after) {
    // A file with Windows line endings keeps them, so there is no need to spell them out on every line.
    const split = content => content === "" ? [] : content.split(before.includes("\r\n") ? /\r?\n/ : "\n");
    const old = split(before), now = split(after);
    // The line break that ends a file is not a line of its own, unless this change adds or removes it.
    if (now.at(-1) === "" && (!old.length || old.at(-1) === "")) { now.pop(); old.pop(); }
    let start = 0, end = 0;
    while (start < Math.min(old.length, now.length) && old[start] === now[start]) start++;
    while (end < Math.min(old.length, now.length) - start && old.at(-1 - end) === now.at(-1 - end)) end++;
    const part = (mark, lines) => lines.map(line => mark + visible(line));
    return { line: Math.max(0, start - 2) + 1, lines: [
        ...part(" ", old.slice(Math.max(0, start - 2), start)), ...part("-", old.slice(start, old.length - end)),
        ...part("+", now.slice(start, now.length - end)), ...part(" ", old.slice(old.length - end, old.length - end + 2)),
    ] };
}

async function load(real, most, exact) {
    const file = await open(real, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const about = await file.stat();
        if (!about.isFile()) throw new Error("That is not a file.");
        if (about.size > most) throw new Error("That file is too large to read.");
        const data = await file.readFile();
        if (data.includes(0)) throw new Error("That is not a text file.");
        // Saving anything else as text would damage it.
        if (exact && about.nlink > 1) throw new Error("That file is also in another place, so it cannot be changed here.");
        if (exact && !Buffer.from(data.toString()).equals(data)) throw new Error("That file uses an older text format, so it can be read but not changed.");
        return data.toString();
    } finally { await file.close(); }
}

// Replaces a file's content, but only if it still is what we expect. Keeps the file itself, so its permissions stay.
async function replace(real, expected, content) {
    const file = await open(real, constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const old = Buffer.from(expected), now = Buffer.from(content);
        if (!(await file.stat()).isFile() || !(await file.readFile()).equals(old)) throw new Error("The file has changed since then.");
        const write = async data => {
            for (let done = 0; done < data.length;) done += (await file.write(data, done, data.length - done, done)).bytesWritten;
            await file.truncate(data.length);
            await file.sync();
        };
        // For example when the disk is full.
        try { await write(now); } catch (error) { await write(old); throw error; }
    } finally { await file.close(); }
}

const fingerprint = content => createHash("sha256").update(content).digest("hex");
// Puts a file back as it was before a change, but only if nothing else has changed in it since. `change` is what
// `saved` was given: plain data, so that it can be kept for later.
export async function undoChange({ real, print, at, old, now, made }) {
    if (await realpath(real) !== real) throw new Error("The file has moved.");
    const content = await load(real, limits.file, true);
    if (fingerprint(content) !== print) throw new Error("The file has changed since then.");
    if (!made) return replace(real, content, content.slice(0, at) + old + content.slice(at + now.length));
    await unlink(real);
    // Folders that were made for it go too, unless something else is in them now.
    for (const folder of made) await rmdir(folder).catch(() => {});
}

const text = { type: "string" }, long = { type: "string", maxLength: limits.text };
const tool = (name, description, properties, required, readOnlyHint = true) => ({
    name, description, inputSchema: { type: "object", properties, required, additionalProperties: false },
    annotations: { readOnlyHint, destructiveHint: !readOnlyHint, openWorldHint: false },
});

// `folders` are real locations with different names, and `editable` are those the agent may change. In the ones
// that are also `trusted` it need not ask. `onUse` is told about every file the agent reaches. `propose` shows a change
// to the person and waits, unless the change says `auto`. It returns `{ refused }` with the reason, or
// `{ saved, failed }` to report what happened next. `saved` gets what `undoChange` needs.
export function folderTools(folders, { editable = [], trusted = [], onUse = () => {}, propose } = {}) {
    const names = folders.map(folder => basename(folder)), named = list => list.map(folder => basename(folder)).join(", ");
    const asking = editable.filter(folder => !trusted.includes(folder));
    const how = (asking.length ? ` In ${named(asking)}, the person approves it first, which can take minutes, so wait for the result.` : "")
        + (trusted.length ? ` In ${named(trusted)}, it is saved straight away, except for files that always need approval.` : "");
    const list = [
        tool("list_files", `Lists a folder. Your folders: ${names.join(", ")}.`, { path: { ...text, description: `For example "${names[0]}" or "${names[0]}/docs".` } }, ["path"]),
        tool("read_file", "Reads a text file. Long files come in parts.", { path: text, start_line: { type: "integer", minimum: 1 } }, ["path"]),
        tool("search_files", "Finds text in file names and contents, ignoring case. Not a pattern.", { path: { ...text, description: "The folder to search." }, text }, ["path", "text"]),
        ...(editable.length ? [
            tool("edit_file", `Replaces one piece of a text file.${how}`, { path: text,
                old_text: { ...long, description: "The exact text to replace, with enough around it to appear only once in the file." }, new_text: long }, ["path", "old_text", "new_text"], false),
            tool("create_file", `Creates a text file.${how}`, { path: text, content: long }, ["path", "content"], false),
        ] : []),
    ];

    async function find(path) {
        const no = () => new Error(`"${path}" is not in your folders, or it is private.`);
        const [name, ...rest] = path.split("/");
        const folder = folders[names.indexOf(name)];
        if (!folder) throw no();
        // The folder itself could have been swapped for a link since it was chosen.
        const [root, real] = await Promise.all([realpath(folder), realpath(join(folder, ...rest))]).catch(() => { throw no(); });
        if (root !== folder || !within(folder, real) || isPrivate(relative(folder, real))) throw no();
        return { real, shown: join(name, relative(folder, real)) };
    }
    // When one chosen folder is inside another, the inner one decides.
    function mayChange(real) {
        const [closest] = folders.filter(folder => within(folder, real)).sort((a, b) => b.length - a.length);
        if (!editable.includes(closest)) throw new Error(`You can read "${basename(closest)}" but not change it.`);
        return closest;
    }
    async function ruleFor(real) {
        const folder = mayChange(real);
        if (!trusted.includes(folder)) return {};
        const runs = await stat(real).then(({ mode }) => mode & 0o111, error => error.code !== "ENOENT");
        return runs || relative(folder, real).split(sep).some(name => careful.test(name)) ? { always: true } : { auto: true };
    }
    // Where a new file would go. Goes down one folder at a time, so a link on the way is checked and never followed out.
    async function findNew(path) {
        const parts = path.split("/"), name = parts.pop();
        if (!parts.length || [...parts, name].some(part => !part || part === "." || part === ".." || visible(part) !== part)) throw new Error(`"${path}" is not a good name for a file.`);
        let { real, shown } = await find(parts.shift());
        const missing = [], exists = place => lstat(place).then(() => true, error => { if (error.code === "ENOENT") return false; throw error; });
        while (parts.length && await exists(join(real, parts[0]))) {
            ({ real, shown } = await find(join(shown, parts.shift())));
            if (!(await stat(real)).isDirectory()) throw new Error(`"${shown}" is not a folder.`);
        }
        missing.push(...parts);
        if (isPrivate(join(...missing, name))) throw new Error(`"${path}" is private.`);
        if (!missing.length && await exists(join(real, name))) throw new Error(`"${path}" already exists. Use edit_file to change it.`);
        return { parent: real, missing, real: join(real, ...missing, name), shown: join(shown, ...missing, name) };
    }
    // One change at a time, so that each one is made to the file as the change before it left it.
    let last = Promise.resolve();
    const inTurn = work => last = last.catch(() => {}).then(work);
    async function offer(change, save) {
        const { refused, saved, failed } = await propose(change);
        if (refused) throw new Error(refused);
        try { saved(await save()); } catch (error) {
            const message = error.code ? "It could not be saved." : error.message;
            failed(message);
            throw new Error(`${change.auto ? "Nothing was changed." : "The person approved, but nothing was changed."} ${message}`);
        }
        return `${change.auto ? "" : "The person approved. "}${change.path} is saved.`;
    }
    // Links are left out: reading one directly is checked by `find`, and following them here could go in circles.
    const entries = async folder => (await readdir(folder, { withFileTypes: true }))
        .filter(entry => (entry.isFile() || entry.isDirectory()) && !isPrivate(entry.name)).sort((a, b) => a.name.localeCompare(b.name));

    const run = {
        async list_files({ path }) {
            const { real, shown } = await find(path);
            const found = await entries(real);
            onUse(`Listed ${shown}`);
            return found.slice(0, limits.entries).map(entry => entry.name + (entry.isDirectory() ? "/" : "")).join("\n")
                + (found.length > limits.entries ? `\n(${found.length - limits.entries} more not shown)` : "") || "This folder is empty.";
        },
        async read_file({ path, start_line: start = 1 }) {
            const { real, shown } = await find(path);
            const lines = (await load(real, limits.file)).split("\n");
            onUse(`Read ${shown}`);
            let size = 0, end = start - 1;
            while (end < lines.length && (end < start || size + lines[end].length < limits.text)) size += lines[end++].length + 1;
            return lines.slice(start - 1, end).join("\n").slice(0, limits.text)
                + (size > limits.text ? "\n(The rest of this line is not shown.)" : "")
                + (end < lines.length ? `\n(${lines.length} lines in total. Continue with start_line ${end + 1}.)` : "") || "There is nothing here.";
        },
        async search_files({ path, text: wanted }) {
            const { real, shown } = await find(path);
            const needle = wanted.toLowerCase(), found = [], until = Date.now() + limits.time;
            if (!needle.trim()) throw new Error("Say what to look for.");
            onUse(`Searched ${shown} for "${wanted.slice(0, 60)}"`);
            const waiting = [[real, shown]];
            const full = () => found.length >= limits.matches || Date.now() > until;
            while (waiting.length && !full()) {
                const [folder, label] = waiting.shift();
                for (const entry of await entries(folder).catch(() => [])) {
                    if (full()) break;
                    const place = join(folder, entry.name), name = join(label, entry.name);
                    if (entry.isDirectory()) { if (entry.name !== "node_modules") waiting.push([place, name]); }
                    if (entry.name.toLowerCase().includes(needle)) found.push(name);
                    if (!entry.isFile()) continue;
                    const content = await load(place, limits.searched).catch(() => "");
                    if (!content.toLowerCase().includes(needle)) continue;
                    content.split("\n").forEach((line, index) => {
                        if (found.length < limits.matches && line.toLowerCase().includes(needle)) found.push(`${name}:${index + 1}: ${line.trim().slice(0, limits.line)}`);
                    });
                }
            }
            return (found.join("\n") || "Nothing found.") + (full() ? "\n(Stopped early. Search a smaller folder or longer text.)" : "");
        },
        edit_file: ({ path, old_text: old, new_text: now }) => inTurn(async () => {
            const { real, shown } = await find(path);
            const rule = await ruleFor(real);
            const before = await load(real, limits.searched, true);
            if (before.includes("\r\n")) [old, now] = [old, now].map(part => part.replace(/\r?\n/g, "\r\n"));
            const at = before.indexOf(old);
            if (!old || at < 0) throw new Error("old_text is not in the file. Read the file again and copy the text exactly.");
            if (before.indexOf(old, at + 1) >= 0) throw new Error("old_text is in the file more than once. Include more of the text around it.");
            const after = before.slice(0, at) + now + before.slice(at + old.length);
            if (after === before) throw new Error("That would change nothing.");
            return offer({ path: visible(shown), ...rule, ...changedLines(before, after) }, async () => {
                // The person can take minutes to decide, so check the place again.
                if ((await find(path)).real !== real) throw new Error("The file has moved.");
                await replace(real, before, after);
                return { real, print: fingerprint(after), at, old, now };
            });
        }),
        create_file: ({ path, content }) => inTurn(async () => {
            const { real, shown } = await findNew(path);
            const rule = await ruleFor(real);
            if (content.includes("\0")) throw new Error("Only text files can be created.");
            return offer({ path: visible(shown), created: true, ...rule, ...changedLines("", content) }, async () => {
                const { parent, missing, real: place } = await findNew(path);
                if (place !== real) throw new Error("The folder has moved.");
                const made = [];
                for (const name of missing) { made.unshift(join(made[0] ?? parent, name)); await mkdir(made[0]); }
                const file = await open(real, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o666);
                try { await file.writeFile(content); } finally { await file.close(); }
                return { real, print: fingerprint(content), made };
            });
        }),
    };
    return {
        list,
        async call(name, input) {
            const known = list.find(item => item.name === name);
            if (!known) throw new Error("There is no such tool.");
            const { properties, required } = known.inputSchema;
            for (const key of required) {
                const most = properties[key].maxLength ?? limits.input;
                if (typeof input?.[key] !== "string" || input[key].length > most) throw new Error(`"${key}" must be text of up to ${most} characters.`);
            }
            if (input.start_line !== undefined && !(properties.start_line && Number.isInteger(input.start_line) && input.start_line > 0)) throw new Error('"start_line" must be a line number.');
            try { return await run[name](input); } catch (error) {
                // System errors name the real location.
                throw error.code ? new Error("That could not be opened.") : error;
            }
        },
    };
}
