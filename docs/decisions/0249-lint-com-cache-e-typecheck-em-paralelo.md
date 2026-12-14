# 0249 — Lint com cache e typecheck em paralelo

## Contexto

O lint usa as regras do typescript-eslint que consultam os tipos e leva cerca de 2 minutos no projeto inteiro. O tempo se espalha pelos ~790 arquivos, sem um arquivo ou regra dominante: desligar as cinco regras mais caras baixou só para 86 s. O typecheck roda quatro projetos independentes um depois do outro, em cerca de 17 s. Os dois rodam várias vezes por tarefa, a cada correção.

## Decisão

- **`pnpm lint` usa o cache do ESLint** (`--cache --cache-strategy content`, em `node_modules/.cache/eslint/`): só os arquivos alterados são conferidos de novo. Repetir caiu de ~2 min para ~3 s.
- **`pnpm lint:full` confere tudo, sem cache.** A CI e o workflow de release usam este. Com cache, uma mudança de tipo num arquivo pode mudar o resultado de outro arquivo que não foi editado, e esse aviso só aparece no lint completo.
- **`pnpm typecheck` roda os quatro projetos em paralelo** (`scripts/typecheck.mjs`: main, renderer, e2e e motor), mostrando inteira a saída de quem falhar. Caiu de ~17 s para ~10 s.
- A pasta `.local/` (ignorada pelo git) sai do lint.

## Alternativas descartadas

- **Typecheck incremental do TypeScript (`--incremental`):** mais lento aqui. A primeira vez levou ~60 s, e repetir depois de mudar um arquivo levou ~18 s, por causa dos JSON grandes do SRD.
- **Lint em paralelo (`--concurrency`):** de 124 s para ~100 s, porque cada processo monta o próprio programa de tipos.
- **Desligar regras caras:** pouco ganho, e o custo só muda de regra.
- **TypeScript nativo (7):** fica para quando o typescript-eslint suportar a versão 7.

## Consequências

- Antes do PR, `pnpm lint` basta no dia a dia. Quem mudou tipos compartilhados (schemas, protocolo) roda `pnpm lint:full` para não esperar a CI.
- O tempo da CI quase não muda: quem segura a espera é o maior grupo dos testes de ponta a ponta.
