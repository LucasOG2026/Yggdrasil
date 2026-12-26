# Como contribuir

Obrigado pelo interesse no Yggdrasil. Correções, ideias, testes e melhorias na documentação são bem-vindos.

## Antes de começar

- Para um erro ou uma ideia, abra uma issue usando um dos modelos.
- Para uma mudança grande, converse em uma issue antes de escrever o código.
- Falha de segurança não vai em issue pública. Veja [SECURITY.md](SECURITY.md).

## O que você precisa

- Windows. O aplicativo hoje só funciona nele, porque os terminais usam o ConPTY.
- Node.js 22.12 ou mais novo.
- Git, usado pelas frentes e por parte dos testes.
- Edge ou Chrome, se for mexer no navegador do canvas.

## Rodar o projeto

```powershell
npm ci
npm start
```

| Comando | O que faz |
|---|---|
| `npm start` | Compila e abre o aplicativo |
| `npm run demo` | Compila e sobe só o servidor, com dados de exemplo, em `http://127.0.0.1:8750` |
| `npm run build` | Compila o processo principal e a CLI `ygg` |
| `npm run typecheck` | Confere os tipos do TypeScript |
| `npm test` | Roda os testes |
| `npm run dist` | Gera o instalador na pasta `release` |

A demonstração usa uma pasta de dados separada, dentro da pasta temporária do sistema. Ela não liga agentes nem gasta tokens. É o melhor jeito de mexer na tela sem tocar nos seus dados.

Para fotografar uma vista sem abrir janela, deixe a demonstração aberta e rode:

```powershell
npx electron scripts/vista.cjs linhas pasta-das-fotos 17 escuro
```

O arquivo `resources/cli/ygg.js` é gerado pela compilação. Edite `src/cli/ygg.ts`.

## Testes

Os testes ficam em `tests/` e usam uma pasta de dados temporária. Eles abrem terminais de verdade e rodam um arquivo por vez, então podem demorar.

Para pular os testes que abrem um navegador:

```powershell
$env:YGG_SKIP_BROWSER = "1"
npm test
```

Há também um teste de ponta a ponta contra um Yggdrasil já aberto. Ele cria um projeto de teste nessa instalação. A porta padrão é 8740:

```powershell
node scripts/e2e.cjs 8740
```

## Regras do código

- Escreva textos de tela, comentários e documentação em português do Brasil simples.
- Siga o estilo do arquivo que você está editando.
- Na interface, texto vindo de dados entra por `textContent`, nunca por `innerHTML`.
- O aplicativo é **o Yggdrasil**, e as telas são **Mundo** e **Oficina**. Na tela, use Projeto, Frente, Principal, Equipe salva, Grupo e Navegador. A CLI mantém os nomes que já tem.
- Use as cores e os tamanhos de letra de `src/renderer/css/tema.css`. A pessoa escolhe a cor do fundo, então teste em claro e escuro.
- Uma vista nova segue o contrato de [LEIA.md](src/renderer/js/vistas/LEIA.md).
- No Mundo, estado de trabalho, moeda e medalha só aparecem quando aconteceram de verdade. O que é enfeite deve ser descrito como enfeite em [docs/mundo.md](docs/mundo.md).
- Evite dependência nova. Se precisar de uma, explique o motivo no pull request e atualize [CREDITOS.md](CREDITOS.md). Se ela for distribuída com o aplicativo, inclua a licença em [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).
- Não inclua senhas, chaves, dados pessoais nem caminhos do seu computador.
- Se mudar um comando, uma variável ou uma pasta, atualize o documento em `docs/`.

A organização do código está em [docs/arquitetura.md](docs/arquitetura.md).

## Enviar um pull request

1. Crie uma branch a partir da principal.
2. Faça uma mudança por pull request.
3. Rode `npm run typecheck` e `npm test`.
4. Preencha o modelo do pull request. Se a tela mudou, inclua uma imagem.

O GitHub confere os tipos, a compilação e os testes em cada pull request.

Ao contribuir, você concorda que o seu código seja distribuído pela [licença MIT](LICENSE) do projeto.
