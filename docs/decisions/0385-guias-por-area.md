# 0385 — Guias por área no lugar de um `CLAUDE.md` único

## Contexto

O `CLAUDE.md` da raiz chegou a 55 KB. Ele entra inteiro no contexto do assistente em toda sessão, até nas tarefas que não tocam no código, e era um dos arquivos mais alterados do projeto. A maior parte resumia decisões de uma área só, já explicadas em `docs/decisions/`, em parágrafos longos que geravam conflitos entre PRs.

## Decisão

- A raiz guarda só o que vale para qualquer tarefa: princípios, arquitetura em resumo, licenças, comandos e convenções, com limite de 15 KB.
- Cada área tem um `CLAUDE.md` na própria pasta. O Claude Code o carrega ao ler arquivos dali. A raiz tem uma tabela que manda ler o guia da área, para quem usa outra ferramenta e para tarefas que atravessam o app.
- O texto foi movido sem mudar as regras. Os parágrafos longos viraram um item por decisão.
- Uma decisão nova atualiza o guia da área, em uma ou duas frases com o número da nota.

## Alternativas descartadas

- **Importar os guias na raiz com `@arquivo`:** o conteúdo voltaria a entrar em toda sessão.
- **Mover tudo para `docs/`:** nada seria carregado sozinho ao trabalhar na área.
- **Apagar os resumos e deixar só as notas:** as notas contam a história de cada decisão; achar o estado atual exigiria ler várias.

## Consequências

- Uma sessão começa com menos de um quarto do texto anterior.
- Uma tarefa que atravessa áreas carrega mais de um guia, mas só os necessários.
- PRs abertos que mudam o `CLAUDE.md` da raiz precisam levar o trecho para o guia da área.
- O limite de tamanho depende da revisão; não há verificação automática.
