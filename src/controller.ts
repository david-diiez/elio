import { promises as fs } from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { askClaude, CancelledError, ClaudeMissingError, isLoggedIn, locateClaude, NotLoggedInError } from "./core/claude";
import { prepare, tourKey } from "./core/explain";
import { CommitInfo, findRepo, git, loadChangeSet, recentCommits } from "./core/git";
import { ElioError, fill, pickLanguage, Text, TEXT } from "./core/text";
import { ChangeSet, Language, Level, Place, Source, Tour } from "./core/types";
import { Spotlight } from "./editor";

export interface Home {
    repoName: string;
    pending: number;
    lastCommit: CommitInfo | null;
    branch: string;
    base: string | null;
}

export type ViewState =
    | { screen: "home"; level: Level; home: Home | null; notice?: string }
    | { screen: "loading"; stage: string; startedAt: number }
    // signingIn: the login terminal is open and the panel is waiting for it.
    | { screen: "error"; kind: "login" | "missing" | "other"; message: string; signingIn?: boolean }
    // index === tour.steps.length is the closing page.
    | { screen: "tour"; tour: Tour; index: number; from: string; stale: boolean };

const LEVEL_KEY = "level";

function ago(at: number, language: Language): string {
    const minutes = Math.round((at - Date.now()) / 60_000);
    const format = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
    if (minutes > -60) return format.format(minutes, "minute");
    if (minutes > -60 * 24) return format.format(Math.round(minutes / 60), "hour");
    return format.format(Math.round(minutes / 60 / 24), "day");
}

export class Controller implements vscode.Disposable {
    private state: ViewState;
    private readonly changed = new vscode.EventEmitter<ViewState>();
    readonly onDidChange = this.changed.event;
    readonly spotlight = new Spotlight();
    private change: ChangeSet | null = null;
    private running: AbortController | null = null;
    private lastSource: Source = { kind: "working" };
    /** Replaced in tests, which must not call the real model. */
    ask = askClaude;
    checkLogin = isLoggedIn;
    private loginTerminal: vscode.Terminal | null = null;

