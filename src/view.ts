import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { Controller, ViewState } from "./controller";
import { TEXT } from "./core/text";
import { Level, Place, Source } from "./core/types";

type Message =
    | { type: "ready" | "pickCommit" | "next" | "previous" | "home" | "retry" | "regenerate" | "login" | "settings" }
    | { type: "explain"; source: Source }
    | { type: "level"; level: Level }
    | { type: "go"; index: number }
    | { type: "open" | "compare"; place: Place };

export class TutorView implements vscode.WebviewViewProvider {
    static readonly id = "elio.view";

    constructor(
        private readonly extensionUri: vscode.Uri,
        private readonly controller: Controller,
    ) {}

    resolveWebviewView(view: vscode.WebviewView): void {
        const media = vscode.Uri.joinPath(this.extensionUri, "media");
        view.webview.options = { enableScripts: true, localResourceRoots: [media] };
        const listener = this.controller.onDidChange((state) => void this.post(view.webview, state));
        view.onDidDispose(() => listener.dispose());
        view.webview.onDidReceiveMessage((m: Message) => this.handle(m, view.webview));

        const nonce = randomBytes(16).toString("hex");
        const file = (name: string) => view.webview.asWebviewUri(vscode.Uri.joinPath(media, name));
        view.webview.html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${view.webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${file("main.css")}">
</head>
<body><main id="app"></main><script nonce="${nonce}" src="${file("main.js")}"></script></body>
</html>`;
    }

    /** The panel has no texts of its own: they travel with every state. */
    private post(webview: vscode.Webview, state: ViewState): Thenable<boolean> {
        const language = this.controller.language;
        return webview.postMessage({ state, language, text: TEXT[language].panel });
    }

    private async handle(m: Message, webview: vscode.Webview): Promise<void> {
        const c = this.controller;
        switch (m.type) {
            case "ready":
                // Coming back to the panel keeps the tour where it was.
                if (c.current.screen === "home") await c.goHome();
                else await this.post(webview, c.current);
                return;
            case "explain":
                return c.explain(m.source);
            case "pickCommit":
                return c.pickCommit();
            case "level":
                return c.setLevel(m.level);
            case "go":
                return c.go(m.index);
            case "next":
                return c.next();
            case "previous":
                return c.previous();
            case "open":
                return c.open(m.place);
            case "compare":
                return c.compare(m.place);
            case "home":
                return c.goHome();
            case "retry":
                return c.retry();
            case "regenerate":
                return c.regenerate();
            case "login":
                return c.login();
            case "settings":
                await vscode.commands.executeCommand("workbench.action.openSettings", "elio");
                return;
        }
    }
}
