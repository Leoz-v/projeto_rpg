# 0304 - Lint completo com processos isolados

## Contexto

Com o crescimento dos programas TypeScript, o ESLint com regras tipadas
esgotou o heap de 4 GiB em Windows e Linux antes de concluir a verificação.
A nota 0249 mantém a necessidade de conferir todo o workspace sem cache na CI.

## Decisão

Executar o mesmo ESLint e a mesma configuração em processos sequenciais,
separando motor, main/preload/shared, renderer e o restante do workspace.
Cada processo libera sua memória antes do próximo; o grupo restante inclui
todos os caminhos não cobertos pelos primeiros três. O modo local mantém
cache de conteúdo por grupo; o modo completo não usa cache. Qualquer falha
de um grupo torna o comando inteiro malsucedido.

## Alternativas descartadas

Aumentar o heap, desligar regras tipadas, ignorar arquivos ou repetir o lint
não resolve a retenção acumulada de programas durante a verificação.

## Consequências

A mesma cobertura e os mesmos erros são preservados; a memória de pico é
limitada por grupo, sem alterar o workflow da CI nem da release.
