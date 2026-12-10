# 0208 — Restauração homebrew em NPCs

## Contexto
Conjuração com cargas, cura simples e parte das defesas passivas homebrew já entram nas capacidades de NPC. A restauração publicada da nota 0203 não tinha ação nativa para NPCs.

## Decisão
Adicionar `use.restore` à ação de inventário NPC com revisão e identidade da instância. Somente perfil homebrew validado, NPC independente controlado, vivo e capaz de agir, alvo próprio. Compartilhar a função de resolução de condições e Exaustão existente, sem tocar PV, bloco do monstro ou outras condições. Anunciar capacidade via consulta IPC e exibir ação na ficha Tidy/inventário. Não expandir outras partes de consumíveis SRD nem criar recuperação de espaços para NPCs sem o modelo correspondente.

## Consequências
Protocolo 153. Sem migração de dados. Testes de catálogo, roteamento e HostSession para autorização, revisão, consumo e isolamento das condições. Uso sem condições elegíveis segue o comportamento de restauração existente (consome a unidade).
