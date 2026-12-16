import { Language } from "./types";

// Every text the user reads. `{name}` is filled in by fill(), here and in media/main.js.
const en = {
    host: {
        reading: "Reading the changes",
        preparing: "Preparing the tour",
        noRepo: "Open a folder that is inside a git repository.",
        onlyOmitted: "Only files that are not explained have changed (secrets, generated or binary).",
        nothing: "There are no changes to explain here.",
        pickCommit: "Which commit should I explain?",
        fromWorking: "Uncommitted changes",
        fromCommit: "Commit {sha}",
        fromBranch: "Branch against {base}",
        cannotOpen: "{path} cannot be opened. It may no longer exist.",
        compare: "{file} (before and after)",
        loginTerminal: "Log in to Claude",
        loginUnfinished: "The login was not completed. Try again.",
    },
    errors: {
        claudePathMissing: "{path} does not exist. Check the elio.claudePath setting.",
        claudeMissing: "Claude Code was not found on this computer.",
        notLoggedIn: "Claude Code is not logged in.",
        unreadable: "Claude returned something that cannot be read: {text}",
        empty: "empty answer",
        failed: "Claude could not build the tour: {text}",
        timeout: "Claude took too long. Try with a smaller change.",
        cancelled: "Cancelled",
        noSteps: "The answer has no step that matches the changes.",
    },
    panel: {
        levels: {
            simple: ["Simple", "What changes when you use it, no code"],
            newcomer: ["New here", "How the pieces of the project fit together"],
            expert: ["Expert", "Contracts, edge cases and risks"],
        },
        levelGroup: "Level of detail",
        why: {
            conversation: "You asked for it",
            commit: "The commit says so",
            code: "The code says so",
            inferred: "Deduced, not confirmed",
        },
        omitted: {
            secret: "may contain secrets",
            generated: "generated automatically",
            binary: "not a text file",
            "too-big": "did not fit",
            "no-content": "no content changes",
        },
        noRepo: "Open a folder that is inside a git repository to start.",
        howMuch: "How much detail do you want?",
        whatToExplain: "What should I explain?",
        working: "Uncommitted changes",
        oneFile: "1 file in {repo}",
        manyFiles: "{n} files in {repo}",
        noPending: "Nothing pending right now",
        lastCommit: "The last commit",
        wholeBranch: "The whole branch",
        branchDetail: "{branch} against {base}",
        otherCommit: "Another commit",
        otherCommitDetail: "Pick it from the list",
        privacy: "The change is sent to Claude with your account. Files that hold secrets, like .env, are left out.",
        slow: "Large changes can take a few minutes. You can keep working.",
        cancel: "Cancel",
        back: "Back",
        signingInTitle: "Finish in the browser",
        signingIn: "Accept the access on the Claude page that has opened. The tour will carry on by itself once you are in.",
        signingInHelp: "If it did not open, use the link shown in the terminal.",
        showTerminal: "Show the terminal",
        loginTitle: "You need to log in to Claude",
        loginText: "Elio uses your Claude account. The browser will open so you can accept the access.",
        login: "Log in",
        retry: "Try again",
        missingTitle: "Claude Code was not found",
        missingHelp: "Install it, or say where it is in the settings.",
        failedTitle: "That did not work",
        openSettings: "Open settings",
        stepName: "Step {n}: {title}",
        endName: "End",
        stepCount: "Step {n} of {total}",
        showMore: "Show {n} more",
        show: "Show",
        whatTitle: "What it does",
        whyTitle: "Why",
        checkTitle: "Try it",
        checkExpert: "Watch out for this",
        connections: "What it connects to",
        alsoIn: "The same idea, also in",
        compare: "See before and after",
        endTitle: "End of the tour",
        checks: "Before you accept it, try this",
        unexplained: "Changes the tour did not explain",
        outside: "Files left out of the tour ({n})",
        otherLevel: "See it at another level",
        regenerate: "Generate this tour again",
        leave: "Leave",
        stale: "You have edited these files since the tour was generated.",
        refresh: "Update",
        previous: "Previous",
        next: "Next",
        finish: "Finish",
    },
};

export type Text = typeof en;

