import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { parseDiff, selectFiles, untrackedFile } from "./diff";
import { ChangeSet, FileDiff, Source, Usage } from "./types";

const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const DAY = 86_400_000;

export function git(repo: string, args: string[]): Promise<string> {
    return new Promise((resolve, reject) => {
        execFile(
            "git",
            ["-c", "core.quotepath=off", ...args],
            { cwd: repo, maxBuffer: 256 * 1024 * 1024, windowsHide: true },
            (err, stdout, stderr) => (err ? reject(new Error(stderr.trim() || err.message)) : resolve(stdout)),
        );
    });
}

export async function findRepo(dir: string): Promise<string> {
    return path.normalize((await git(dir, ["rev-parse", "--show-toplevel"])).trim());
}

const DIFF_ARGS = [
    "diff",
    "--no-color",
    "--no-ext-diff",
    "--no-textconv",
    "--find-renames",
    "-U3",
    "--src-prefix=a/",
    "--dst-prefix=b/",
];

// Rejects anything git could read as an option.
async function resolveCommit(repo: string, ref: string): Promise<string> {
    return (await git(repo, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`])).trim();
}

async function untracked(repo: string): Promise<FileDiff[]> {
    const names = (await git(repo, ["ls-files", "--others", "--exclude-standard", "-z"])).split("\0").filter(Boolean);
    const files: FileDiff[] = [];
    for (const name of names) {
        const full = path.join(repo, name);
        const stat = await fs.lstat(full).catch(() => null);
        if (!stat?.isFile()) continue;
        const content = stat.size > 1_000_000 ? null : await fs.readFile(full);
        if (!content || content.subarray(0, 8000).includes(0)) {
            files.push({ path: name, oldPath: name, status: "added", binary: true, hunks: [] });
        } else files.push(untrackedFile(name, content.toString("utf8")));
    }
    return files;
}

export async function loadChangeSet(repo: string, source: Source): Promise<ChangeSet> {
    let oldRev: string;
    let newRev: string | null = null;
    let commitMessage = "";
    let since = Date.now() - 3 * DAY;
    let until = Date.now();

    if (source.kind === "working") {
        oldRev = await resolveCommit(repo, "HEAD").catch(() => EMPTY_TREE);
    } else if (source.kind === "commit") {
        newRev = await resolveCommit(repo, source.sha);
        oldRev = await resolveCommit(repo, `${newRev}^`).catch(() => EMPTY_TREE);
        commitMessage = (await git(repo, ["show", "-s", "--format=%B", newRev])).trim();
        until = Number(await git(repo, ["show", "-s", "--format=%ct", newRev])) * 1000;
        since = until - 3 * DAY;
    } else {
        newRev = await resolveCommit(repo, "HEAD");
        oldRev = (await git(repo, ["merge-base", await resolveCommit(repo, source.base), newRev])).trim();
        commitMessage = (await git(repo, ["log", "--reverse", "--format=%B", `${oldRev}..${newRev}`])).trim().slice(0, 12_000);
        const first = (await git(repo, ["log", "--reverse", "--format=%ct", `${oldRev}..${newRev}`])).split("\n")[0];
        if (first) since = Number(first) * 1000 - 3 * DAY;
    }

    const all = parseDiff(await git(repo, [...DIFF_ARGS, oldRev, ...(newRev ? [newRev] : []), "--"]));
    if (source.kind === "working") all.push(...(await untracked(repo)));
    return { repo, source, oldRev, newRev, ...selectFiles(all), commitMessage, since, until };
}

export async function readAt(repo: string, rev: string, file: string): Promise<string> {
    return git(repo, ["show", `${rev}:${file}`]);
}

export interface CommitInfo {
    sha: string;
    subject: string;
    /** Epoch ms. */
    at: number;
    author: string;
}

export async function recentCommits(repo: string, count = 40): Promise<CommitInfo[]> {
    const out = await git(repo, ["log", `-${count}`, "--format=%h%x1f%s%x1f%ct%x1f%an"]);
    return out
        .split("\n")
        .filter(Boolean)
        .map((row) => {
            const [sha, subject, at, author] = row.split("\x1f");
            return { sha, subject, at: Number(at) * 1000, author };
        });
}

const DECLARATION = /\b(?:function\*?|class|interface|type|enum|const|let|def|fn|struct|trait|func)\s+([A-Za-z_$][\w$]{4,})/g;

/** Finds where the things declared or touched by the change are used in the rest of the project. */
export async function findUsages(change: ChangeSet, maxNames = 12, perName = 6): Promise<Usage[]> {
    const names = new Map<string, number>();
    for (const f of change.files) {
        for (const h of f.hunks) {
            for (const l of h.lines) {
                // Only what other files can reach: exported or declared at the top level.
                const exported = /\bexport\b|\bpub\b/.test(l.text);
                if (!exported && (l.type === "ctx" || /^\s/.test(l.text))) continue;
                const weight = exported ? 5 : 1;
                for (const m of l.text.matchAll(DECLARATION)) names.set(m[1], (names.get(m[1]) ?? 0) + weight);
            }
        }
    }
    const top = [...names]
        .sort((a, b) => b[1] - a[1])
        .slice(0, maxNames)
        .map(([name]) => name);
    const touched = new Set<string>();
    for (const f of change.files)
        for (const h of f.hunks) for (const l of h.lines) if (l.newLine) touched.add(`${f.path}:${l.newLine}`);

    const found = await Promise.all(
        top.map(async (name) => {
            const args = ["grep", "-n", "-w", "-F", "-I", "-z", "-e", name, ...(change.newRev ? [change.newRev] : []), "--"];
            // git grep exits with 1 when nothing matches.
            const out = await git(change.repo, args).catch(() => "");
            const usages: Usage[] = [];
            for (const row of out.split("\n")) {
                const [where, line, text] = row.split("\0");
                if (text === undefined) continue;
                const file = change.newRev ? where.slice(change.newRev.length + 1) : where;
                if (touched.has(`${file}:${line}`) || /\.(md|json|lock)$|^\.[^/]+\//.test(file)) continue;
                usages.push({ name, path: file, line: Number(line), text: text.trim().slice(0, 160) });
                if (usages.length === perName) break;
            }
            return usages;
        }),
    );
    return found.flat();
}
