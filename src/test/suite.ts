// Runs inside VS Code, see runInVsCode.ts. The model is replaced, everything else is real.
import assert from "node:assert/strict";
import * as vscode from "vscode";
import { NotLoggedInError } from "../core/claude";
import { RawTour } from "../core/tour";
import type { Controller, ViewState } from "../controller";

const answer = (): RawTour => ({
    title: "El límite cambia",
    summary: "Sube el límite.",
    steps: [
        {
            title: "Sube el límite",
            hunks: ["H1"],
            focus: { hunk: "H1", from: 20, to: 20 },
            what: "Antes era menor.",
            why: "Parece un mínimo.",
            whySource: "inferred",
            whyQuote: "",
            check: "",
            connections: [],
        },
    ],
    checks: ["Prueba con cero"],
});

type TourState = Extract<ViewState, { screen: "tour" }>;

export async function run(): Promise<void> {
    const extension = vscode.extensions.getExtension<Controller>("david-diiez.elio");
    assert.ok(extension, "extension not found");
    const c = await extension.activate();
    let calls = 0;
    let asked = "";
    c.ask = async (_prompt, options) => (calls++, (asked = options.language), answer());
    // Read through a call so the compiler does not assume it stays the same between lines.
    const now = (): ViewState => c.current;
    const tour = () => {
        assert.equal(c.current.screen, "tour", JSON.stringify(c.current));
        return c.current as TourState;
    };

    const setLanguage = (value: string) =>
        vscode.workspace.getConfiguration("elio").update("language", value, vscode.ConfigurationTarget.Global);
    await setLanguage("en");

    // A tour asked for while the home page is still loading is not covered by it.
    const home = c.goHome();
    await c.explain({ kind: "working" });
    await home;
    tour();

    // Uncommitted work opens the real file, on the changed line.
    await vscode.commands.executeCommand("elio.explain");
    assert.equal(tour().from, "Uncommitted changes");
    let editor = vscode.window.activeTextEditor!;
    assert.equal(editor.document.uri.scheme, "file");
    assert.equal(editor.selection.active.line, 19);

    // The end page, and back.
    await vscode.commands.executeCommand("elio.next");
    await vscode.commands.executeCommand("elio.next");
    assert.equal(tour().index, 1);
    await vscode.commands.executeCommand("elio.previous");
    assert.equal(tour().index, 0);

    // The same change is not asked twice, another level is.
    await c.explain({ kind: "working" });
    assert.equal(calls, 1);
    await c.setLevel("expert");
    assert.equal(calls, 2);
    assert.equal(tour().tour.level, "expert");

    // Changing the language asks for the tour again in that language, and going back is free.
    assert.equal(asked, "en");
    const shows = async (from: string) => {
        for (let i = 0; i < 100; i++) {
            const s = now();
            if (s.screen === "tour" && s.from === from) return;
            await new Promise((r) => setTimeout(r, 50));
        }
        assert.fail(`never showed "${from}": ${JSON.stringify(now())}`);
    };
    await setLanguage("es");
    await shows("Cambios sin commit");
    assert.equal(asked, "es");
    assert.equal(calls, 3);
    await setLanguage("en");
    await shows("Uncommitted changes");
    assert.equal(calls, 3);

    // Editing one of its files warns that the lines may have moved.
    editor = vscode.window.activeTextEditor!;
    await editor.edit((e) => e.insert(new vscode.Position(0, 0), "// nuevo\n"));
    await editor.document.save();
    assert.equal(tour().stale, true);

    // A commit shows the code of that commit, not today's.
    await c.explain({ kind: "commit", sha: "HEAD" });
    editor = vscode.window.activeTextEditor!;
    assert.equal(editor.document.uri.scheme, "elio");
    assert.equal(editor.document.lineAt(19).text, "const limit = 1;");
    await c.compare(tour().tour.steps[0].focus);
    assert.ok(vscode.window.tabGroups.activeTabGroup.activeTab?.input instanceof vscode.TabInputTextDiff);

    // Without a login it says so, and leaving works.
    c.ask = async () => {
        throw new NotLoggedInError();
    };
    await c.regenerate();
    let state = now();
    assert.ok(state.screen === "error" && state.kind === "login");

    // Once the login is done the tour carries on by itself, and a second click does not start another.
    let logged = false;
    let opened = 0;
    c.checkLogin = async () => logged;
    c.openLogin = () => (opened++, vscode.window.createTerminal("login"));
    const login = c.login();
    await new Promise((r) => setTimeout(r, 200));
    state = now();
    assert.ok(state.screen === "error" && state.signingIn);
    await c.login();
    assert.equal(opened, 1);
    logged = true;
    c.ask = async () => answer();
    await login;
    assert.equal(now().screen, "tour");

    // Closing the terminal without logging in says so.
    logged = false;
    c.ask = async () => {
        throw new NotLoggedInError();
    };
    await c.regenerate();
    let terminal: vscode.Terminal | undefined;
    c.openLogin = () => (terminal = vscode.window.createTerminal("login"));
    const failed = c.login();
    await new Promise((r) => setTimeout(r, 500));
    terminal?.dispose();
    await failed;
    state = now();
    assert.ok(state.screen === "error" && !state.signingIn && state.message);
    await c.goHome();
    state = now();
    assert.ok(state.screen === "home" && state.home?.pending === 1);

    // Cancelling keeps the late answer from opening a tour.
    let release = (_: RawTour) => {};
    c.ask = () => new Promise((resolve) => (release = resolve));
    const late = c.regenerate();
    const asking = () => {
        const s = now();
        return s.screen === "loading" && s.stage === "Preparing the tour";
    };
    while (!asking()) await new Promise((r) => setTimeout(r, 20));
    await c.goHome();
    release(answer());
    await late;
    assert.equal(now().screen, "home");
}
