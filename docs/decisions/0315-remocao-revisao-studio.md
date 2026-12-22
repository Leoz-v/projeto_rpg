# 0315 — Remoção de uma revisão do Studio

Desativar afeta uma mesa. Remover apaga a revisão da biblioteca da instalação.
O mestre confirma o identificador antes de enviar o pedido por IPC local.

O Host recusa a remoção durante operações com pacotes e quando a revisão
está ativa na mesa em memória. Confere ainda os descritores de cada campanha
indexada em modo somente leitura, inclusive as que usam a coluna de pacotes
da versão de desenvolvimento. A consulta não abre a mesa nem executa
migrações. Arquivos ausentes, corrompidos ou de versão desconhecida
impedem a remoção.

Na transação da biblioteca, travas de outras revisões instaladas também
impedem a operação. A cascata existente remove os registros e o índice de
imagens daquela revisão. Os bytes do AssetStore podem servir a outras
campanhas, cópias ou revisões e permanecem no cache. Uma reinstalação
reconstrói o índice. O protocolo da mesa e os schemas SQLite continuam iguais.
