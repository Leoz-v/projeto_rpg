# 0247 — Exportar e importar o homebrew em arquivo

## Contexto

O último passo da ferramenta de criação (nota 0231) é levar o homebrew de uma campanha para outra (nota 0084). O catálogo `content` (nota 0232) fica no `<campanha>.db` do Host. Recriar tudo à mão numa mesa nova, ou passar o conteúdo a um amigo que vai mestrar, não tinha caminho.

## Decisão

- **Um arquivo JSON** com `format: "vtt-homebrew"`, `version: 1`, a versão do app, a data e a lista de entradas `{ kind, definition }`. O id do registro, a revisão e o estado de publicação ficam de fora: são da campanha de origem.
- **Exportar** na seção "Exportar e importar" do Homebrew: o mestre marca as entradas (todas por padrão, agrupadas por tipo, itens inclusive) e escolhe onde salvar. O processo main lê as entradas do estado da mesa pelos ids, sem confiar em definições vindas da tela.
- **Importar** em duas etapas. O processo main abre o arquivo (até 16 MB), confere o envelope e valida cada entrada pelo schema do motor e pelas travas gerais. A tela mostra o que vai entrar, sem alterar a campanha. Uma entrada inválida ou repetida no arquivo fica de fora com o motivo, e as outras seguem. Um envelope inválido ou de uma versão mais nova recusa o arquivo.
- **Tudo entra como rascunho**, pelas intenções `content.create` e `content.update` de sempre, uma por entrada. O Host confere tudo de novo, e a publicação confere as referências: uma subclasse importada espera a classe ser publicada.
- **Mesmo identificador na campanha:** a entrada igual é pulada. A diferente pode ser pulada (padrão) ou substituir a da campanha, com a revisão atual. Substituir uma publicada pede confirmação, mantém publicada e confere as referências, como editar. Itens publicados não se substituem (nota 0197).

## Alternativas descartadas

- **Importar já publicado:** o mestre não revisaria o que entra na mesa, e as referências falhariam conforme a ordem do arquivo.
- **Uma intenção nova de importação em lote:** mudaria o protocolo sem ganho; as intenções existentes já validam e transmitem cada entrada.
- **Importar como cópia com outro identificador:** as referências entre entradas do arquivo (subclasse → classe, magia → criatura) quebrariam ou exigiriam renomear dentro das definições.
- **Exportar a campanha inteira:** fica nos extras futuros do roadmap; este arquivo é só o homebrew.

## Consequências

- O arquivo só leva o que o usuário criou na campanha dele; o app continua distribuindo só o SRD (princípio 6).
- Sem mudança de protocolo nem de banco. Os canais de IPC `content:export-homebrew` e `content:import-homebrew` são só do mestre da mesa.
- Fecha a ordem da ferramenta de criação.
