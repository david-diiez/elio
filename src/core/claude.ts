import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { systemPrompt, TOUR_SCHEMA } from "./prompt";
import { ElioError, TEXT } from "./text";
import { RawTour } from "./tour";
import { Language } from "./types";

export class NotLoggedInError extends ElioError {
    constructor() {
        super("notLoggedIn");
    }
}
export class ClaudeMissingError extends ElioError {}
export class CancelledError extends ElioError {
    constructor() {
        super("cancelled");
    }
}

const TIMEOUT_MS = 8 * 60_000;

export function locateClaude(configured: string): string {
    if (configured) {
        if (existsSync(configured)) return configured;
        throw new ClaudeMissingError("claudePathMissing", { path: configured });
    }
    const exe = process.platform === "win32" ? "claude.exe" : "claude";
    const dirs = [
        ...(process.env.PATH ?? "").split(path.delimiter),
        path.join(os.homedir(), ".local", "bin"),
        "/opt/homebrew/bin",
        "/usr/local/bin",
    ];
    const found = dirs
        .filter(Boolean)
        .map((d) => path.join(d, exe))
        .find((p) => existsSync(p));
    if (!found) throw new ClaudeMissingError("claudeMissing");
    return found;
}

// When VS Code was opened from a Claude session, these would make the child ignore the user's login.
function cleanEnv(): NodeJS.ProcessEnv {
    const env = { ...process.env };
    for (const key of ["CLAUDECODE", "CLAUDE_CODE_SIMPLE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_CHILD_SESSION"])
        delete env[key];
    return env;
}

export function isLoggedIn(claudePath: string): Promise<boolean> {
    return new Promise((resolve) => {
        execFile(
            locateClaude(claudePath),
            ["auth", "status"],
            { env: cleanEnv(), windowsHide: true, timeout: 20_000 },
            (_err, stdout) => {
                // It exits with an error code when there is no session, but still prints the status.
                try {
                    resolve(JSON.parse(stdout).loggedIn === true);
                } catch {
                    resolve(false);
                }
            },
        );
    });
}

export function parseResponse(stdout: string): RawTour {
    let res: { is_error?: boolean; result?: string; structured_output?: RawTour; subtype?: string };
    try {
        res = JSON.parse(stdout);
    } catch {
        throw new ElioError("unreadable", { text: stdout.trim().slice(0, 300) || "-" });
    }
    if (res.is_error || !res.structured_output) {
        const text = res.result || res.subtype || TEXT.en.errors.empty;
        if (/not logged in|\/login|invalid api key|oauth token/i.test(text)) throw new NotLoggedInError();
        throw new ElioError("failed", { text: text.slice(0, 300) });
    }
    return res.structured_output;
}

/** Asks Claude for the tour. It gets no tools and runs in an empty folder, so it only sees the prompt. */
export function askClaude(
    prompt: string,
    options: { claudePath: string; model: string; language: Language; signal?: AbortSignal },
): Promise<RawTour> {
    const cwd = path.join(os.tmpdir(), "elio");
    mkdirSync(cwd, { recursive: true });
    const args = [
        "-p",
        "--model",
        options.model,
        "--tools",
        "",
        "--setting-sources",
        "",
        "--strict-mcp-config",
        "--disable-slash-commands",
        "--no-session-persistence",
        "--output-format",
        "json",
        "--system-prompt",
        systemPrompt(options.language),
        "--json-schema",
        JSON.stringify(TOUR_SCHEMA),
    ];
    return new Promise((resolve, reject) => {
        const child = spawn(locateClaude(options.claudePath), args, { cwd, env: cleanEnv(), windowsHide: true });
        let stdout = "";
        let stderr = "";
        const timer = setTimeout(() => {
            child.kill();
            reject(new ElioError("timeout"));
        }, TIMEOUT_MS);
        const cancel = () => {
            child.kill();
            reject(new CancelledError());
        };
        if (options.signal?.aborted) cancel();
        options.signal?.addEventListener("abort", cancel, { once: true });
        child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
        child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
        child.on("error", reject);
        // Writing after the child died raises EPIPE here; the close handler reports the real cause.
        child.stdin.on("error", () => undefined);
        child.on("close", () => {
            clearTimeout(timer);
            options.signal?.removeEventListener("abort", cancel);
            try {
                resolve(parseResponse(stdout || stderr));
            } catch (err) {
                reject(err);
            }
        });
        child.stdin.end(prompt);
    });
}
