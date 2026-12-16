import * as vscode from "vscode";
import { Controller } from "./controller";
import { RevisionProvider } from "./editor";
import { TutorView } from "./view";

export function activate(context: vscode.ExtensionContext): Controller {
    const controller = new Controller(context);
    context.subscriptions.push(
        controller,
        RevisionProvider.register(),
        vscode.window.registerWebviewViewProvider(TutorView.id, new TutorView(context.extensionUri, controller), {
            webviewOptions: { retainContextWhenHidden: true },
        }),
        vscode.commands.registerCommand("elio.explain", async () => {
            await vscode.commands.executeCommand(`${TutorView.id}.focus`);
            await controller.explain({ kind: "working" });
        }),
        vscode.commands.registerCommand("elio.next", () => controller.next()),
        vscode.commands.registerCommand("elio.previous", () => controller.previous()),
        vscode.commands.registerCommand("elio.close", () => controller.goHome()),
    );
    return controller;
}
