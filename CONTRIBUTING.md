# Como contribuir

Valeu por ajudar! O objetivo do projeto é um VTT **sólido e previsível**: poucas funcionalidades, mas bem testadas. Antes de começar, leia o [`CLAUDE.md`](CLAUDE.md), que tem os princípios e as convenções.

## Preparar o ambiente

### Requisitos

- **Node.js 22.13+.** O app roda no Node embutido no Electron (hoje o 24), e o CI testa nessa mesma versão; na sua máquina, qualquer versão a partir da 22.13 serve (o SQLite vem do Node).
- **pnpm** (qualquer versão recente). A versão do projeto está fixada em `packageManager` no `package.json`, e o próprio pnpm passa a usá-la sozinho dentro desta pasta:

  ```bash
  npm install -g pnpm        # ou: winget install pnpm.pnpm
  pnpm -v                    # dentro do projeto, mostra a versão fixada
  ```

  Quem já usa o Corepack não precisa mudar nada: ele também respeita o `packageManager`.

### Primeiros passos

```bash
pnpm install   # instala dependências (baixa também o binário do Electron)
pnpm exec install-electron
pnpm dev       # abre o app com hot reload
```

### Scripts

| Comando                         | O que faz |
|---------------------------------|-----------|
| `pnpm dev`                      | App em modo desenvolvimento |
| `pnpm test`                     | Todos os testes (Vitest) |
| `pnpm test:watch`               | Testes em modo observação (Vitest) |
| `pnpm test:e2e`                 | Build + testes de ponta a ponta (Playwright) |
| `pnpm --filter rules-engine test` | Só os testes do motor de regras |
| `pnpm typecheck`                | Checagem de tipos em todo o workspace |
| `pnpm lint`                     | ESLint com cache (inclui as fronteiras entre módulos) |
| `pnpm lint:full`                | ESLint completo, sem cache (o mesmo da CI) |
| `pnpm build`                    | Build e instalador local (electron-builder) |
| `pnpm build:unpack`             | Build empacotado sem gerar instalador (`--dir`) |

### Onde está cada coisa

- [`CLAUDE.md`](CLAUDE.md): visão geral, princípios, arquitetura e convenções. **Leia antes de contribuir.** A tabela "Guias por área" aponta o `CLAUDE.md` da pasta em que você vai mexer.
- [`docs/network-protocol.md`](docs/network-protocol.md): contrato das mensagens entre Host e clientes: o índice, com um arquivo por área em `docs/protocol/`.
- [`docs/effects-spec.md`](docs/effects-spec.md): catálogo de efeitos que o motor de regras entende.
- [`docs/decisions/`](docs/decisions/): registro das decisões de arquitetura.
- [`docs/historico/roadmap.md`](docs/historico/roadmap.md): histórico do projeto (o roadmap original está encerrado). As revisões estão em [`docs/historico/revisao-2026-11.md`](docs/historico/revisao-2026-11.md).

## Fluxo

1. Crie uma branch a partir da `main`: `feat/ficha-derivada`, `fix/handshake-timeout`, `docs/effects-spec`…
2. Faça mudanças pequenas e focadas, uma coisa por branch.
3. Vai mexer em algo que outra pessoa também pode estar mexendo (tokens, protocolo, banco)? Abra o PR cedo, como **rascunho**: quem vê o rascunho evita os mesmos arquivos ou espera.
4. **Atualize a branch** antes de abrir o PR, e todo dia enquanto ela durar. A `main` anda rápido, e uma branch parada vira conflito:

   ```bash
   git fetch origin
   git merge origin/main
   ```

5. **Números por último**, depois de atualizar a branch: `PROTOCOL_VERSION`, migração do banco e nota de `docs/decisions/` usam o próximo número livre da `main`. Uma migração nova vai sempre no **fim** da lista. O `pnpm next-numbers` mostra os próximos números livres, contando também os PRs abertos (precisa do `gh` com login). O Git não acusa duas notas com o mesmo número. Antes de abrir o PR, confira os identificadores (em Bash, com as alterações no índice):

   ```bash
   duplicates=$(git ls-files 'docs/decisions/*.md' | sed -n 's|^docs/decisions/\([0-9][0-9][0-9][0-9]\)-.*$|\1|p' | sort | uniq -d)
   if [ -n "$duplicates" ]; then
     printf 'Identificadores duplicados:\n%s\n' "$duplicates"
     exit 1
   fi
   ```

   A verificação também roda automaticamente na CI (`.github/workflows/ci.yml`) para impedir novas duplicidades.
6. Durante o trabalho, `pnpm check:changed` roda o typecheck, o lint e os testes ligados aos arquivos que mudaram, e só mostra o que falhou. Antes de abrir o Pull Request, rode tudo e deixe verde:

   ```bash
   pnpm typecheck && pnpm lint && pnpm test
   ```

   Mexeu na rede, na sessão ou numa tela? Rode também `pnpm test:e2e`: ele abre o app de verdade, com mestre e jogador em perfis temporários. As janelas abrem fora do monitor; para acompanhar um teste, defina a variável de ambiente `E2E_SHOW=1`. Para reproduzir localmente a renderização WebGL por software da CI, defina `E2E_SOFTWARE_GL=1` (SwiftShader). Em caso de falha, o relatório inclui capturas das janelas. Para gravar também as capturas intermediárias em `test-results/`, use `E2E_SCREENSHOTS=1`.

   O `pnpm lint` usa cache e só confere de novo os arquivos alterados. Mudou tipos compartilhados (schemas, protocolo)? Rode `pnpm lint:full`, o mesmo da CI, que confere tudo (notas 0249 e 0304). Para rodar só um arquivo de ponta a ponta: `pnpm exec electron-vite build` e depois `pnpm exec playwright test e2e/<arquivo>.spec.ts`.

