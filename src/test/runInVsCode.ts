// Opens a throwaway VS Code (own profile, no other extensions) and runs suite.ts inside it.
//   CODE_PATH points to another VS Code executable.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const defaults: Partial<Record<NodeJS.Platform, string>> = {
    win32: path.join(process.env.LOCALAPPDATA ?? "", "Programs", "Microsoft VS Code", "Code.exe"),
    darwin: "/Applications/Visual Studio Code.app/Contents/MacOS/Electron",
    linux: "/usr/share/code/code",
};

const temp = mkdtempSync(path.join(os.tmpdir(), "elio-vscode-"));
const repo = path.join(temp, "repo");
mkdirSync(repo);
const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: repo });
const lines = (changed: string) =>
    Array.from({ length: 40 }, (_, i) => (i === 19 ? changed : `const line${i + 1} = ${i + 1};`)).join("\n");
git("init", "-q");
writeFileSync(path.join(repo, "app.ts"), lines("const limit = 0;"));
git("add", ".");
git("commit", "-qm", "Primero");
writeFileSync(path.join(repo, "app.ts"), lines("const limit = 1;"));
git("commit", "-qam", "El limite minimo es uno");
writeFileSync(path.join(repo, "app.ts"), lines("const limit = 2;"));

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(
    process.env.CODE_PATH ?? defaults[process.platform]!,
    [
        repo,
        `--extensionDevelopmentPath=${path.resolve(__dirname, "..", "..")}`,
        `--extensionTestsPath=${path.join(__dirname, "suite.js")}`,
        `--user-data-dir=${path.join(temp, "profile")}`,
        `--extensions-dir=${path.join(temp, "extensions")}`,
        "--disable-workspace-trust",
        "--skip-welcome",
        "--skip-release-notes",
        "--disable-updates",
        "--disable-telemetry",
    ],
    { env, stdio: "inherit" },
);
child.on("exit", (code) => {
    try {
        rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    } catch {
        // Windows may still hold the profile for a moment. It lives in the temp folder anyway.
    }
    console.log(code === 0 ? "VS Code tests: passed" : `VS Code tests: failed (${code})`);
    process.exitCode = code ?? 1;
});
