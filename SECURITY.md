# Segurança

## Como avisar sobre uma falha

Não abra uma issue pública. Use o aviso privado do GitHub: na página do repositório, abra a aba **Security** e escolha **Report a vulnerability**.

Conte:

- a versão do Yggdrasil e do Windows;
- os passos para repetir o problema;
- o que uma pessoa mal-intencionada conseguiria fazer;
- uma sugestão de correção, se tiver.

Tire senhas, chaves e dados pessoais do relato. O projeto é mantido por voluntários e não promete prazo de resposta. As correções são feitas na versão mais recente.

## Como o Yggdrasil se protege

- O servidor atende só em `127.0.0.1`. Ele não foi feito para ficar exposto na rede.
- As rotas `/api/*` exigem um token, sorteado a cada execução.
- O servidor confere o `Host` de cada pedido e recusa alterações vindas de outra origem.
- Cada terminal recebe uma chave própria para usar a CLI `ygg`. Essa API recusa chamadas de navegador.
- Algumas ações delicadas, como excluir um projeto ou restaurar um backup, pedem uma confirmação de uso único que vale 120 segundos.
- A janela roda isolada, sem acesso direto ao Node.js. Das permissões de câmera e microfone, só o microfone é liberado, e apenas para a tela do próprio aplicativo.
- O navegador do canvas só abre endereços `http` e `https`, além da página em branco. Assim, ele não mostra arquivos do computador por `file:`.
- Links que saem do aplicativo só abrem no navegador se forem `http` ou `https`.
- As imagens próprias só podem ser PNG, JPEG ou WebP, conferidas pelo conteúdo do arquivo.
- Uma frente criada a partir do pull request de um fork não recebe os arquivos que estão fora do Git, como `.env`, configurações locais e dependências.
- O serviço de voz atende só em `127.0.0.1`, com uma senha sorteada a cada execução.

## O que você precisa saber

- **Os agentes agem com as suas permissões.** Um terminal do Yggdrasil é um terminal de verdade e pode ler, alterar e apagar o que você pode. O aplicativo não isola os agentes do computador.
- **Programas que já rodam no computador conseguem ler o token.** Ele está na página `http://127.0.0.1:8740/`. Qualquer programa local, inclusive um agente, pode ler essa página e usar toda a API. O token protege contra sites abertos no navegador, não contra programas locais.
- **As permissões da CLI organizam o trabalho, mas não são uma barreira de segurança.** Um agente que leia o token pode fazer pela API o que o `ygg` não deixaria. Só rode agentes em que você confia.
- **O código de um fork continua sendo de outra pessoa.** Os seus arquivos fora do Git não são copiados, mas a frente não é um ambiente isolado. Leia o código antes de instalar dependências ou rodar qualquer coisa nela.
- **As conversas podem sair do computador.** Cada agente de IA envia dados ao próprio fornecedor, conforme as regras dele.
- **A pasta de dados é sensível.** Ela guarda o histórico dos terminais, as notas, os backups e as pastas das contas extras. Não a publique nem a anexe a uma issue.
- **Os backups não têm senha.** São arquivos zip comuns.
- **Não defina `YGG_TOKEN` no uso normal.** Um token fixo é mais fraco que o sorteado, e a variável é herdada pelos terminais que o aplicativo abre.
