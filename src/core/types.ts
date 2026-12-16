/** Language of the panel and of the explanations. */
export type Language = "en" | "es";

export type Level = "simple" | "newcomer" | "expert";

export type Source = { kind: "working" } | { kind: "commit"; sha: string } | { kind: "branch"; base: string };

export interface DiffLine {
    type: "add" | "del" | "ctx";
    text: string;
    oldLine: number | null;
    newLine: number | null;
}

export interface Hunk {
    id: string;
    path: string;
    lines: DiffLine[];
}

export type FileStatus = "added" | "deleted" | "modified" | "renamed";

export interface FileDiff {
    path: string;
    oldPath: string;
    status: FileStatus;
    binary: boolean;
    hunks: Hunk[];
}

export interface OmittedFile {
    path: string;
    reason: "secret" | "generated" | "binary" | "too-big" | "no-content";
}

/** Everything needed to explain a change and to open both of its sides. */
export interface ChangeSet {
    repo: string;
    source: Source;
    /** Revision of the old side. */
    oldRev: string;
    /** Revision of the new side, or null when it is the working tree. */
    newRev: string | null;
    files: FileDiff[];
    omitted: OmittedFile[];
    /** Commit messages covered by the change, empty for uncommitted work. */
    commitMessage: string;
    /** Window in which the change was written (epoch ms), to look for its conversation. */
    since: number;
    until: number;
}

export interface Usage {
    name: string;
    path: string;
    line: number;
    text: string;
}

export interface Place {
    path: string;
    side: "old" | "new";
    from: number;
    to: number;
}

export type WhySource = "conversation" | "commit" | "code" | "inferred";

export interface Connection {
    path: string;
    line: number;
    label: string;
}

export interface Step {
    title: string;
    what: string;
    why: string;
    whySource: WhySource;
    whyQuote: string;
    check: string;
    focus: Place;
    /** Other spots of the same idea. */
    alsoIn: Place[];
    connections: Connection[];
}

export interface Tour {
    level: Level;
    title: string;
    summary: string;
    steps: Step[];
    checks: string[];
    /** Changes that were sent but that no step mentions. */
    unexplained: Place[];
    omitted: OmittedFile[];
}
