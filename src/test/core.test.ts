import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { NotLoggedInError, parseResponse } from "../core/claude";
import { findConversation, transcriptDir } from "../core/conversation";
import { parseDiff, placeOf, selectFiles, untrackedFile } from "../core/diff";
import { loadChangeSet, readAt } from "../core/git";
import { systemPrompt } from "../core/prompt";
import { ElioError, fill, pickLanguage, TEXT } from "../core/text";
import { buildTour, RawStep, RawTour } from "../core/tour";
import { ChangeSet } from "../core/types";

const temp = mkdtempSync(path.join(os.tmpdir(), "elio-test-"));
after(() => rmSync(temp, { recursive: true, force: true }));

const DIFF = `diff --git a/src/a.sql b/src/a.sql
index 1..2 100644
--- a/src/a.sql
+++ b/src/a.sql
@@ -1,3 +1,3 @@ header
 select 1;
--- old note
+++ new note
 select 2;
@@ -10,2 +10,0 @@
-gone 1
-gone 2
diff --git a/old name.ts b/new name.ts
similarity index 90%
rename from old name.ts
rename to new name.ts
--- a/old name.ts\t
+++ b/new name.ts\t
@@ -1 +1 @@
-a
+b
\\ No newline at end of file
`;

function changeOf(diff: string, extra: Partial<ChangeSet> = {}): ChangeSet {
    return {
        repo: temp,
        source: { kind: "working" },
        oldRev: "HEAD",
        newRev: null,
        ...selectFiles(parseDiff(diff)),
        commitMessage: "",
        since: 0,
        until: Date.now(),
        ...extra,
    };
}

const step = (over: Partial<RawStep>): RawStep => ({
    title: "t",
    hunks: [],
    focus: { hunk: "H1", from: 2, to: 2 },
    what: "w",
    why: "y",
    whySource: "inferred",
    whyQuote: "",
    check: "",
    connections: [],
    ...over,
});
const raw = (...steps: RawStep[]): RawTour => ({ title: "t", summary: "s", steps, checks: [] });

test("parses changed lines that look like file headers, renames and deletions", () => {
    const files = parseDiff(DIFF);
    assert.deepEqual(
        files.map((f) => [f.path, f.oldPath, f.status, f.hunks.length]),
        [
            ["src/a.sql", "src/a.sql", "modified", 2],
            ["new name.ts", "old name.ts", "renamed", 1],
        ],
    );
    assert.deepEqual(placeOf(files[0].hunks[0]), { path: "src/a.sql", side: "new", from: 2, to: 2 });
    assert.deepEqual(placeOf(files[0].hunks[1]), { path: "src/a.sql", side: "old", from: 10, to: 11 });
});

test("leaves out secrets and generated files, and fits code before documents", () => {
    const file = (name: string, size = 10) => untrackedFile(name, "x".repeat(size));
    const names = [".env", "back/.env.production", "certs/a.pem", "package-lock.json", ".env.example", "docs/a.md", "src/a.ts"];
    const { files, omitted } = selectFiles(names.map((n) => file(n)));
    assert.deepEqual(
        files.map((f) => f.path),
        [".env.example", "docs/a.md", "src/a.ts"],
    );
    assert.deepEqual(
        omitted.map((o) => o.reason),
        ["secret", "secret", "secret", "generated"],
    );
    const tight = selectFiles([file("docs/a.md", 500), file("src/a.ts", 500)], 700);
    assert.deepEqual(
        tight.files.map((f) => f.path),
        ["src/a.ts"],
    );
    assert.deepEqual(tight.omitted, [{ path: "docs/a.md", reason: "too-big" }]);
});

test("a comment only backs the steps that include its code", () => {
    const change = changeOf(DIFF);
    const tour = buildTour(
        raw(
            step({ whySource: "code", whyQuote: "++ new note", why: "Es «claro»" }),
            step({ whySource: "code", whyQuote: "++ new note", hunks: ["H2"], focus: { hunk: "H2", from: 10, to: 10 } }),
        ),
        change,
        "newcomer",
        [],
        "",
    );
    assert.deepEqual(
        tour.steps.map((s) => s.whySource),
        ["code", "inferred"],
    );
    assert.equal(tour.steps[0].why, 'Es "claro"');
});

test("a reason keeps its source only when the quote is really there", () => {
    const change = changeOf(DIFF, { commitMessage: "Quita la nota antigua porque confunde" });
    const tour = buildTour(
        raw(
            step({ whySource: "commit", whyQuote: "quita la nota antigua" }),
            step({ whySource: "commit", whyQuote: "por motivos de rendimiento" }),
            step({ whySource: "conversation", whyQuote: "quita la nota antigua" }),
        ),
        change,
        "newcomer",
        [],
        "",
    );
    assert.deepEqual(
        tour.steps.map((s) => [s.whySource, s.whyQuote]),
        [
            ["commit", "quita la nota antigua"],
            ["inferred", ""],
            ["inferred", ""],
        ],
    );
});

test("drops places that do not exist and lists what nobody explained", () => {
    const usages = [{ name: "x", path: "src/b.ts", line: 7, text: "" }];
    const connections = [
        { path: "src/b.ts", line: 7, label: "ok" },
        { path: "src/b.ts", line: 8, label: "invented" },
    ];
    const tour = buildTour(
        raw(
            step({ focus: { hunk: "H1", from: 900, to: 950 }, hunks: ["H1", "H99"], connections }),
            step({ focus: { hunk: "H77", from: 1, to: 1 } }),
        ),
        changeOf(DIFF),
        "expert",
        usages,
        "",
    );
    assert.equal(tour.steps.length, 1);
    assert.deepEqual(tour.steps[0].focus, { path: "src/a.sql", side: "new", from: 2, to: 2 });
    assert.deepEqual(
        tour.steps[0].connections.map((c) => c.label),
        ["ok"],
    );
    assert.deepEqual(
        tour.unexplained.map((p) => p.path),
        ["src/a.sql", "new name.ts"],
    );
    assert.throws(() => buildTour(raw(step({ focus: { hunk: "H77", from: 1, to: 1 } })), changeOf(DIFF), "expert", [], ""));
});

