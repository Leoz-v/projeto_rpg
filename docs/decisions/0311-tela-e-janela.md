# 0311 — Preferências de tela e janela

## Contexto

A barra de menu nativa é útil principalmente no desenvolvimento e ocupa espaço durante o jogo. A janela inicial pequena desperdiçava a área útil do monitor. F11 alterna tela cheia, mas não havia um controle equivalente visível na mesa.

## Decisão

Abrir maximizado por padrão, sem entrar em tela cheia. Permitir iniciar em janela normal e ocultar a barra de menu por padrão, com escolhas locais persistidas em `app.db`. A seção Tela e janela das opções do VTT permite mostrar o menu em modo janela e alternar tela cheia. O cabeçalho também oferece um botão de tela cheia, sincronizado com F11 e os eventos nativos do Electron. Ao sair da tela cheia, a barra segue a preferência salva. Também permite ajustar a escala da interface (80%–150%) sem emitir comandos de zoom da cena, e lembrar o tamanho normal, a posição e o monitor da janela. A posição restaurada é limitada à área útil, com retorno ao monitor principal se o anterior estiver desconectado.

## Alternativas descartadas

- Remover o menu definitivamente, o que dificultaria seu uso no desenvolvimento.
- Usar tela cheia do DOM, que não representa a janela do Electron.

## Consequências

O main controla a janela que fez o pedido e valida alterações via IPC. As preferências usam chaves independentes na tabela settings existente, preservando o JSON do lobby; sem migração SQL ou alteração do protocolo da mesa. Nenhum ajuste é enviado ao Host ou a outros jogadores.

Os testes de janela nativa no Linux usam um gerenciador de janelas real (Openbox) sobre o Xvfb; os demais shards mantêm o ambiente anterior.
