// Runs the engine without the editor, to try prompts and levels on real commits.
//   node out/cli.js --repo <dir> [--commit <sha> | --branch <base>] --level simple|newcomer|expert [--language en|es]
//   --prompt-only writes the prompt; --response <file> builds the tour from a saved answer.
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { askClaude } from "./core/claude";
import { prepare } from "./core/explain";
import { findRepo, loadChangeSet } from "./core/git";
import { Language, Level, Source } from "./core/types";

async function main() {
    const { values } = parseArgs({
        options: {
            repo: { type: "string", default: "." },
            commit: { type: "string" },
            branch: { type: "string" },
            level: { type: "string", default: "newcomer" },
            language: { type: "string", default: "en" },
            model: { type: "string", default: "claude-sonnet-5-5" },
            "no-conversation": { type: "boolean", default: false },
            "prompt-only": { type: "boolean", default: false },
            response: { type: "string" },
        },
    });
    const source: Source = values.commit
        ? { kind: "commit", sha: values.commit }
        : values.branch
          ? { kind: "branch", base: values.branch }
          : { kind: "working" };
    const change = await loadChangeSet(await findRepo(values.repo!), source);
    if (!change.files.length) throw new Error("There are no changes to explain.");
    const prepared = await prepare(change, values.level as Level, !values["no-conversation"]);
    if (values["prompt-only"]) return process.stdout.write(prepared.prompt);
    const raw = values.response
        ? JSON.parse(readFileSync(values.response, "utf8"))
        : await askClaude(prepared.prompt, { claudePath: "", model: values.model!, language: values.language as Language });
    return process.stdout.write(JSON.stringify(prepared.finish(raw), null, 2));
}

main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
});