    constructor(private readonly context: vscode.ExtensionContext) {
        this.state = { screen: "home", level: this.level, home: null };
        context.subscriptions.push(
            vscode.workspace.onDidSaveTextDocument((doc) => this.markStale(doc)),
            vscode.workspace.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration("elio.language")) void this.changeLanguage();
            }),
            this.changed,
            this.spotlight,
        );
    }

    get current(): ViewState {
        return this.state;
    }

    get language(): Language {
        return pickLanguage(vscode.workspace.getConfiguration("elio").get("language", "auto"), vscode.env.language);
    }

    private get text(): Text["host"] {
        return TEXT[this.language].host;
    }

    private get level(): Level {
        return this.context.globalState.get<Level>(LEVEL_KEY, "newcomer");
    }

    private set(state: ViewState): void {
        this.state = state;
        void vscode.commands.executeCommand("setContext", "elio.touring", state.screen === "tour");
        this.changed.fire(state);
    }

    private async repo(): Promise<string | null> {
        const active = vscode.window.activeTextEditor?.document.uri;
        const folder = (active && vscode.workspace.getWorkspaceFolder(active)) ?? vscode.workspace.workspaceFolders?.[0];
        return folder?.uri.scheme === "file" ? findRepo(folder.uri.fsPath).catch(() => null) : null;
    }

    async goHome(notice?: string): Promise<void> {
        this.running?.abort();
        const run = (this.running = new AbortController());
        this.spotlight.clear();
        const home = await this.describeRepo();
        // A tour asked for in the meantime wins, the home page must not cover it.
        if (!run.signal.aborted) this.set({ screen: "home", level: this.level, home, notice });
    }

    private async describeRepo(): Promise<Home | null> {
        const repo = await this.repo();
        if (!repo) return null;
        const [status, commits, branch] = await Promise.all([
            git(repo, ["status", "--porcelain", "--untracked-files=all"]),
            recentCommits(repo, 1).catch(() => []),
            git(repo, ["branch", "--show-current"]),
        ]);
        const name = branch.trim();
        let base: string | null = null;
        for (const candidate of name && name !== "main" && name !== "master" ? ["main", "master"] : []) {
            if (await git(repo, ["rev-parse", "--verify", "--quiet", candidate]).catch(() => "")) {
                base = candidate;
                break;
            }
        }
        const pending = status.split("\n").filter(Boolean).length;
        return { repoName: path.basename(repo), pending, lastCommit: commits[0] ?? null, branch: name, base };
    }

    async setLevel(level: Level): Promise<void> {
        await this.context.globalState.update(LEVEL_KEY, level);
        if (this.state.screen === "tour") await this.explain(this.lastSource);
        else if (this.state.screen === "home") this.set({ ...this.state, level });
    }

    private async changeLanguage(): Promise<void> {
        if (this.state.screen === "tour" || this.state.screen === "loading") await this.explain(this.lastSource);
        else if (this.state.screen === "home") await this.goHome();
        else this.set(this.state);
    }

    async pickCommit(): Promise<void> {
        const repo = await this.repo();
        if (!repo) return;
        const items = recentCommits(repo).then((list) =>
            list.map((c) => ({
                label: c.subject,
                description: `${c.sha}, ${ago(c.at, this.language)}`,
                detail: c.author,
                sha: c.sha,
            })),
        );
        const picked = await vscode.window.showQuickPick(items, {
            placeHolder: this.text.pickCommit,
            matchOnDescription: true,
            matchOnDetail: true,
        });
        if (picked) await this.explain({ kind: "commit", sha: picked.sha });
    }

    async explain(source: Source, fresh = false): Promise<void> {
        this.running?.abort();
        const run = (this.running = new AbortController());
        const startedAt = Date.now();
        this.lastSource = source;
        this.spotlight.clear();
        this.set({ screen: "loading", stage: this.text.reading, startedAt });
        try {
            const repo = await this.repo();
            if (!repo) throw new Error(this.text.noRepo);
            const change = await loadChangeSet(repo, source);
            if (run.signal.aborted) return;
            if (!change.files.length) {
                await this.goHome(change.omitted.length ? this.text.onlyOmitted : this.text.nothing);
                return;
            }
            const config = vscode.workspace.getConfiguration("elio");
            const model = config.get("model", "claude-sonnet-5-5");
            const useConversation = config.get("useConversation", true);
            const level = this.level;
            const language = this.language;
            const key = tourKey(change, level, language, model, useConversation);
            let tour = fresh ? null : await this.readCache(key);
            if (!tour) {
                const prepared = await prepare(change, level, useConversation);
                if (run.signal.aborted) return;
                this.set({ screen: "loading", stage: this.text.preparing, startedAt });
                const claudePath = config.get("claudePath", "");
                const options = { claudePath, model, language, signal: run.signal };
                tour = prepared.finish(await this.ask(prepared.prompt, options));
                await this.writeCache(key, tour);
            }
            if (run.signal.aborted) return;
            this.change = change;
            this.set({ screen: "tour", tour, index: 0, from: this.describeSource(change), stale: false });
            await this.light();
        } catch (err) {
            if (err instanceof CancelledError || run.signal.aborted) return;
            const kind = err instanceof NotLoggedInError ? "login" : err instanceof ClaudeMissingError ? "missing" : "other";
            const message = err instanceof ElioError ? err.in(this.language) : err instanceof Error ? err.message : String(err);
            this.set({ screen: "error", kind, message: kind === "login" ? "" : message });
        }
    }

    retry(): Promise<void> {
        return this.explain(this.lastSource);
    }

    regenerate(): Promise<void> {
        return this.explain(this.lastSource, true);
    }

    private describeSource(change: ChangeSet): string {
        if (change.source.kind === "working") return this.text.fromWorking;
        if (change.source.kind === "commit") return fill(this.text.fromCommit, { sha: change.newRev!.slice(0, 9) });
        return fill(this.text.fromBranch, { base: change.source.base });
    }

    async go(index: number): Promise<void> {
        if (this.state.screen !== "tour") return;
        this.set({ ...this.state, index: Math.max(0, Math.min(index, this.state.tour.steps.length)) });
        await this.light();
    }

    next(): Promise<void> {
        return this.go(this.state.screen === "tour" ? this.state.index + 1 : 0);
    }

    previous(): Promise<void> {
        return this.go(this.state.screen === "tour" ? this.state.index - 1 : 0);
    }

    private async light(): Promise<void> {
        if (this.state.screen !== "tour") return;
        const step = this.state.tour.steps[this.state.index];
        if (step) await this.open(step.focus);
        else this.spotlight.clear();
    }

    async open(place: Place): Promise<void> {
        if (!this.change) return;
        try {
            await this.spotlight.show(this.change, place);
        } catch {
            void vscode.window.showWarningMessage(fill(this.text.cannotOpen, { path: place.path }));
        }
    }

    async compare(place: Place): Promise<void> {
        const title = fill(this.text.compare, { file: path.posix.basename(place.path) });
        if (this.change) await this.spotlight.compare(this.change, place, title);
    }

    /** Opens the login and carries on with the explanation by itself once there is a session. */
    async login(): Promise<void> {
        if (this.loginTerminal) {
            // A second login would cancel the one already waiting in the browser.
            this.loginTerminal.show();
            return;
        }
        const claudePath = vscode.workspace.getConfiguration("elio").get("claudePath", "");
        if (await this.checkLogin(claudePath)) return this.retry();

        const terminal = this.openLogin(claudePath);
        this.loginTerminal = terminal;
        const waiting = () => this.state.screen === "error" && this.state.kind === "login";
        this.set({ screen: "error", kind: "login", message: "", signingIn: true });
        try {
            let open = true;
            while (open && waiting()) {
                await new Promise((resolve) => setTimeout(resolve, 2000));
                // Read before asking: the terminal closes by itself right after a good login.
                open = vscode.window.terminals.includes(terminal) && terminal.exitStatus === undefined;
                if (await this.checkLogin(claudePath)) {
                    if (waiting()) await this.retry();
                    return;
                }
            }
            if (waiting()) this.set({ screen: "error", kind: "login", message: this.text.loginUnfinished });
        } finally {
            this.loginTerminal = null;
        }
    }

    openLogin(claudePath: string): vscode.Terminal {
        const terminal = vscode.window.createTerminal({
            name: this.text.loginTerminal,
            shellPath: locateClaude(claudePath),
            shellArgs: ["auth", "login"],
        });
        terminal.show();
        return terminal;
    }

    // Line numbers of uncommitted work stop matching as soon as one of its files is edited.
    private markStale(doc: vscode.TextDocument): void {
        if (this.state.screen !== "tour" || this.state.stale || this.change?.source.kind !== "working") return;
        const file = path.relative(this.change.repo, doc.uri.fsPath).replace(/\\/g, "/");
        if (this.change.files.some((f) => f.path === file)) this.set({ ...this.state, stale: true });
    }

    private cacheFile(key: string): string {
        return path.join(this.context.globalStorageUri.fsPath, "tours", `${key}.json`);
    }

    private async readCache(key: string): Promise<Tour | null> {
        try {
            return JSON.parse(await fs.readFile(this.cacheFile(key), "utf8")) as Tour;
        } catch {
            return null;
        }
    }

    private async writeCache(key: string, tour: Tour): Promise<void> {
        await fs.mkdir(path.dirname(this.cacheFile(key)), { recursive: true });
        await fs.writeFile(this.cacheFile(key), JSON.stringify(tour));
    }

    dispose(): void {
        this.running?.abort();
    }
}
