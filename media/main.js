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

    const LEVELS = [
        ["simple", "Sencillo", "Qué cambia al usarlo, sin código"],
        ["newcomer", "Nuevo aquí", "Cómo encajan las piezas del proyecto"],
        ["expert", "Experto", "Contratos, casos límite y riesgos"],
    ];
    const WHY = {
        conversation: "Lo pediste tú",
        commit: "Lo dice el commit",
        code: "Lo dice el código",
        inferred: "Deducido, sin confirmar",
    };
    const OMITTED = {
        secret: "puede contener claves",
        generated: "generado automáticamente",
        binary: "no es texto",
        "too-big": "no cabía",
        "no-content": "sin cambios de contenido",
    };

    const baseName = (p) => p.split("/").pop();
    const spot = (p) => `${baseName(p.path)}:${p.from}${p.to > p.from ? `-${p.to}` : ""}`;

    function levelPicker(current) {
        const buttons = LEVELS.map(([id, name, hint]) =>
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
        return el("div", { class: "levels", role: "group", "aria-label": "Nivel de detalle" }, buttons);
    }

    function choice(title, detail, onclick, disabled = false) {
        return el("button", { class: "choice", onclick, disabled }, el("strong", {}, title), el("span", {}, detail));
    }

    function home(state) {
        const h = state.home;
        if (!h) return [el("p", {}, "Abre una carpeta que esté en un repositorio de git para empezar.")];
        const explain = (source) => () => send("explain", { source });
        const files = h.pending === 1 ? "1 fichero" : `${h.pending} ficheros`;
        return [
            state.notice && el("p", { class: "notice", role: "status" }, state.notice),
            el("h2", {}, "¿Cuánto detalle quieres?"),
            levelPicker(state.level),
            el("h2", {}, "¿Qué te explico?"),
            el(
                "div",
                { class: "choices" },
                choice(
                    "Lo que aún no está en un commit",
                    h.pending ? `${files} en ${h.repoName}` : "Ahora mismo no hay nada pendiente",
                    explain({ kind: "working" }),
                    !h.pending,
                ),
                h.lastCommit &&
                    choice("El último commit", h.lastCommit.subject, explain({ kind: "commit", sha: h.lastCommit.sha })),
                h.base && choice("Toda la rama", `${h.branch} frente a ${h.base}`, explain({ kind: "branch", base: h.base })),
                choice("Otro commit", "Elegir de la lista", () => send("pickCommit")),
            ),
            el(
                "p",
                { class: "fine" },
                "El cambio se envía a Claude con tu cuenta. Los ficheros de claves, como .env, se quedan fuera.",
            ),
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
                el("p", { class: "fine" }, "Con cambios grandes puede tardar unos minutos. Puedes seguir trabajando."),
            ),
            el("button", { class: "secondary", onclick: () => send("home") }, "Cancelar"),
        ];
    }

    function error(state) {
        const back = el("button", { class: "link", onclick: () => send("home") }, "Volver");
        if (state.kind === "login" && state.signingIn) {
            return [
                el("div", { class: "wait" }, el("div", { class: "bar" })),
                el("h1", {}, "Termina en el navegador"),
                el(
                    "p",
                    { role: "status" },
                    "Acepta el acceso en la página de Claude que se ha abierto. El recorrido seguirá solo en cuanto entres.",
                ),
                el("p", { class: "fine" }, "Si no se ha abierto, usa el enlace que sale en la terminal."),
                el("button", { class: "secondary", onclick: () => send("login") }, "Ver la terminal"),
                el("div", { class: "row" }, back),
            ];
        }
        if (state.kind === "login") {
            return [
                state.message && el("p", { class: "notice", role: "status" }, state.message),
                el("h1", {}, "Falta iniciar sesión en Claude"),
                el("p", {}, "Elio usa tu cuenta de Claude. Se abrirá el navegador para que aceptes el acceso."),
                el(
                    "div",
                    { class: "row" },
                    el("button", { class: "primary", onclick: () => send("login") }, "Iniciar sesión"),
                    el("button", { class: "secondary", onclick: () => send("retry") }, "Reintentar"),
                ),
                back,
            ];
        }
        const missing = state.kind === "missing";
        return [
            el("h1", {}, missing ? "No encuentro Claude Code" : "No ha salido bien"),
            el("p", {}, state.message),
            missing && el("p", {}, "Instálalo, o indica dónde está en los ajustes."),
            el(
                "div",
                { class: "row" },
                el("button", { class: "primary", onclick: () => send("retry") }, "Reintentar"),
                missing && el("button", { class: "secondary", onclick: () => send("settings") }, "Abrir ajustes"),
            ),
            back,
        ];
    }

    function progress(state) {
        const names = [...state.tour.steps.map((s, i) => `Paso ${i + 1}: ${s.title.replaceAll("`", "")}`), "Final"];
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
        const more = el("button", { class: "link" }, `Ver ${places.length - shown} más`);
        more.addEventListener("click", () => {
            items.forEach((li) => li.removeAttribute("hidden"));
            more.remove();
        });
        return el("div", {}, list, more);
    }

    function connection(c, technical) {
        const place = { path: c.path, side: "new", from: c.line, to: c.line };
        const name = technical ? `${baseName(c.path)}:${c.line}` : "Ver";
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
            el("p", { class: "count" }, `Paso ${index + 1} de ${tour.steps.length}`),
            el("h1", {}, rich(s.title)),
            technical &&
                el(
                    "button",
                    { class: "link where", title: s.focus.path, onclick: () => send("open", { place: s.focus }) },
                    spot(s.focus),
                ),
            el("h3", {}, "Qué hace"),
            el("p", {}, rich(s.what)),
            el("h3", {}, "Por qué"),
            el("p", {}, rich(s.why)),
            el(
                "div",
                { class: `source ${s.whySource}` },
                el("span", {}, WHY[s.whySource]),
                s.whyQuote && el("q", {}, s.whyQuote),
            ),
            s.check &&
                el(
                    "div",
                    { class: "check" },
                    el("h3", {}, tour.level === "expert" ? "Ojo con esto" : "Compruébalo"),
                    el("p", {}, rich(s.check)),
                ),
            links && el("h3", {}, "Con qué conecta"),
            links &&
                el(
                    "ul",
                    { class: "links" },
                    s.connections.map((c) => connection(c, technical)),
                ),
            also && el("h3", {}, "La misma idea, también en"),
            also && placeList(s.alsoIn),
            el("button", { class: "secondary wide", onclick: () => send("compare", { place: s.focus }) }, "Ver antes y después"),
        ];
    }

    function closing({ tour }) {
        const checks = tour.checks.map((c) =>
            el("li", {}, el("label", {}, el("input", { type: "checkbox" }), el("span", {}, rich(c)))),
        );
        const omitted = tour.omitted.map((o) => el("li", {}, el("code", {}, o.path), ` ${OMITTED[o.reason]}`));
        return [
            el("h1", {}, "Fin del recorrido"),
            checks.length > 0 && el("h3", {}, "Antes de darlo por bueno, prueba esto"),
            checks.length > 0 && el("ul", { class: "todo" }, checks),
            tour.unexplained.length > 0 && el("h3", {}, "Cambios que el recorrido no ha explicado"),
            tour.unexplained.length > 0 && placeList(tour.unexplained),
            omitted.length > 0 &&
                el("details", {}, el("summary", {}, `Ficheros fuera del recorrido (${omitted.length})`), el("ul", {}, omitted)),
            el("h3", {}, "Verlo con otro nivel"),
            levelPicker(tour.level),
            el("button", { class: "link again", onclick: () => send("regenerate") }, "Volver a generar este recorrido"),
        ];
    }

    function tour(state) {
        const total = state.tour.steps.length;
        const last = state.index === total;
        return [
            el("header", {}, el("span", {}, state.from), el("button", { class: "link", onclick: () => send("home") }, "Salir")),
            progress(state),
            state.stale &&
                el(
                    "p",
                    { class: "notice", role: "status" },
                    "Has editado estos ficheros después de generar el recorrido. ",
                    el("button", { class: "link", onclick: () => send("retry") }, "Actualizar"),
                ),
            el("article", {}, last ? closing(state) : step(state)),
            el(
                "nav",
                {},
                el("button", { class: "secondary", disabled: state.index === 0, onclick: () => send("previous") }, "Anterior"),
                el("button", { class: "primary", onclick: () => send(last ? "home" : "next") }, last ? "Terminar" : "Siguiente"),
            ),
        ];
    }

    const SCREENS = { home, loading, error, tour };
    let shown = "";

    window.addEventListener("message", ({ data: state }) => {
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
