# 0233 — Sem suporte ao Mac

## Contexto

A CI verificava cada PR em Ubuntu, Windows e macOS, e a release gerava os instaladores das três plataformas (nota 0048). O macOS era o job mais demorado e, com frequência, nenhuma máquina do GitHub pegava a tarefa: o job ficava 15 minutos na fila e era cancelado sem rodar. Em 14/12/2026 isso aconteceu três vezes seguidas no build da release 0.7.0 e travou a CI da `main`. Sem certificado pago, o Mac também não tinha atualização automática. O app é feito para um grupo de amigos, e nenhum deles usa Mac.

## Decisão

Pedido do usuário (14/12/2026): o Mac deixa de ser suportado.

- A CI verifica em Ubuntu e Windows; os testes de ponta a ponta continuam só no Linux.
- A release gera Windows e Linux. O job `check` confere 5 arquivos: o `.exe` com o `.blockmap`, o `.AppImage`, o `latest.yml` e o `latest-linux.yml`.
- Sai a seção `mac` do `electron-builder.yml` e o aviso "No Mac, baixe à mão" do atualizador.
- A regra de proteção da `main` deixa de exigir o check `verify (macos-latest)`.

## Alternativas descartadas

- **Manter o macOS só na release:** o build ainda atrasaria e falharia a cada versão, para ninguém usar.
- **Tirar o macOS da CI e mantê-lo na release:** sem verificação, o build sairia sem garantia.

## Consequências

- O código não depende de plataforma, e o `pnpm dev` continua funcionando num Mac, mas sem garantia da CI nem instalador.
- O comportamento padrão do Electron no Mac (o app segue aberto ao fechar a janela) fica no código; não atrapalha as outras plataformas.
- Voltar a suportar o Mac exige uma nota nova: a matriz da CI e da release, a seção do `electron-builder`, o check obrigatório e o aviso de atualização manual.
