# Créditos e licenças

O Yggdrasil usa a [licença MIT](LICENSE). Ele existe graças aos projetos abaixo, que mantêm as próprias licenças.

Os textos completos das licenças do que é distribuído com o aplicativo estão em [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt). Esse arquivo também acompanha o instalador.

## Dependências do aplicativo

| Projeto | Versão | Licença |
|---|---|---|
| [Electron](https://github.com/electron/electron) | 45.8.2 | MIT |
| [node-pty](https://github.com/microsoft/node-pty) | 1.1.0 | MIT |
| [node-addon-api](https://github.com/nodejs/node-addon-api), usado pelo node-pty | 7.1.1 | MIT |
| [@xterm/headless](https://github.com/xtermjs/xterm.js) | 6.0.0 | MIT |
| [ws](https://github.com/websockets/ws) | 8.23.4 | MIT |

O Electron inclui o Chromium, o Node.js e outros componentes, cada um com a sua licença. O node-pty inclui o winpty, o ConPTY e o OpenConsole, todos MIT.

## Incluídos em `src/renderer/vendor`

| Arquivos | Projeto | Licença |
|---|---|---|
| `three.module.min.js` | [three.js](https://github.com/mrdoob/three.js) 0.169.0 | MIT, em `three.LICENSE.txt` |
| `xterm.js` e `xterm.css` | [xterm.js](https://github.com/xtermjs/xterm.js) e os complementos Fit, Search, Unicode 11, Web Links e WebGL | MIT, em `xterm.LICENSE.txt` |
| `cm/` | [CodeMirror 6](https://codemirror.net/) e Lezer, com o suporte a linguagens e o tema One Dark | MIT, em `cm/LICENSE.txt` |
| `fonts/schibsted.ttf` | [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk), distribuída pelo [Google Fonts](https://github.com/google/fonts/tree/main/ofl/schibstedgrotesk) | SIL OFL 1.1, em `fonts/SCHIBSTED-LICENSE.txt` |
| `fonts/geist-mono.woff2` | [Geist Mono](https://github.com/vercel/geist-font) | SIL OFL 1.1, em `fonts/GEIST-LICENSE.txt` |

## Ferramentas de desenvolvimento

| Projeto | Versão | Licença |
|---|---|---|
| [electron-builder](https://github.com/electron-userland/electron-builder) | 26.18.1 | MIT |
| [esbuild](https://github.com/evanw/esbuild) | 0.28.2 | MIT |
| [Vitest](https://github.com/vitest-dev/vitest) | 4.1.12 | MIT |
| [TypeScript](https://github.com/microsoft/TypeScript) | 5.9.3 | Apache 2.0 |
| [DefinitelyTyped](https://github.com/DefinitelyTyped/DefinitelyTyped) (`@types/node` e `@types/ws`) | 22.10.2 e 8.5.13 | MIT |

As dependências indiretas estão em `package-lock.json`, com a licença de cada uma.

## Voz opcional

Estes itens não acompanham o Yggdrasil. Quem instala a voz baixa cada um da fonte original.

| Projeto | Licença |
|---|---|
| [Whisper large-v3-turbo](https://huggingface.co/openai/whisper-large-v3-turbo) | MIT |
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) | Apache 2.0 |
| [kokoro](https://pypi.org/project/kokoro/) (pacote Python) | Apache 2.0 |
| [Transformers](https://github.com/huggingface/transformers) | Apache 2.0 |

PyTorch, NumPy, Accelerate e as dependências indiretas têm licenças próprias, disponíveis na página de cada projeto.

## Marcas

Claude Code, Codex, Gemini, OpenCode, Ollama, Windows, Edge, Chrome e os demais nomes pertencem aos seus donos. O Yggdrasil não é um produto oficial dessas empresas.
