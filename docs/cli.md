# CLI `ygg`

O `ygg` é o comando que os agentes usam para conversar e organizar o trabalho. Ele já vem pronto nos terminais abertos pelo Yggdrasil e não funciona fora deles, com exceção de `ygg debug`, que mostra o diagnóstico.

Rode `ygg help` para ver o resumo. Coloque entre aspas nomes e textos com espaços.

Alguns comandos usam um nome diferente do que aparece na tela:

| Comando | Na tela |
|---|---|
| `ygg workspace` | Projeto |
| `ygg floor` | Frente. O "térreo" das mensagens é a Principal |
| `ygg partitura` | Equipe salva |
| `ygg band` | Grupo |
| `ygg portal` | Navegador |

## Quem pode o quê

- **Conversar:** `ask` e `reuniao` alcançam qualquer agente do mesmo projeto. Para falar com outro projeto, é preciso dizer o motivo.
- **Controlar:** ver a tela, enviar teclas, dispensar, conectar e mexer em notas ou navegadores só vale para o que está ligado ao agente no canvas.
- **Gestor:** alcança tudo no próprio projeto. Só ele gerencia rotinas, cria ou renomeia projetos e cria, traz de volta ou exclui frentes.

## Conversar

| Comando | O que faz |
|---|---|
| `ygg list` | Lista agentes, notas e grupos ao alcance |
| `ygg ask "Nome" "pedido"` | Envia um pedido e espera a resposta |
| `ygg ask "Nome" "pedido" --timeout 120` | Espera no máximo 120 segundos |
| `ygg ask --batch '{"Ana":"...","Beto":"..."}'` | Pergunta a vários ao mesmo tempo e devolve JSON |
| `ygg ask "Nome" --raw "texto\n"` | Envia teclas cruas |
| `ygg check "Nome"` | Mostra a tela atual do agente |
| `ygg reuniao "Assunto" "Ana" "Beto"` | Convoca uma reunião de 2 a 6 agentes |
| `ygg especialista "assunto"` | Mostra quem entende mais do assunto |
| `ygg notify "mensagem"` | Envia uma notificação para o usuário |

Sem `--timeout`, o `ask` espera até a resposta chegar. Se o tempo acabar, o outro agente continua trabalhando: use `ygg check` em vez de reenviar.

No `--raw`, use `\n` para Enter, `\t` para Tab, `\e` para Esc e `\xNN` para um byte. Por exemplo, `\x03` é Ctrl+C.

Para falar com outro projeto:

```powershell
ygg ask "Nome@Projeto" "pedido" --porque "especialidade que falta aqui"
```

O pedido é recusado se alguém do próprio projeto for mais qualificado no assunto. Use `--a-pedido` só quando o usuário mandou falar com aquele agente.

## Notas

| Comando | O que faz |
|---|---|
| `ygg note create "conteúdo" --name "Nome" --color blue` | Cria uma nota |
| `ygg note read "Nota" [linha] [quantidade]` | Lê a nota, com linhas numeradas |
| `ygg note write "Nota" "conteúdo"` | Troca todo o conteúdo |
| `ygg note edit "Nota" "antigo" "novo"` | Troca um trecho, que precisa ser único |
| `ygg note delete "Nota"` | Remove a nota |
| `ygg note stack "Nota" "Fichário"` | Guarda a nota em um fichário |
| `ygg note unstack "Nota"` | Tira a nota do fichário |

Cores: `yellow`, `orange`, `pink`, `purple`, `blue`, `green` e `gray`. O `create` também aceita `--stack "Fichário"`. Uma nota travada não pode ser editada.

## Equipe

| Comando | O que faz |
|---|---|
| `ygg preset list` | Lista os tipos de terminal disponíveis |
| `ygg recruit "Nome"` | Cria um agente ligado a você |
| `ygg recruit --replace "Nome" --preset codex` | Troca o programa e mantém a posição e as ligações |
| `ygg dismiss "Nome"` | Encerra o processo e remove o terminal |
| `ygg connect "A" "B"` | Liga dois itens do canvas |
| `ygg arrange "Nome" --name "Novo" --color "#30D158"` | Muda nome ou cor |

O `recruit` aceita `--preset`, `--role`, `--dir`, `--command`, `--color`, `--floor` e `--account`. Só o gestor muda o nome ou a cor de outro agente.

### Papéis

```text
ygg role list
ygg role show "Papel"
ygg role create "Papel" "instruções" [--scope current|global]
ygg role write "Papel" "instruções"
ygg role edit "Papel" "antigo" "novo" [--scope current|global]
ygg role assign "Agente" "Papel"
ygg role assign "Agente" --none
```

Atribuir ou remover um papel reinicia o agente, se ele estiver ligado.

### Grupos e equipes salvas

Um grupo junta agentes ligados entre si. Uma equipe salva pode ser colocada de novo em qualquer projeto.

