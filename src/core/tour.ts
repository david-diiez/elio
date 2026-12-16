import { placeOf } from "./diff";
import { ElioError } from "./text";
import { ChangeSet, Hunk, Level, Place, Step, Tour, Usage, WhySource } from "./types";

export interface RawStep {
    title: string;
    hunks: string[];
    focus: { hunk: string; from: number; to: number };
    what: string;
    why: string;
    whySource: WhySource;
    whyQuote: string;
    check: string;
    connections: { path: string; line: number; label: string }[];
}

export interface RawTour {
    title: string;
    summary: string;
    steps: RawStep[];
    checks: string[];
}

const squash = (s: string) =>
    s
        .toLowerCase()
        .replace(/[“”«»"'`*_]/g, "")
        .replace(/\s+/g, " ")
        .trim();

// The model slips these in now and then, however clearly it is told not to.
const tidy = (text: string) => text.replace(/«\s*|\s*»/g, '"');

function quoteIsReal(quote: string, source: string): boolean {
    const q = squash(quote).replace(/[.…]+$/, "");
    return q.length >= 8 && squash(source).includes(q);
}

function focusPlace(hunk: Hunk, from: number, to: number): Place {
    const whole = placeOf(hunk);
    const numbers = hunk.lines.map((l) => (whole.side === "new" ? l.newLine : l.oldLine)).filter((n): n is number => n !== null);
    const min = Math.min(...numbers);
    const max = Math.max(...numbers);
    const [a, b] = from <= to ? [from, to] : [to, from];
    // A range outside the hunk is a wrong number: show the whole change rather than unrelated lines.
    if (a > max || b < min) return whole;
    return { ...whole, from: Math.max(a, min), to: Math.min(b, max) };
}

/**
 * Turns the model's answer into a tour that can be trusted to navigate: every spot exists, every quoted
 * reason is really in its source, and whatever was left unexplained is listed instead of hidden.
 */
export function buildTour(raw: RawTour, change: ChangeSet, level: Level, usages: Usage[], conversation: string): Tour {
    const hunks = new Map(change.files.flatMap((f) => f.hunks.map((h) => [h.id, h] as const)));
    const known = new Set(usages.map((u) => `${u.path}:${u.line}`));
    for (const h of hunks.values()) for (const l of h.lines) if (l.newLine) known.add(`${h.path}:${l.newLine}`);
    const comments = (h: Hunk) => h.lines.map((l) => l.text.replace(/^\s*(\/\/|\/?\*+|#|--)\s?/, "")).join(" ");

    const covered = new Set<string>();
    const steps: Step[] = [];
    for (const s of raw.steps) {
        const ids = [...new Set([s.focus.hunk, ...s.hunks])].filter((id) => hunks.has(id));
        if (!ids.length) continue;
        ids.forEach((id) => covered.add(id));
        const main = hunks.get(ids[0])!;
        // A comment only counts as the reason of a step when it is in the code of that step.
        const sources: Record<Exclude<WhySource, "inferred">, string> = {
            conversation,
            commit: change.commitMessage,
            code: ids.map((id) => comments(hunks.get(id)!)).join("\n"),
        };
        const backed = s.whySource !== "inferred" && quoteIsReal(s.whyQuote, sources[s.whySource]);
        steps.push({
            title: tidy(s.title),
            what: tidy(s.what),
            why: tidy(s.why),
            whySource: backed ? s.whySource : "inferred",
            whyQuote: backed ? s.whyQuote : "",
            check: tidy(s.check),
            focus: ids[0] === s.focus.hunk ? focusPlace(main, s.focus.from, s.focus.to) : placeOf(main),
            alsoIn: ids.slice(1).map((id) => placeOf(hunks.get(id)!)),
            connections: s.connections
                .filter((c) => known.has(`${c.path}:${c.line}`))
                .slice(0, 4)
                .map((c) => ({ ...c, label: tidy(c.label) })),
        });
    }
    if (!steps.length) throw new ElioError("noSteps");
    return {
        level,
        title: tidy(raw.title),
        summary: tidy(raw.summary),
        steps,
        checks: raw.checks.map(tidy),
        unexplained: [...hunks.values()].filter((h) => !covered.has(h.id)).map(placeOf),
        omitted: change.omitted,
    };
}
