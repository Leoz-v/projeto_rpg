# 0270 — Confirmações com o visual do app

## Contexto

As 85 confirmações da tela usavam `window.confirm`, e a restauração de campanha, uma caixa do Electron: janelas do sistema operacional, com botões "OK" e "Cancelar" e fora do visual do app. Elas também congelavam a tela enquanto estavam abertas.

## Decisão

- `store/confirm.ts` recebe o pedido (`confirmAction` espera a resposta; `confirmThen` executa a ação se a pessoa aceitar), e `ConfirmDialog` desenha a pergunta.
- O botão que confirma leva o nome da ação. Quando ela apaga ou encerra algo, o botão é vermelho e o foco começa em "Cancelar". Esc cancela, e o foco volta a quem abriu a pergunta.
- `ConfirmDialog` usa um `<dialog>` modal do navegador, e não o `ModalDialog`: outros painéis já usam `<dialog>`, que fica acima de qualquer camada comum. Ele só existe enquanto há uma pergunta, fora do `#root`, para não atrapalhar o bloqueio da página pelo React Aria.
- A restauração de campanha tem duas etapas: `openRecovery` lê e confere o arquivo; `restoreRecovery` cria a cópia depois da resposta. O estado fica no processo main.
- Um teste impede a volta de `window.confirm`, `alert` e `prompt` na tela, inclusive em `tidy/`, que o lint não lê.

Continuam do sistema: abrir e salvar arquivos, os avisos de falha ao iniciar ou fechar o app, e a autorização da chave de um jogador, que é decidida fora da tela por segurança (nota 0254).

## Alternativas descartadas

- **`ModalDialog`:** apareceria atrás dos painéis abertos com `<dialog>`.
- **Um diálogo em cada componente:** repetiria 85 vezes o estado, o foco e o teclado.

## Consequências

- A tela não congela mais: a mesa pode mudar com a pergunta aberta. As ações usam os dados lidos no clique, como antes, e o Host confere a revisão.
- Abrir ou fechar a mesa cancela a pergunta aberta.
- Os testes de ponta a ponta respondem pelo botão (`confirm`, em `e2e/support/app.ts`).