7. Abra o PR para a `main` descrevendo **o quê** e **por quê**.
8. A CI (GitHub Actions) roda as mesmas verificações em Windows e Linux, e os testes de ponta a ponta no Linux (o Mac não é suportado, nota 0233). O PR só entra com tudo verde.

## Regras que não se negociam sem conversa

- **A ficha é sempre derivada** das escolhas; nunca edite valores finais à mão.
- **Regras de D&D só em `packages/rules-engine`**, que não importa `react`, `pixi.js`, `electron` nem `node:*` (o lint barra).
- **Contratos fechados:** precisa de uma nova mensagem de rede ou de um novo tipo de efeito? Primeiro atualize o arquivo da área em `docs/protocol/` ou `docs/effects-spec.md` no mesmo PR, depois o código.
- **Só conteúdo do SRD 5.2.1.** Nada copiado de livros oficiais fora do SRD; o resto é homebrew nosso.
- **TypeScript estrito:** sem `any` e sem `@ts-ignore`.
- Toda regra, condição, maestria ou efeito novo vem **com teste**.
- **Nos testes, tokens saem do `makeToken`** (`src/shared/protocol/test-fixtures.ts`), informando só o que importa. Um campo novo do token entra lá.

## Fichas Tidy

Edite `src/renderer/src/tidy` para mudanças nas fichas e `src/renderer/src/components/TidySheetHost.tsx` para integração com regras e estado da mesa. A ficha é compilada com o restante do renderer. `pnpm test src/renderer/src/tidy` roda só os testes da ficha; `pnpm test` também os inclui. Preserve os avisos e licenças dos assets importados.

## Como sai uma versão nova

Só o dono do repositório cria releases. No Claude Code, `/release X.Y.Z` segue estes passos e para antes de publicar.

1. Num PR, suba a `version` do `package.json` (SemVer: `0.2.0` → `0.3.0` para funcionalidades, `0.2.1` para correções) e escreva as notas para os jogadores em `docs/releases/X.Y.Z.md`, no formato da versão anterior. Mergeie.
2. Na `main` atualizada, crie e envie a tag com o mesmo número:

   ```bash
   git tag v0.3.0 && git push origin v0.3.0
   ```

3. O workflow `Release` cria o rascunho com essas notas, confere que a tag bate com o `package.json`, roda as verificações e sobe os instaladores (Windows e Linux) para um **rascunho** de release.
4. Espere o job `check` ficar verde (ele confere os 7 arquivos num rascunho só) e confira o rascunho no GitHub: os 7 arquivos (o `.exe` com o `.blockmap`, o `.AppImage`, o `latest.yml`, o `latest-linux.yml` e os dois `sourcemaps-*.tar.gz`) e as notas da versão. Só então publique: um build que termina depois da publicação não sobe os arquivos (o electron-builder só envia para rascunho). Para corrigir as notas depois da tag, edite-as pela página do GitHub: um `PATCH` pela API sem `tag_name` desliga o rascunho da tag. Se faltar algo, volte a release para rascunho (`gh release edit vX.Y.Z --draft=true`), rode de novo o job que faltou e publique outra vez. Publicada, os apps do grupo baixam a versão nova, que é instalada quando cada um fecha o app.

**Ler um erro relatado:** peça o texto de "Sobre" → "Copiar diagnóstico" (nota 0272). A tela do app instalado é minificada (nota 0266). Baixe da release o `sourcemaps-<versão>-<sistema>.tar.gz` da versão e do sistema de quem relatou, extraia numa pasta e rode `node scripts/resolve-stack.mjs <pasta> < erro.txt`. A saída mostra o arquivo e a linha originais.

## Licença das contribuições

Ao contribuir, você concorda que o seu código entra no projeto sob a [licença MIT](LICENSE), a mesma do resto do código. Conteúdo do SRD continua sob CC-BY 4.0 (ver [`NOTICE`](NOTICE)); homebrew do grupo que for para o repositório entra sob a MIT.

Os commits aparecem com o nome e o e-mail configurados no Git. Para não expor o seu e-mail num repositório público, use o endereço *noreply* do GitHub (Settings → Emails → "Keep my email addresses private") em `git config user.email`.

## Convenções

- **Código, identificadores e commits em inglês;** interface e documentação em português (pt-BR).
- **Mensagens de commit** no imperativo, com prefixo: `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`.
  Ex.: `feat(rules-engine): add set_base_ac effect`.
- **Decisões relevantes** (trocar biblioteca, mudar arquitetura) ganham uma nota em `docs/decisions/NNNN-titulo.md` e atualização no guia da área (o `CLAUDE.md` da pasta). O `CLAUDE.md` da raiz só muda quando a regra vale para o projeto inteiro (nota 0385).
- Mudou algo incompatível no protocolo ou no banco? Incremente `PROTOCOL_VERSION` no código e em `docs/network-protocol.md`, com uma linha em `docs/protocol/changelog.md` (um teste confere), ou acrescente uma migração em `src/main/db/` (nunca edite uma migração já publicada).
