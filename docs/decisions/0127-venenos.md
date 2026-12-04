# 0127 — Venenos

## Contexto

O item 6 da Fase 10 (nota 0092) traz o conteúdo do SRD que ficou fora da importação. Escolhas do usuário (04/12/2026):
- **quatro PRs por assunto:** 22a venenos, 22b armadilhas, 22c o cálculo de encontros, 22d montarias, veículos e serviços;
- **os venenos com uso direto;**
- **as armadilhas no painel do mestre e também escondidas no mapa,** disparando quando um token entra;
- **os serviços como itens de catálogo.**

Este é o 22a. O SRD traz 14 venenos de exemplo (pp. 197–198), de contato, ingestão, inalação e ferimento, além do Basic Poison da tabela de equipamento, que até aqui era só texto.

## Decisão

- **Dados:** o `import_gear.py` lê os "Sample Poisons" (o nome com o preço, o tipo e o texto) e os põe no equipamento, consumíveis, com o tipo no começo da descrição. O uso de cada um é curado em `item_use.py` com o texto do SRD.
- **Venenos de ferimento e o Basic Poison:**
  - o uso cobre uma arma de quem usa (`buff` com `weapon`), que precisa causar dano perfurante ou cortante, corpo a corpo ou à distância (`weapon.ranged`, a munição);
  - o efeito é um `attack_rider` da arma, com `consumed`: no primeiro acerto ele entra (o Basic Poison: +1d4 de veneno; os outros: a salvaguarda de CON, com o dano do `onHitSave` e metade no sucesso, ou a condição) e o Host tira o ajuste da arma. Um erro não gasta o veneno.
- **Contato, ingestão e inalação:** o uso é uma salvaguarda no alvo, com o dano e as condições na falha. A inalação vale para quem está num cubo de 5 ft (o gabarito do uso), e a duração vai como texto na entrada do uso.
- **Motor:** `onHitSave.damage` e `onSuccess`, `consumed` no `attack_rider` e `weapon.ranged` na parte `buff` do uso de item. **Protocolo:** `PROTOCOL_VERSION = 85` (o efeito muda). Sem migração do banco.

## Alternativas descartadas

- **Só o catálogo:** o mestre aplicaria tudo, e o veneno na arma é justamente o que mais se esquece na mesa.
- **O veneno da arma como dano extra permanente:** contraria o "até ser entregue" do SRD.

## Limites conhecidos

- **Ficam com o mestre:** as durações longas (horas, 24 horas, 4d6 horas), as salvaguardas repetidas (Burnt Othur Fumes a cada turno, Crawler Mucus no fim do turno, Pale Tincture a cada 24 horas), o acordar com dano (Essence of Ether, Oil of Taggit, Spider's Sting), o Midnight Tears (só à meia-noite) e o deslocamento pela metade do Torpor.
- **Spider's Sting:** falhar por 5 ou mais (Inconsciente) vai como nota da falha.
- **O Basic Poison** dura 1 minuto ou até o dano; o minuto fica com a mesa.
- **Três munições cobertas** pelo Basic Poison viram uma arma coberta (a mesa conta as munições).
- **Colher veneno** de uma criatura (Poisoner's Kit, CD 20) fica com a mesa.
