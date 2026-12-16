import { createReadStream, promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createInterface } from "node:readline";
import { ChangeSet } from "./types";

const MAX_FILES = 10;
const MAX_FILE_BYTES = 60 * 1024 * 1024;
const MAX_MESSAGE = 1200;
const MAX_TOTAL = 7000;
const EDIT_TOOLS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);
// Edits are often made with a script or handed to a subagent, so what these are told counts too.
const INDIRECT_TOOLS = new Set(["Bash", "PowerShell", "Agent", "Task"]);

interface Block {
    type?: string;
    text?: string;
    name?: string;
    input?: Record<string, unknown>;
}

interface Entry {
    type?: string;
    timestamp?: string;
    isMeta?: boolean;
    isSidechain?: boolean;
    isCompactSummary?: boolean;
    message?: { content?: string | Block[] };
}

export function transcriptDir(repo: string, home = os.homedir()): string {
    return path.join(home, ".claude", "projects", path.resolve(repo).replace(/[^a-zA-Z0-9]/g, "-"));
}

function messageText(entry: Entry): string {
    const content = entry.message?.content;
    const raw =
        typeof content === "string"
            ? content
            : (content ?? [])
                  .filter((b) => b.type === "text")
                  .map((b) => b.text ?? "")
                  .join("\n");
    return raw
        .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "")
        .replace(/<\/?pasted_content[^>]*>/g, "")
        .trim();
}

/** How a file is recognised in a command: its name if it is distinctive, else with its folder. */
export function fileMarks(files: string[]): string[] {
    return files.map((f) => {
        const parts = f.toLowerCase().split("/");
        const name = parts[parts.length - 1];
        return name.length >= 12 ? name : parts.slice(-2).join("/");
    });
}

interface Message {
    at: number;
    text: string;
    files: Set<string>;
    edited: boolean;
}

const told = (block: Block) =>
    JSON.stringify(block.input ?? "")
        .replace(/\\+/g, "/")
        .toLowerCase();

/** Letters and digits only, so quoting and escaping in a shell command do not matter. */
const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * Recovers what the person asked for when the change was written: the messages that came right before
 * Claude Code worked on one of the changed files. Returns an empty string when there is no conversation.
 */
export async function findConversation(change: ChangeSet, home?: string): Promise<string> {
    const dir = transcriptDir(change.repo, home);
    const names = (await fs.readdir(dir).catch(() => [] as string[])).filter((n) => n.endsWith(".jsonl"));
    const stats = await Promise.all(
        names.map(async (n) => ({ file: path.join(dir, n), stat: await fs.stat(path.join(dir, n)) })),
    );
    const recent = stats
        .filter(
            ({ stat }) =>
                stat.mtimeMs >= change.since && stat.birthtimeMs <= change.until + 60_000 && stat.size <= MAX_FILE_BYTES,
        )
        .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs)
        .slice(0, MAX_FILES);

    const marks = [...new Set(fileMarks(change.files.map((f) => f.path)))];
    const subject = bare(change.source.kind === "commit" ? change.commitMessage.split("\n")[0] : "").slice(0, 60);
    const seen: Message[] = [];
    const committed: Message[] = [];

    for (const { file } of recent) {
        let last: Message[] = [];
        const lines = createInterface({ input: createReadStream(file, "utf8"), crlfDelay: Infinity });
        for await (const line of lines) {
            // Cheap filter first: most of a transcript is tool output that is never needed here.
            const isUser = line.includes('"type":"user"') && !line.includes('"tool_result"');
            if (!isUser && !line.includes('"type":"tool_use"')) continue;
            let entry: Entry;
            try {
                entry = JSON.parse(line);
            } catch {
                continue;
            }
            const at = Date.parse(entry.timestamp ?? "");
            if (entry.isMeta || entry.isSidechain || !(at >= change.since && at <= change.until + 60_000)) continue;
            if (entry.type === "user") {
                const text = messageText(entry);
                // Skips commands and app events (they start with a tag) and the summaries of long sessions.
                if (!text || text.startsWith("<") || entry.isCompactSummary || text.startsWith("This session is being continued"))
                    continue;
                const message = { at, text: text.slice(0, MAX_MESSAGE), files: new Set<string>(), edited: false };
                seen.push(message);
                last = [...last.slice(-2), message];
            } else if (entry.type === "assistant" && Array.isArray(entry.message?.content)) {
                for (const block of entry.message.content) {
                    if (block.type !== "tool_use") continue;
                    const direct = EDIT_TOOLS.has(block.name ?? "");
                    if (!direct && !INDIRECT_TOOLS.has(block.name ?? "")) continue;
                    const target = direct ? { input: { path: block.input?.file_path ?? block.input?.notebook_path } } : block;
                    const text = told(target);
                    if (subject.length >= 12 && text.includes("commit") && bare(text).includes(subject)) committed.push(...last);
                    const hits = marks.filter((m) => text.includes(m));
                    for (const m of last.slice(-2)) {
                        hits.forEach((h) => m.files.add(h));
                        m.edited ||= direct && hits.length > 0;
                    }
                }
            }
        }
    }

    // The session that made the commit is the sure source. Without it, a message only counts if it led to
    // work on a real share of the files: mentioning one of them in passing is not enough.
    const enough = marks.length === 1 ? 1 : Math.max(2, Math.ceil(marks.length * 0.2));
    const related = committed.length ? committed : seen.filter((m) => m.files.size >= enough || (m.edited && marks.length <= 5));
    let total = 0;
    return [...new Set(related)]
        .sort((x, y) => y.files.size - x.files.size || y.at - x.at)
        .filter((m) => (total += m.text.length) <= MAX_TOTAL)
        .sort((x, y) => x.at - y.at)
        .map((m) => `- ${m.text}`)
        .join("\n");
}