test("reads uncommitted work, new files included, and both sides of a commit", async () => {
    const repo = path.join(temp, "repo");
    mkdirSync(repo);
    const run = (...args: string[]) =>
        execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.autocrlf=false", ...args], {
            cwd: repo,
        });
    run("init", "-q");
    writeFileSync(path.join(repo, "año.ts"), "uno\n");
    run("add", ".");
    run("commit", "-qm", "Primero");
    writeFileSync(path.join(repo, "año.ts"), "dos\n");
    writeFileSync(path.join(repo, "nuevo.ts"), "a\nb\n");

    const working = await loadChangeSet(repo, { kind: "working" });
    assert.deepEqual(
        working.files.map((f) => [f.path, f.status]),
        [
            ["año.ts", "modified"],
            ["nuevo.ts", "added"],
        ],
    );
    assert.equal(working.newRev, null);

    const first = await loadChangeSet(repo, { kind: "commit", sha: "HEAD" });
    assert.deepEqual([first.files[0].status, first.commitMessage], ["added", "Primero"]);
    assert.equal(await readAt(repo, first.newRev!, "año.ts"), "uno\n");
    await assert.rejects(loadChangeSet(repo, { kind: "commit", sha: "--output=x" }));
});

test("finds the request behind a change and ignores unrelated messages", async () => {
    const home = path.join(temp, "home");
    const change = changeOf(DIFF.replaceAll("a.sql", "reservations.sql"), {
        source: { kind: "commit", sha: "x" },
        commitMessage: "Quita la nota antigua",
    });
    const dir = transcriptDir(change.repo, home);
    mkdirSync(dir, { recursive: true });
    const timestamp = new Date(Date.now() - 1000).toISOString();
    const user = (content: string) => ({ type: "user", timestamp, message: { content } });
    const bash = (command: string) => ({
        type: "assistant",
        timestamp,
        message: { content: [{ type: "tool_use", name: "Bash", input: { command } }] },
    });
    const write = (name: string, entries: object[]) =>
        writeFileSync(path.join(dir, name), entries.map((e) => JSON.stringify(e)).join("\n"));
    write("a.jsonl", [user("quita esa nota"), bash('git commit -m "Quita la nota antigua"')]);
    write("b.jsonl", [user("otro tema"), bash("cat src/reservations.sql")]);
    assert.equal(await findConversation(change, home), "- quita esa nota");
});

test("tells a missing login apart from other failures", () => {
    assert.throws(() => parseResponse('{"is_error":true,"result":"Not logged in · Please run /login"}'), NotLoggedInError);
    assert.throws(() => parseResponse('{"is_error":true,"result":"Overloaded"}'), /Overloaded/);
    assert.throws(() => parseResponse("boom"), /boom/);
});

test("both languages have the same texts, with the same blanks to fill", () => {
    const flat = (value: unknown, at = ""): [string, string][] =>
        typeof value === "string" ? [[at, value]] : Object.entries(value as object).flatMap(([k, v]) => flat(v, `${at}.${k}`));
    const blanks = (text: unknown) => flat(text).map(([key, value]) => [key, (value.match(/\{\w+\}/g) ?? []).sort()]);
    assert.deepEqual(blanks(TEXT.es), blanks(TEXT.en));
    for (const [key, value] of [...flat(TEXT.en), ...flat(TEXT.es)]) assert.ok(value.trim(), key);

    const root = path.resolve(__dirname, "..", "..");
    const read = (file: string) => readFileSync(path.join(root, file), "utf8");
    const english = Object.keys(JSON.parse(read("package.nls.json"))).sort();
    assert.deepEqual(Object.keys(JSON.parse(read("package.nls.es.json"))).sort(), english);
    const used = new Set([...read("package.json").matchAll(/"%([\w.]+)%"/g)].map((m) => m[1]));
    assert.deepEqual([...used].sort(), english);

    // The panel is plain JavaScript, so nothing else would notice a misspelled text.
    const inPanel = new Set([...read("media/main.js").matchAll(/\bt\.(\w+)/g)].map((m) => m[1]));
    assert.deepEqual([...inPanel].sort(), Object.keys(TEXT.en.panel).sort());
});

test("the language comes from the setting, or else from the editor", () => {
    assert.equal(pickLanguage("auto", "es-ES"), "es");
    assert.equal(pickLanguage("auto", "es"), "es");
    assert.equal(pickLanguage("auto", "fr"), "en");
    assert.equal(pickLanguage("es", "en-us"), "es");
    assert.equal(pickLanguage("en", "es"), "en");
    assert.equal(fill("{n} of {total}, {other}", { n: 1, total: 2 }), "1 of 2, {other}");
    const error = new ElioError("failed", { text: "x" });
    assert.equal(error.message, "Claude could not build the tour: x");
    assert.equal(error.in("es"), "Claude no ha podido generar el recorrido: x");
    assert.match(systemPrompt("en"), /plain English/);
    assert.match(systemPrompt("es"), /Spanish from Spain/);
});
