# 0123 — Porta 1-para-1 do `vision-5e` para as regras de visão e detecção

## Contexto

O motor de visão anterior (nota 0081) modelava apenas luz ambiente/fontes, Darkvision, Devil's Sight, Blindsight, Tremorsense, Truesight e a condição Blinded como percepção binária (`unseen` vs visto). Faltavam os demais sentidos e regras táticas da 5ª edição que o módulo open-source `dev7355608/vision-5e` modela bem: níveis de detecção (precisa vs imprecisa), audição baseada em Percepção Passiva e paredes de som, todos os modos de detecção de magias e traços (Detect Magic, Detect Evil and Good, Detect Poison and Disease, Detect Thoughts, Divine Sense, See Invisibility, Ethereal Sight, Life Sense, Blood Sense, Eyes of the Grave, Thermal Vision, Blindsense/Witch Sight legados), seleção de modo de visão no HUD, Modo Espectador e filtragem do Combat Tracker por detecção precisa.

## Decisão

Portar 1-para-1 a lógica do `vision-5e` respeitando os princípios do projeto:

1. **Regras puras no motor (`packages/rules-engine/src/engine/vision/`):**
   - Todos os **20 modos de detecção** (`lightPerception`, `basicSight`, `devilsSight`, `seeAll`, `blindsight`, `feelTremor`, `blindsense`, `hearing`, `bloodSense`, `detectEvilAndGood`, `detectMagic`, `detectPoisonAndDisease`, `detectThoughts`, `divineSense`, `etherealSight`, `eyesOfTheGrave`, `lifeSense`, `seeInvisibility`, `thermalVision`, `witchSight`), com níveis `NONE` / `IMPRECISE` / `PRECISE`, ordenação por `important` → `imprecise` → ativo → `sort`, delegação recursiva de visão precisa (`detectMagic`, `seeInvisibility`, `etherealSight`, `witchSight`) e filtros visuais.
   - Os **5 modos de visão** (`blindsight`, `darkvision`, `devilsSight`, `truesight`, `etherealness`) e seleção automática/manual para o HUD.
   - Derivação automática multilíngue (EN, PT-BR, DE, FR, ES) de traços, talentos e efeitos ativos (`matcher.ts`), incluindo fórmula de audição `max(0, 15 + 2.5 * (PP - 10))` ft, Ghostly Gaze (`unconstrainedRadiusFeet = 30`), Umbral Sight, Echolocation/Blind Senses + Deafened, Etherealness (teto 60 ft e sem emissão de luz no Plano Material) e status `inaudible`.
   - **Modo Espectador** (`spectator.ts`): quando todos os tokens com visão de um jogador estão derrotados, petrificados ou inconscientes, os tokens com visão dos demais jogadores passam a servir de fonte de visão.
2. **Solver compartilhado (`src/shared/collision/`, `src/shared/lighting-vision/`):**
   - `wallBlocksSound` e `wallBlocksSoundFromPoint` (direção invertida em paredes `one_way` para `hearing`).
   - `evaluateTokenDetectionByPlayer` combinando iluminação, prioridade de escuridão mágica, LOS de visão e som, e Ghostly Gaze.
3. **Protocolo e sessão (`PROTOCOL_VERSION` 80 → 81):**
   - Novos campos opcionais/com default em `TokenSchema` (`visionMode`, `visionStatuses`, `detectionLevel`, `detectionFilters`) e `MapFogSchema` (`spectatorMode`, padrão `true`).
   - Novas intenções `token.visionMode`, `token.visionStatus` e `fog.config.spectatorMode`.
   - Em `src/main/session/visibility.ts`, tokens detectados como `IMPRECISE` chegam anonimizados (`Desconhecido`, sem retrato/PV/condições) e ficam ocultos do Combat Tracker (`PRECISE` obrigatório).
4. **Renderer 2D (`src/renderer/`):**
   - Silhueta anônima (`?`) para detecção imprecisa e anéis/auras dos filtros de detecção em `MapStage.ts`.
   - Ghostly Gaze e Modo Espectador em `lighting-2d.ts` e `fog-render.ts`.
   - Seletor de modo de visão (quando ≥ 2 sentidos) e alternância rápida de status (`Inaudível`, `Etéreo`, `Escavando`, `Em chamas`) em `TokenHud.tsx`; alternância de Modo Espectador em `FogPanel.tsx`.

## Alternativas descartadas

- Implementar a lógica de detecção apenas no renderer: violaria o princípio de que o Host é a autoridade e as regras vivem só em `packages/rules-engine`.

## Consequências

- Jogadores só recebem a identidade completa de tokens percebidos com precisão; tokens ouvidos ou sentidos por Tremorsense/Detect/Divine Sense aparecem como marcadores anônimos com feedback visual correspondente e não vazam no Combat Tracker.
- `PROTOCOL_VERSION` sobe para `81`. Sem migração de banco necessária graças aos defaults nos schemas Zod.
