# 0379 — Limpeza de protocolo e envio de vídeo por jogadores

## Contexto

Uma revisão de código e documentação obsoletos identificou divergências acumuladas no protocolo de rede (`src/shared/protocol/messages.ts` e `docs/network-protocol.md`):

1. `IntentResultSchema` ainda declarava `status: 'pending_gm'`, `IntentRejectCodeSchema` declarava `invalid_intent` e `gm_rejected`, e `ErrorCodeSchema` declarava `not_ready`. Nenhum deles era produzido pelo `SessionExecutor` ou pelo `HostServer` (aprovações do mestre passaram a usar propostas explícitas no estado da sessão), mas exigiam ramos defensivos em `HostClient` e em mais de uma dúzia de componentes da tela.
2. A importação de mídia visual (`importAsset` em `src/main/index.ts`) passou a aceitar `video/webm` e `video/mp4`, e `AssetChunk` já servia esses formatos, mas `ImportedAsset.mime`, `AssetUploadChunkSchema`, `TableController.uploadAsset`, `HostClient.uploadAsset` e `HostServer` ainda restringiam envios de jogadores a `image/*`, causando erro ao importar vídeos conectado como jogador.

## Decisão

- Incrementar `PROTOCOL_VERSION` de `304` para `305`.
- Remover os estados e códigos de erro mortos do protocolo (`pending_gm` de `IntentResultSchema`, `invalid_intent` e `gm_rejected` de `IntentRejectCodeSchema`, `not_ready` de `ErrorCodeSchema`) e retirar o temporizador adicional de `pending_gm` no `HostClient` (substituindo a parte correspondente da nota 0152; o prazo de 30 s por `Intent` permanece).
- Ampliar `AssetUploadChunkSchema`, `ImportedAsset.mime`, `TableController.uploadAsset`, `HostClient.uploadAsset` e a verificação no `HostServer` para aceitar `video/webm` e `video/mp4` via `sniffVisualMime`, mantendo paridade com `importAsset` e `AssetChunk`.
- Reconciliar `docs/network-protocol.md` com os schemas reais em `src/shared/protocol/`.

## Consequências

- Clientes e Hosts precisam estar na versão `305` do protocolo.
- Jogadores conectados podem enviar vídeos WebM/MP4 importados ao Host pelo mesmo fluxo seguro de chunks e validação por assinatura de bytes (`sniffVisualMime`).
- Elimina código morto no cliente de rede e nos componentes React que tratavam `pending_gm`.
