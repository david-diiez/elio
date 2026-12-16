import { createHash } from "node:crypto";
import { findConversation } from "./conversation";
import { findUsages } from "./git";
import { buildPrompt, PROMPT_VERSION, renderDiff } from "./prompt";
import { buildTour, RawTour } from "./tour";
import { ChangeSet, Level, Tour } from "./types";

export interface Prepared {
    prompt: string;
    finish(raw: RawTour): Tour;
}

export async function prepare(change: ChangeSet, level: Level, useConversation: boolean): Promise<Prepared> {
    const [usages, conversation] = await Promise.all([
        findUsages(change),
        useConversation ? findConversation(change).catch(() => "") : Promise.resolve(""),
    ]);
    return {
        prompt: buildPrompt(change, level, usages, conversation),
        finish: (raw) => buildTour(raw, change, level, usages, conversation),
    };
}

/** Same change, level and model give the same tour, so it is only paid for once. */
export function tourKey(change: ChangeSet, level: Level, model: string, useConversation: boolean): string {
    const parts = [PROMPT_VERSION, change.repo, change.commitMessage, renderDiff(change), level, model, useConversation];
    return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
}
