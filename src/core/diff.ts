import { DiffLine, FileDiff, Hunk, OmittedFile, Place } from "./types";

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

function unquote(path: string): string {
    if (!path.startsWith('"')) return path.replace(/\t$/, "");
    return path
        .slice(1, path.lastIndexOf('"'))
        .replace(/\\(["\\])/g, "$1")
        .replace(/\\t/g, "\t");
}

function stripPrefix(raw: string): string | null {
    const path = unquote(raw);
    return path === "/dev/null" ? null : path.slice(2);
}

/**
 * Parses `git diff` output. Hunk bodies are read by the line counts of their header and not by
 * prefix, because a removed line such as "-- note" looks exactly like a "--- file" header.
 */
export function parseDiff(text: string): FileDiff[] {
    const rows = text.split("\n");
    const files: FileDiff[] = [];
    let file: FileDiff | null = null;

    for (let i = 0; i < rows.length; i++) {
        const row = rows[i].replace(/\r$/, "");
        if (row.startsWith("diff --git ")) {
            // Only a fallback (renames without edits, binaries): the ---/+++ and rename lines win.
            const same = /^diff --git a\/(.+) b\/\1$/.exec(row);
            const path = same ? same[1] : "";
            file = { path, oldPath: path, status: "modified", binary: false, hunks: [] };
            files.push(file);
            continue;
        }
        if (!file) continue;
        if (row.startsWith("new file mode")) file.status = "added";
        else if (row.startsWith("deleted file mode")) file.status = "deleted";
        else if (row.startsWith("rename from ")) {
            file.status = "renamed";
            file.oldPath = unquote(row.slice(12));
        } else if (row.startsWith("rename to ")) file.path = unquote(row.slice(10));
        else if (row.startsWith("Binary files ")) file.binary = true;
        else if (row.startsWith("--- ")) file.oldPath = stripPrefix(row.slice(4)) ?? file.oldPath;
        else if (row.startsWith("+++ ")) file.path = stripPrefix(row.slice(4)) ?? file.oldPath;
        else {
            const header = HUNK_HEADER.exec(row);
            if (!header) continue;
            let oldLine = Number(header[1]);
            let newLine = Number(header[3]);
            let oldLeft = Number(header[2] ?? 1);
            let newLeft = Number(header[4] ?? 1);
            const lines: DiffLine[] = [];
            while ((oldLeft > 0 || newLeft > 0) && i + 1 < rows.length) {
                const body = rows[++i].replace(/\r$/, "");
                const content = body.slice(1);
                if (body.startsWith("+")) {
                    lines.push({ type: "add", text: content, oldLine: null, newLine: newLine++ });
                    newLeft--;
                } else if (body.startsWith("-")) {
                    lines.push({ type: "del", text: content, oldLine: oldLine++, newLine: null });
                    oldLeft--;
                } else if (!body.startsWith("\\")) {
                    lines.push({ type: "ctx", text: content, oldLine: oldLine++, newLine: newLine++ });
                    oldLeft--;
                    newLeft--;
                }
            }
            file.hunks.push({ id: "", path: file.path, lines });
        }
    }
    for (const f of files) for (const h of f.hunks) h.path = f.path;
    return files;
}

/** Builds the diff of a file git does not track yet, where every line is new. */
export function untrackedFile(path: string, content: string): FileDiff {
    const rows = content.split(/\r?\n/);
    if (rows[rows.length - 1] === "") rows.pop();
    const lines: DiffLine[] = rows.map((text, i) => ({ type: "add", text, oldLine: null, newLine: i + 1 }));
    return { path, oldPath: path, status: "added", binary: false, hunks: lines.length ? [{ id: "", path, lines }] : [] };
}

/** The lines a hunk really changes. A hunk that only deletes is located on the old side. */
export function placeOf(hunk: Hunk): Place {
    const added = hunk.lines.filter((l) => l.type === "add").map((l) => l.newLine!);
    if (added.length) return { path: hunk.path, side: "new", from: added[0], to: added[added.length - 1] };
    const removed = hunk.lines.filter((l) => l.type === "del").map((l) => l.oldLine!);
    return { path: hunk.path, side: "old", from: removed[0] ?? 1, to: removed[removed.length - 1] ?? 1 };
}

const SECRET =
    /(^|\/)(\.env(\.(?!example$|sample$|template$)[^/]*)?|[^/]*\.(pem|key|p12|pfx|jks|keystore)|\.npmrc|\.netrc|id_(rsa|ed25519|ecdsa)|credentials[^/]*\.json|service-?account[^/]*\.json|[^/]*\.tfvars)$/i;
const GENERATED =
    /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|Gemfile\.lock|poetry\.lock|composer\.lock|go\.sum|Podfile\.lock|\.terraform\.lock\.hcl)$|\.(min\.(js|css)|map|snap)$|(^|\/)(dist|node_modules|\.next)\//i;

export const MAX_HUNK_LINES = 260;
export const MAX_DIFF_CHARS = 180_000;

function priority(path: string): number {
    if (/\.(md|mdx|txt)$/i.test(path)) return 2;
    if (/(^|\/)(tests?|__tests__|e2e)\/|\.(test|spec)\./i.test(path)) return 1;
    return 0;
}

function size(file: FileDiff): number {
    let total = file.path.length + 40;
    for (const h of file.hunks) for (const l of h.lines.slice(0, MAX_HUNK_LINES)) total += l.text.length + 10;
    return total;
}

/**
 * Splits the change into what is explained and what is left out, and numbers the hunks.
 * When it does not all fit, code goes in before tests, and tests before documents.
 */
export function selectFiles(all: FileDiff[], maxChars = MAX_DIFF_CHARS): { files: FileDiff[]; omitted: OmittedFile[] } {
    const omitted: OmittedFile[] = [];
    const candidates: FileDiff[] = [];
    for (const f of all) {
        if (SECRET.test(f.path) || SECRET.test(f.oldPath)) omitted.push({ path: f.path, reason: "secret" });
        else if (GENERATED.test(f.path)) omitted.push({ path: f.path, reason: "generated" });
        else if (f.binary) omitted.push({ path: f.path, reason: "binary" });
        else if (!f.hunks.length) omitted.push({ path: f.path, reason: "no-content" });
        else candidates.push(f);
    }
    const kept = new Set<FileDiff>();
    let used = 0;
    for (const f of [...candidates].sort((a, b) => priority(a.path) - priority(b.path) || size(a) - size(b))) {
        const cost = size(f);
        if (used + cost > maxChars) omitted.push({ path: f.path, reason: "too-big" });
        else {
            used += cost;
            kept.add(f);
        }
    }
    const files = candidates.filter((f) => kept.has(f));
    let n = 0;
    for (const f of files) for (const h of f.hunks) h.id = `H${++n}`;
    return { files, omitted };
}
