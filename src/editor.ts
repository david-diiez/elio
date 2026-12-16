import * as path from "node:path";
import * as vscode from "vscode";
import { readAt } from "./core/git";
import { ChangeSet, Place } from "./core/types";

const SCHEME = "elio";

/** Serves files as they were at a revision, so a tour of an old commit shows the code of that commit. */
export class RevisionProvider implements vscode.TextDocumentContentProvider {
    static register(): vscode.Disposable {
        return vscode.workspace.registerTextDocumentContentProvider(SCHEME, new RevisionProvider());
    }

    static uri(repo: string, rev: string, file: string): vscode.Uri {
        return vscode.Uri.from({ scheme: SCHEME, path: `/${file}`, query: JSON.stringify({ repo, rev }) });
    }

    async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
        const { repo, rev } = JSON.parse(uri.query);
        // The file may not exist on that side (new or deleted files).
        return readAt(repo, rev, uri.path.slice(1)).catch(() => "");
    }
}

/** Opens the spots of a tour and puts the light on them. */
export class Spotlight implements vscode.Disposable {
    private readonly lit = vscode.window.createTextEditorDecorationType({
        isWholeLine: true,
        backgroundColor: new vscode.ThemeColor("diffEditor.insertedLineBackground"),
        overviewRulerColor: new vscode.ThemeColor("diffEditorOverview.insertedForeground"),
        overviewRulerLane: vscode.OverviewRulerLane.Full,
    });
    private readonly litOld = vscode.window.createTextEditorDecorationType({
        isWholeLine: true,
        backgroundColor: new vscode.ThemeColor("diffEditor.removedLineBackground"),
        overviewRulerColor: new vscode.ThemeColor("diffEditorOverview.removedForeground"),
        overviewRulerLane: vscode.OverviewRulerLane.Full,
    });
    private readonly dimmed = vscode.window.createTextEditorDecorationType({ opacity: "0.45" });
    private editor: vscode.TextEditor | undefined;

    private uriFor(change: ChangeSet, place: { path: string; side: "old" | "new" }): vscode.Uri {
        if (place.side === "new" && !change.newRev) return vscode.Uri.file(path.join(change.repo, place.path));
        const file = change.files.find((f) => f.path === place.path);
        return place.side === "new"
            ? RevisionProvider.uri(change.repo, change.newRev!, place.path)
            : RevisionProvider.uri(change.repo, change.oldRev, file?.oldPath ?? place.path);
    }

    async show(change: ChangeSet, place: Place): Promise<void> {
        this.clear();
        const doc = await vscode.workspace.openTextDocument(this.uriFor(change, place));
        const last = Math.max(doc.lineCount - 1, 0);
        const from = Math.min(place.from - 1, last);
        const to = Math.min(place.to - 1, last);
        const range = new vscode.Range(from, 0, to, doc.lineAt(to).text.length);
        const editor = await vscode.window.showTextDocument(doc, {
            viewColumn: vscode.ViewColumn.One,
            preserveFocus: true,
            preview: true,
            selection: new vscode.Range(from, 0, from, 0),
        });
        editor.revealRange(range, vscode.TextEditorRevealType.InCenter);
        editor.setDecorations(place.side === "new" ? this.lit : this.litOld, [range]);
        const rest: vscode.Range[] = [];
        if (from > 0) rest.push(new vscode.Range(0, 0, from - 1, doc.lineAt(from - 1).text.length));
        if (to < last) rest.push(new vscode.Range(to + 1, 0, last, doc.lineAt(last).text.length));
        editor.setDecorations(this.dimmed, rest);
        this.editor = editor;
    }

    async compare(change: ChangeSet, place: Place): Promise<void> {
        this.clear();
        const line = new vscode.Range(place.from - 1, 0, place.from - 1, 0);
        await vscode.commands.executeCommand(
            "vscode.diff",
            this.uriFor(change, { path: place.path, side: "old" }),
            this.uriFor(change, { path: place.path, side: "new" }),
            `${path.posix.basename(place.path)} (antes y después)`,
            { viewColumn: vscode.ViewColumn.One, preserveFocus: true, preview: true, selection: line },
        );
    }

    clear(): void {
        for (const type of [this.lit, this.litOld, this.dimmed]) this.editor?.setDecorations(type, []);
        this.editor = undefined;
    }

    dispose(): void {
        for (const type of [this.lit, this.litOld, this.dimmed]) type.dispose();
    }
}
