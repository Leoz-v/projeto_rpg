# 0307 — Seleção de pasta na importação do Studio

O exportador coloca o pacote dentro de uma pasta que também pode conter
o backup bruto e um resumo. O mestre pode selecionar o manifesto como antes
ou usar o seletor de pastas. Separar as duas ações permite que o diálogo
nativo abra no modo correto também no Windows.

O worker aceita somente `manifest.json` na raiz ou em `projeto_rpg/` e
refaz a resolução na instalação antes de conferir a revisão. Recusa links
e junções. Dois manifestos exigem a escolha explícita do arquivo. Não há
busca recursiva nem leitura do backup bruto. O modo de seleção é um
parâmetro opcional do IPC local, sem mudança no protocolo de rede.