const es: Text = {
    host: {
        reading: "Leyendo los cambios",
        preparing: "Preparando el recorrido",
        noRepo: "Abre una carpeta que esté en un repositorio de git.",
        onlyOmitted: "Solo han cambiado ficheros que no se explican (claves, generados o binarios).",
        nothing: "No hay cambios que explicar aquí.",
        pickCommit: "¿Qué commit quieres que te explique?",
        fromWorking: "Cambios sin commit",
        fromCommit: "Commit {sha}",
        fromBranch: "Rama frente a {base}",
        cannotOpen: "No se puede abrir {path}. Puede que ya no exista.",
        compare: "{file} (antes y después)",
        loginTerminal: "Iniciar sesión en Claude",
        loginUnfinished: "El inicio de sesión no se ha completado. Vuelve a intentarlo.",
    },
    errors: {
        claudePathMissing: "No existe {path}. Revisa el ajuste elio.claudePath.",
        claudeMissing: "No encuentro Claude Code en este ordenador.",
        notLoggedIn: "Claude Code no tiene la sesión iniciada.",
        unreadable: "Claude ha devuelto algo que no se entiende: {text}",
        empty: "respuesta vacía",
        failed: "Claude no ha podido generar el recorrido: {text}",
        timeout: "Claude ha tardado demasiado. Prueba con un cambio más pequeño.",
        cancelled: "Cancelado",
        noSteps: "La respuesta no contiene ningún paso que se corresponda con los cambios.",
    },
    panel: {
        levels: {
            simple: ["Sencillo", "Qué cambia al usarlo, sin código"],
            newcomer: ["Nuevo aquí", "Cómo encajan las piezas del proyecto"],
            expert: ["Experto", "Contratos, casos límite y riesgos"],
        },
        levelGroup: "Nivel de detalle",
        why: {
            conversation: "Lo pediste tú",
            commit: "Lo dice el commit",
            code: "Lo dice el código",
            inferred: "Deducido, sin confirmar",
        },
        omitted: {
            secret: "puede contener claves",
            generated: "generado automáticamente",
            binary: "no es texto",
            "too-big": "no cabía",
            "no-content": "sin cambios de contenido",
        },
        noRepo: "Abre una carpeta que esté en un repositorio de git para empezar.",
        howMuch: "¿Cuánto detalle quieres?",
        whatToExplain: "¿Qué te explico?",
        working: "Lo que aún no está en un commit",
        oneFile: "1 fichero en {repo}",
        manyFiles: "{n} ficheros en {repo}",
        noPending: "Ahora mismo no hay nada pendiente",
        lastCommit: "El último commit",
        wholeBranch: "Toda la rama",
        branchDetail: "{branch} frente a {base}",
        otherCommit: "Otro commit",
        otherCommitDetail: "Elegir de la lista",
        privacy: "El cambio se envía a Claude con tu cuenta. Los ficheros de claves, como .env, se quedan fuera.",
        slow: "Con cambios grandes puede tardar unos minutos. Puedes seguir trabajando.",
        cancel: "Cancelar",
        back: "Volver",
        signingInTitle: "Termina en el navegador",
        signingIn: "Acepta el acceso en la página de Claude que se ha abierto. El recorrido seguirá solo en cuanto entres.",
        signingInHelp: "Si no se ha abierto, usa el enlace que sale en la terminal.",
        showTerminal: "Ver la terminal",
        loginTitle: "Falta iniciar sesión en Claude",
        loginText: "Elio usa tu cuenta de Claude. Se abrirá el navegador para que aceptes el acceso.",
        login: "Iniciar sesión",
        retry: "Reintentar",
        missingTitle: "No encuentro Claude Code",
        missingHelp: "Instálalo, o indica dónde está en los ajustes.",
        failedTitle: "No ha salido bien",
        openSettings: "Abrir ajustes",
        stepName: "Paso {n}: {title}",
        endName: "Final",
        stepCount: "Paso {n} de {total}",
        showMore: "Ver {n} más",
        show: "Ver",
        whatTitle: "Qué hace",
        whyTitle: "Por qué",
        checkTitle: "Compruébalo",
        checkExpert: "Ojo con esto",
        connections: "Con qué conecta",
        alsoIn: "La misma idea, también en",
        compare: "Ver antes y después",
        endTitle: "Fin del recorrido",
        checks: "Antes de darlo por bueno, prueba esto",
        unexplained: "Cambios que el recorrido no ha explicado",
        outside: "Ficheros fuera del recorrido ({n})",
        otherLevel: "Verlo con otro nivel",
        regenerate: "Volver a generar este recorrido",
        leave: "Salir",
        stale: "Has editado estos ficheros después de generar el recorrido.",
        refresh: "Actualizar",
        previous: "Anterior",
        next: "Siguiente",
        finish: "Terminar",
    },
};

export const TEXT: Record<Language, Text> = { en, es };

export type Values = Record<string, string | number>;

export function fill(template: string, values: Values = {}): string {
    return template.replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));
}

/** The setting wins; "auto" follows the editor, with English for any language without texts. */
export function pickLanguage(setting: string, editorLanguage: string): Language {
    if (setting === "en" || setting === "es") return setting;
    return /^es\b/i.test(editorLanguage) ? "es" : "en";
}

/** An error the user can read in their language. Its own message is in English, for the terminal. */
export class ElioError extends Error {
    constructor(
        private readonly code: keyof Text["errors"],
        private readonly values: Values = {},
    ) {
        super(fill(en.errors[code], values));
    }

    in(language: Language): string {
        return fill(TEXT[language].errors[this.code], this.values);
    }
}
