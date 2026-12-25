# Elio

Elio is a VS Code extension that explains code changes step by step, like the tutorial of a game. It opens each spot, lights up the lines that matter and tells you what they do, why they were changed and what they connect to.

The name comes from Helios, the sun: Elio puts light on the lines that matter and dims the rest.

![A tour open in the editor: the explanation on the left and the lines it talks about lit up on the right](docs/tour.png)

## How to use it

1. Open the Elio icon in the activity bar, or the graduation cap in the Source Control panel.
2. Pick a level:
   - **Simple**: what changes when you use the product, with no code.
   - **New here**: how the pieces of the project fit together.
   - **Expert**: contracts, edge cases and risks.
3. Pick what to explain: uncommitted work, the last commit, another commit or the whole branch.

Move with the buttons, or with the arrow keys when the panel has the focus.

Elio needs [Claude Code](https://claude.com/claude-code) and uses your own account, with no separate key. If you are not logged in, the panel takes you there. It works in VS Code and in Antigravity IDE.

## Language

The panel and the explanations are in English or Spanish. Elio follows the language of the editor, and `elio.language` lets you choose another one. Command names always follow the editor.

## Install

It is not in the marketplaces yet. Build it and install the file:

```
npm install
npm run package
code --install-extension elio-0.3.1.vsix
```

## Where the "why" comes from

A diff says what changed, but hardly ever why. Each step shows the source of its reason:

- **You asked for it**: it is in your Claude Code conversation about that change.
- **The commit says so** or **the code says so**: it is in the message or in a comment.
- **Deduced, not confirmed**: it is a guess by the AI.

Quotes are checked against the original. If one is not there, the reason is downgraded to "deduced". Links to places that do not exist are dropped, and the changes that no step explained are listed at the end.

## What is sent to Claude

The diff, the commit message, a few lines of the project that use what changed, and your messages related to the change (turn this last one off with `elio.useConversation`).

Files that usually hold secrets (`.env`, certificates, credentials), generated files and binaries are left out. A secret written inside a regular file would be sent.

## Limits of this version

- When a change is over about 180,000 characters, code goes in first, then tests, then documents. Whatever does not fit is listed at the end.
- It does not block commits or pushes.
- Conversations are only looked up among the Claude Code ones on this computer and for that same folder.

## Development

```
npm install
npm test              # engine
npm run test:vscode   # full tour in a separate VS Code
npm run package       # builds the .vsix
```

The engine (`src/core`) does not depend on VS Code and can be used from the terminal:

```
node out/cli.js --repo <folder> --commit <sha> --level simple|newcomer|expert --language en|es
```

Packaging needs Node.js 22 or later. To release, set the new version in `package.json`, then publish a GitHub release tagged
`v<version>`: [publish.yml](.github/workflows/publish.yml) tests, packages and publishes it to both stores without tokens.

## License

[MIT](LICENSE)

Elio is an independent project and is not affiliated with Anthropic.