```text
ygg band create "Grupo" ["Agente" ...] [--without-me]
ygg band add "Grupo" "Agente"
ygg band remove "Grupo" "Agente"
ygg band dissolve "Grupo"

ygg partitura list
ygg partitura create "Nome" ["Agente" ...]
ygg partitura insert "Nome"
ygg partitura delete "Nome"
```

## Rotinas (só o gestor)

```text
ygg routine list
ygg routine show "Rotina"
ygg routine create "Rotina" --command "texto" --daily 09:00
ygg routine edit "Rotina" --daily 10:00
ygg routine enable "Rotina"
ygg routine disable "Rotina"
ygg routine run "Rotina"
ygg routine delete "Rotina"
```

| Opção | Significado |
|---|---|
| `--every 30m` | Repete no intervalo. Um número sozinho vale minutos. O mínimo é 30 segundos |
| `--daily 09:00` | Todo dia |
| `--weekly mon,fri@09:00` | Nos dias escolhidos, com os nomes em inglês |
| `--once "2026-12-31 18:00"` | Uma vez |
| `--terminal "Nome"` | Terminal de destino. Sem isso, é o de quem criou |
| `--reminder` | Vira um lembrete na tela |
| `--count N` e `--until AAAA-MM-DD` | Limitam a repetição |
| `--pre-run "script"` | Roda um script no PowerShell antes. `{{output}}` no comando recebe a saída |
| `--no-skip-if-busy` | Dispara mesmo com o terminal ocupado |
| `--no-notify` | Não avisa o usuário |
| `--disabled` | Cria a rotina pausada |

Se houver duas rotinas com o mesmo nome, acrescente `--id` com o começo do identificador que aparece na lista.

## Navegador

O navegador do canvas é controlado por `ygg portal`. Ele precisa do Edge ou do Chrome instalado e só abre endereços `http` e `https`.

| Comando | O que faz |
|---|---|
| `ygg portal list` | Lista os navegadores ao alcance |
| `ygg portal open "Nome" URL` | Abre um navegador ligado a você |
| `ygg portal navigate "Portal" URL` | Vai para outro endereço |
| `ygg portal snapshot "Portal"` | Lista os elementos da página, como `e1` e `e2` |
| `ygg portal text "Portal"` | Lê o texto da página |
| `ygg portal click "Portal" e1` | Clica no elemento |
| `ygg portal fill "Portal" e2 "texto"` | Preenche o campo ou escolhe na lista |
| `ygg portal type "Portal" "texto"` | Digita onde está o cursor |
| `ygg portal press "Portal" Enter` | Aperta uma tecla ou atalho, como `ctrl+a` |
| `ygg portal screenshot "Portal" [full]` | Salva um PNG e mostra o caminho |
| `ygg portal back "Portal"` | Volta. Há também `forward` e `reload` |
| `ygg portal wait "Portal" 1000` | Espera, em milissegundos |

Rode `snapshot` de novo depois que a página mudar.

## Frentes

Uma frente é uma área separada para uma tarefa. Por padrão, cada frente nova usa uma worktree do Git, com branch própria.

```text
ygg floor list
ygg floor status "Texto" [--state working|blocked|review|done] [--progress 2/5]
ygg floor status --clear
ygg floor create "Nome" [--branch B] [--existing-branch] [--copy] [--no-git]
                 [--from PASTA] [--dir PASTA] [--pull-request N]
                 [--copy-ground] [--partitura P]
ygg floor land "Nome" [--into BRANCH] [--delete-branch] [--keep-floor]
ygg floor delete "Nome" [--keep-branch] [--keep-folder] [--force]
ygg floor set-dir "Nome" PASTA
```

Qualquer agente vê as frentes e atualiza o status da sua. O resto é do gestor, que também pode mudar o status de outra frente com `--floor`. O `land` traz o trabalho de volta à principal e para se houver algo sem commit na frente. Os comandos `land` e `delete` precisam ser rodados na principal.

Com `--pull-request`, se o pull request vier de um fork, os arquivos fora do Git não são copiados para a frente.

## Projetos

```text
ygg workspace list
ygg workspace create "Nome" --dir PASTA [--from "Origem"]
ygg workspace rename "Atual" "Novo"
```

A pasta precisa existir. Criar e renomear são ações do gestor. Com `--from`, o projeto novo copia a principal de outro.

## Problemas

`ygg debug` mostra o endereço do servidor, a identidade do terminal e se a conexão funciona. A chave não é exibida.

| Código de saída | Significado |
|---|---|
| 0 | Deu certo. Com `--batch`, confira os erros dentro do JSON |
| 1 | O comando falhou |
| 2 | O comando foi rodado fora de um terminal do Yggdrasil |
| 130 | Interrompido com Ctrl+C |

Se o `ygg` não estiver no caminho do Git Bash, use `"$YGG_CLI_SH"`.
