// @ts-check
(() => {
    // @ts-ignore
    const vscode = acquireVsCodeApi();
    const app = /** @type {HTMLElement} */ (document.getElementById("app"));
    const send = (type, data = {}) => vscode.postMessage({ type, ...data });

    // Everything is written as text, never as HTML: explanations come from a model reading other people's code.
    function el(tag, props = {}, ...children) {
        const node = document.createElement(tag);
        for (const [key, value] of Object.entries(props)) {
            if (value === undefined || value === false) continue;
            if (key === "onclick") node.addEventListener("click", value);
            else node.setAttribute(key, value === true ? "" : String(value));
        }
        node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false && c !== ""));
        return node;
    }

    // Turns `names` into code without touching HTML.
    const rich = (text) => text.split(/`([^`]+)`/).map((part, i) => (i % 2 ? el("code", {}, part) : part));

    /** Texts of the panel in the current language, see src/core/text.ts. @type {any} */
    let t = {};
    const fill = (template, values) => template.replace(/\{(\w+)\}/g, (whole, name) => String(values[name] ?? whole));

    const baseName = (p) => p.split("/").pop();
    const spot = (p) => `${baseName(p.path)}:${p.from}${p.to > p.from ? `-${p.to}` : ""}`;

    function levelPicker(current) {
        const buttons = Object.entries(t.levels).map(([id, [name, hint]]) =>
            el(
                "button",
                {
                    class: "level",
                    "aria-pressed": id === current ? "true" : "false",
                    onclick: () => id !== current && send("level", { level: id }),
                },
                el("strong", {}, name),
                el("span", {}, hint),
            ),
        );
        return el("div", { class: "levels", role: "group", "aria-label": t.levelGroup }, buttons);
    }

    function choice(title, detail, onclick, disabled = false) {
        return el("button", { class: "choice", onclick, disabled }, el("strong", {}, title), el("span", {}, detail));
    }

    function home(state) {
        const h = state.home;
        if (!h) return [el("p", {}, t.noRepo)];
        const explain = (source) => () => send("explain", { source });
        const files = fill(h.pending === 1 ? t.oneFile : t.manyFiles, { n: h.pending, repo: h.repoName });
        return [
            state.notice && el("p", { class: "notice", role: "status" }, state.notice),
            el("h2", {}, t.howMuch),
            levelPicker(state.level),
            el("h2", {}, t.whatToExplain),
            el(
                "div",
                { class: "choices" },
                choice(t.working, h.pending ? files : t.noPending, explain({ kind: "working" }), !h.pending),
                h.lastCommit && choice(t.lastCommit, h.lastCommit.subject, explain({ kind: "commit", sha: h.lastCommit.sha })),
                h.base &&
                    choice(
                        t.wholeBranch,
                        fill(t.branchDetail, { branch: h.branch, base: h.base }),
                        explain({ kind: "branch", base: h.base }),
                    ),
                choice(t.otherCommit, t.otherCommitDetail, () => send("pickCommit")),
            ),
            el("p", { class: "fine" }, t.privacy),
        ];
    }

    let clock;
    function loading(state) {
        const time = el("span", { class: "time" });
        const tick = () => (time.textContent = `${Math.round((Date.now() - state.startedAt) / 1000)} s`);
        tick();
        clock = setInterval(tick, 1000);
        return [
            el(
                "div",
                { class: "wait" },
                el("div", { class: "bar" }),
                el("p", {}, el("span", { role: "status" }, state.stage), " ", time),
                el("p", { class: "fine" }, t.slow),
            ),
            el("button", { class: "secondary", onclick: () => send("home") }, t.cancel),
        ];
    }

    function error(state) {
        const back = el("button", { class: "link", onclick: () => send("home") }, t.back);
        if (state.kind === "login" && state.signingIn) {
            return [
                el("div", { class: "wait" }, el("div", { class: "bar" })),
                el("h1", {}, t.signingInTitle),
                el("p", { role: "status" }, t.signingIn),
                el("p", { class: "fine" }, t.signingInHelp),
                el("button", { class: "secondary", onclick: () => send("login") }, t.showTerminal),
                el("div", { class: "row" }, back),
            ];
        }
        if (state.kind === "login") {
            return [
                state.message && el("p", { class: "notice", role: "status" }, state.message),
                el("h1", {}, t.loginTitle),
                el("p", {}, t.loginText),
                el(
                    "div",
                    { class: "row" },
                    el("button", { class: "primary", onclick: () => send("login") }, t.login),
                    el("button", { class: "secondary", onclick: () => send("retry") }, t.retry),
                ),
                back,
            ];
        }
        const missing = state.kind === "missing";
        return [
            el("h1", {}, missing ? t.missingTitle : t.failedTitle),
            el("p", {}, state.message),
            missing && el("p", {}, t.missingHelp),
            el(
                "div",
                { class: "row" },
                el("button", { class: "primary", onclick: () => send("retry") }, t.retry),
                missing && el("button", { class: "secondary", onclick: () => send("settings") }, t.openSettings),
            ),
            back,
        ];
    }

    function progress(state) {
        const names = [
            ...state.tour.steps.map((s, i) => fill(t.stepName, { n: i + 1, title: s.title.replaceAll("`", "") })),
            t.endName,
        ];
        return el(
            "div",
            { class: "dots" },
            names.map((name, i) => {
                const now = i === state.index;
                const look = now ? "dot now" : i < state.index ? "dot done" : "dot";
                return el("button", {
                    class: look,
                    title: name,
                    "aria-label": name,
                    "aria-current": now ? "step" : undefined,
                    onclick: () => send("go", { index: i }),
                });
            }),
        );
    }

    function placeList(places) {
        const shown = 6;
        const items = places.map((p, i) =>
            el(
                "li",
                { hidden: i >= shown },
                el("button", { class: "link", title: p.path, onclick: () => send("open", { place: p }) }, spot(p)),
            ),
        );
        const list = el("ul", { class: "places" }, items);
        if (places.length <= shown) return list;
        const more = el("button", { class: "link" }, fill(t.showMore, { n: places.length - shown }));
        more.addEventListener("click", () => {
            items.forEach((li) => li.removeAttribute("hidden"));
            more.remove();
        });
        return el("div", {}, list, more);
    }

    function connection(c, technical) {
        const place = { path: c.path, side: "new", from: c.line, to: c.line };
        const name = technical ? `${baseName(c.path)}:${c.line}` : t.show;
        return el(
            "li",
            {},
            el("button", { class: "link", title: `${c.path}:${c.line}`, onclick: () => send("open", { place }) }, name),
            " ",
            rich(c.label),
        );
    }

    function step(state) {
        const { tour, index } = state;
        const s = tour.steps[index];
        const technical = tour.level !== "simple";
        const links = s.connections.length > 0;
        const also = technical && s.alsoIn.length > 0;
        return [
            index === 0 && el("section", { class: "intro" }, el("h2", {}, rich(tour.title)), el("p", {}, rich(tour.summary))),
            el("p", { class: "count" }, fill(t.stepCount, { n: index + 1, total: tour.steps.length })),
            el("h1", {}, rich(s.title)),
            technical &&
                el(
                    "button",
                    { class: "link where", title: s.focus.path, onclick: () => send("open", { place: s.focus }) },
                    spot(s.focus),
                ),
            el("h3", {}, t.whatTitle),
            el("p", {}, rich(s.what)),
            el("h3", {}, t.whyTitle),
            el("p", {}, rich(s.why)),
            el(
                "div",
                { class: `source ${s.whySource}` },
                el("span", {}, t.why[s.whySource]),
                s.whyQuote && el("q", {}, s.whyQuote),
            ),
            s.check &&
                el(
                    "div",
                    { class: "check" },
                    el("h3", {}, tour.level === "expert" ? t.checkExpert : t.checkTitle),
                    el("p", {}, rich(s.check)),
                ),
            links && el("h3", {}, t.connections),
            links &&
                el(
                    "ul",
                    { class: "links" },
                    s.connections.map((c) => connection(c, technical)),
                ),
            also && el("h3", {}, t.alsoIn),
            also && placeList(s.alsoIn),
            el("button", { class: "secondary wide", onclick: () => send("compare", { place: s.focus }) }, t.compare),
        ];
    }

    function closing({ tour }) {
        const checks = tour.checks.map((c) =>
            el("li", {}, el("label", {}, el("input", { type: "checkbox" }), el("span", {}, rich(c)))),
        );
        const omitted = tour.omitted.map((o) => el("li", {}, el("code", {}, o.path), ` ${t.omitted[o.reason]}`));
        return [
            el("h1", {}, t.endTitle),
            checks.length > 0 && el("h3", {}, t.checks),
            checks.length > 0 && el("ul", { class: "todo" }, checks),
            tour.unexplained.length > 0 && el("h3", {}, t.unexplained),
            tour.unexplained.length > 0 && placeList(tour.unexplained),
            omitted.length > 0 &&
                el("details", {}, el("summary", {}, fill(t.outside, { n: omitted.length })), el("ul", {}, omitted)),
            el("h3", {}, t.otherLevel),
            levelPicker(tour.level),
            el("button", { class: "link again", onclick: () => send("regenerate") }, t.regenerate),
        ];
    }

    function tour(state) {
        const total = state.tour.steps.length;
        const last = state.index === total;
        return [
            el("header", {}, el("span", {}, state.from), el("button", { class: "link", onclick: () => send("home") }, t.leave)),
            progress(state),
            state.stale &&
                el(
                    "p",
                    { class: "notice", role: "status" },
                    t.stale,
                    " ",
                    el("button", { class: "link", onclick: () => send("retry") }, t.refresh),
                ),
            el("article", {}, last ? closing(state) : step(state)),
            el(
                "nav",
                {},
                el("button", { class: "secondary", disabled: state.index === 0, onclick: () => send("previous") }, t.previous),
                el("button", { class: "primary", onclick: () => send(last ? "home" : "next") }, last ? t.finish : t.next),
            ),
        ];
    }

    const SCREENS = { home, loading, error, tour };
    let shown = "";

    window.addEventListener("message", ({ data }) => {
        const state = data.state;
        t = data.text;
        document.documentElement.lang = data.language;
        clearInterval(clock);
        const inNav = Boolean(document.activeElement?.closest("nav"));
        app.className = state.screen;
        app.replaceChildren(...SCREENS[state.screen](state).filter(Boolean));
        const position = `${state.screen}:${state.index ?? ""}`;
        if (position !== shown) window.scrollTo(0, 0);
        shown = position;
        // Keeps the keyboard on the buttons from one step to the next.
        if (inNav) /** @type {HTMLElement | null} */ (app.querySelector("nav .primary"))?.focus();
    });

    window.addEventListener("keydown", (e) => {
        if (app.className !== "tour" || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
        if (e.key === "ArrowRight") send("next");
        if (e.key === "ArrowLeft") send("previous");
    });

    send("ready");
})();
