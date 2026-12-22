# 0305 — Recuperação de campanha com pacotes ativos

O JSON de emergência guarda apenas os descritores dos pacotes. Em outro
computador, o Host precisa dos fragmentos exatos antes de abrir a mesa.
Preservamos essa saída de emergência mesmo quando há arquivos ausentes.
Em Sessão, o mestre pode gerar uma cópia portátil das regras e da arte.

O arquivo começa com `VTT-BACKUP-1\n` em ASCII e os 32 bytes do SHA-256 do
JSON de recuperação v1. Seguem blocos com tamanho uint32 big-endian e bytes
originais. Primeiro vem o JSON, depois os fragmentos na ordem dos descritores
e, por fim, as imagens únicas em ordem lexicográfica de hash. Não há caminhos
de extração. O worker lê um bloco por vez e recusa sobras. O arquivo tem
limite de 8 GiB, com até 128 MiB para o JSON e os limites individuais já
usados pela mesa para regras e mídia.

Na prévia, o worker confere estado, fragmentos, catálogo, travas de dependência
e imagens sem gravar. A confirmação fixa o hash do estado. O worker relê a
cópia e confere os bytes de cada hash antes de reutilizar ou gravar o asset.
Só depois o lobby cria outra campanha. Uma falha tardia pode deixar assets
válidos no cache, sem substituir a campanha original. Os hashes detectam
alterações e corrupção, sem autenticar a origem.

Copiar o banco da biblioteca levaria documentos privados de outros pacotes.
Incluir imagens em base64 no JSON ampliaria o consumo de memória e impediria
a recuperação de campanhas grandes. O formato separado preserva o protocolo,
os bancos e a recuperação JSON v1.
