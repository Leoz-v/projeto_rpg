# 0332 — Preparação de combate pela ficha de encontro

O combate da ficha Quadrone usa uma tabela e uma barra lateral próprias, sem outro carrossel embutido. O carrossel do mapa e a ficha agem sobre o mesmo estado autoritativo.

- Antes do combate, o mestre escolhe os tokens participantes, surpresa, visibilidade do carrossel e eventos sem token. Os eventos são rascunhos até confirmar a preparação; não alteram o mapa.
- A pré-rolagem usa o motor de iniciativa e registra os resultados, sem iniciar turnos. A preparação simples deixa as rolagens pendentes. Eventos, flags e rolagens são publicados juntos.
- Na preparação e durante a rodada, inclusão, iniciativa manual, retirada, derrota e visibilidade usam os intents existentes. Eventos podem ser temporários, permanentes, ocultos ou revelados.
- Protocolo 281: campos opcionais de combat.prepare. Os eventos e as iniciativas usam os registros existentes; sem migração de banco.
