# 0122 — Mira de tokens sincronizada

## Contexto

Até agora, a marcação de alvo em tokens era apenas local no renderer (`TableScreen`), acionada só por duplo clique direito ou pelo HUD do token, com um único retículo vermelho fixo e sem visibilidade para os demais jogadores da mesa.

O usuário pediu para trazer os mesmos métodos de mira do módulo **Smart-Target** (modos `Alt+Clique` e `Sempre mirar` para jogadores, comportamento `Padrão`/`Fixo` com `Shift`, mira por gabarito de área com `Alt+Clique`, atalho `Alt+C` / botão para limpar alvos, retículos personalizáveis incluindo imagem customizada e indicadores/retratos dos alvos de outros jogadores).

Como o Smart-Target é licenciado sob GPL-3.0 (copyleft forte) e este projeto é MIT, o usuário optou por uma **implementação limpa (clean-room) sob MIT** reproduzindo os mesmos métodos de interação e estilos visuais, com **sincronização multiplayer completa** via Host.

## Decisão

1. **Protocolo (`PROTOCOL_VERSION = 80`) e Host:**
   - Novo `Intent` `token.target` (`{ tokenIds: string[] }`), validado no Host (todos os tokens precisam existir; jogadores não podem mirar tokens ocultos).
   - Novo campo efêmero `targets: Record<playerId, tokenId[]>` em `SessionState` (não gravado em `<campanha>.db`).
   - `removeToken` limpa automaticamente o token removido das listas de alvos de todos os jogadores.
   - `visibility.ts` filtra `targets` em snapshots e patches para que jogadores só recebam alvos de tokens visíveis a eles.
2. **Interação e visual (`src/renderer/src/canvas/targeting.ts`, `MapStage.ts`, `tokenRenderer3d.ts`):**
   - Modos de clique: `Padrão`, `Alt+Clique` (padrão) e `Sempre mirar` (clique esquerdo em token alheio para jogadores; `Alt+Clique` em tokens próprios ou pelo mestre).
   - Comportamento de seleção: `Padrão` (substitui alvos anteriores; `Shift` acumula) ou `Fixo` (`Sticky`, alterna sem soltar os outros; `Shift` substitui).
   - Mira por área: `Alt+Clique` sobre um gabarito de área no mapa 2D mira os tokens dentro dele (respeitando `Padrão`/`Fixo` e `Shift`).
   - Limpar alvos: botão na barra do mapa e atalho `Alt+C`.
   - Retículos do jogador local: `Setas padrão`, `Mira 1`, `Mira 2`, `Alvo 1`, `Alvo 2`, `Mira aprimorada` e `Imagem personalizada` (arquivo local em `data:` URL compatível com a CSP do Electron), com cor por disposição, cor personalizada ou cor do jogador.
   - Indicadores de outros jogadores no 2D: bolinhas coloridas ou retratos circulares (retrato da ficha ou imagem do token), com posição (`Topo`/`Base`, `Esquerda`/`Direita`/`Centro`), opção de manter dentro do token, tamanho, espaçamento, escala, deslocamento e borda.
3. **Preferências locais:** salvas em `localStorage` (`vtt.targetingSettings`) e ajustáveis no painel `TargetHudControls` na barra do mapa (2D e 3D).

## Consequências

- Todos os jogadores na mesa veem em tempo real quem está mirando qual token sem vazar tokens ocultos ou na névoa de guerra.
- O projeto permanece integralmente sob a licença MIT (com o SRD em CC-BY 4.0).
