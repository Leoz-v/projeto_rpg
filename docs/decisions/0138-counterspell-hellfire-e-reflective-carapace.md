# 0138 — Counterspell, Hellfire Spellcasting e Reflective Carapace

## Contexto

O 23f2 (nota 0137) deixou para o 23f3 as três entradas que sobravam na frente de monstros do backlog:
- **Counterspell:** a Protective Magic do Mage, do Archmage e do Lich conjura Shield ou Counterspell. O Shield já valia (nota 0095); o Counterspell ficava com o mestre, porque a mesa não tinha como interromper uma conjuração. Os personagens também não o usavam: a magia era só texto.
- **Hellfire Spellcasting (Pit Fiend):** conjura Fireball (versão de 5º círculo) duas vezes com uma só recarga, e pode trocar uma delas por Hold Monster (7º) ou Wall of Fire. A conjuração por ação (nota 0096) conjura uma magia.
- **Reflective Carapace (Tarrasque):** o Magic Missile e as magias com ataque de magia à distância não o afetam; num 6 no d6, a magia volta para quem conjurou. Só o erro do ataque à distância valia, com um lembrete.

SRD 5.2.1, "Counterspell": Reação ao ver uma criatura a até 60 ft conjurar uma magia com componentes Verbais, Somáticos ou Materiais. A criatura faz uma salvaguarda de Constituição; na falha, a magia se dissipa sem efeito e a ação usada é perdida; se foi conjurada com um espaço de magia, o espaço não é gasto.

Escolhas do usuário: o Counterspell para os monstros e para os personagens, e o Reflective Carapace automático (05/12/2026). O Counterspell vale até a primeira parte da magia ser usada, sem uma janela que trave toda magia (06/12/2026).

## Decisão

- **Motor (`engine/counterspell.ts`):**
  - `counterable`: a magia tem componentes;
  - `counterRefundsSlot`: só o espaço de magia volta;
  - `COUNTERSPELL`: CON, 60 ft;
  - `spellReflectionOf` e `spellReflected`;
  - `checkActionCasts`: até `count` magias, no máximo uma das que trocam.

  Também:
  - o efeito novo `spell_reflection` (3.74);
  - `counterspell` na reação de monstro;
  - `count` e `replaces` nas ações que conjuram;
  - `spellcastingOf`, a CD do Spellcasting do bloco.
- **Dados (`import_monsters.py`):**
  - a Protective Magic ganha `counterspell: true`;
  - o Hellfire Spellcasting ganha `casts` com `count: 2`, e Hold Monster e Wall of Fire com `replaces`;
  - o Reflective Carapace troca o `attacks_against` por `spell_reflection` (Magic Missile, ataques à distância, d6, 6).

  As três entradas saem do backlog, e a frente de monstros fica vazia.
- **Host (protocolo 95, sem migração):**
  - **O personagem** anula com `spell.cast` do Counterspell e `counter.entryId`. **O monstro** anula com `monster.react` na entrada `spell_cast`, com a CD do Spellcasting do bloco.
  - **Antes de gastar a Reação**, o Host confere:
    - a magia tem componentes (o `spell_cast` agora guarda o `spellId`);
    - nada dela foi usado (parte, invocação ou forma) e ela não foi anulada;
    - não é a própria magia;
    - quem conjurou está no mapa, a até 60 ft;
    - a Reação da rodada está livre no combate.
  - **A salvaguarda de CON** é uma salvaguarda contra magia, com `failure.counter`: valem a Magic Resistance, a Resistência Lendária e a inspiração, como qualquer falha.
  - **Na falha**, a entrada `spell_countered`:
    - barra o `spell.effect`, a invocação e a forma da magia;
    - devolve o espaço de magia do personagem;
    - encerra a Concentração nela (motivo `countered`).

    Enquanto a salvaguarda espera o mestre, a magia também fica barrada.
  - **O Hellfire:** `monster.cast` com `extraSpellIds` gasta a recarga uma vez e publica um `spell_cast` por magia, cada uma com as partes e o Counterspell dela.
  - **O Reflective Carapace:** no `spell.effect`, um d6 por alvo em cada uso. O ataque erra sozinho, sem a metade do dano, e o projétil vale 0. No 6, o ataque (ou o projétil) vai para o token de quem conjurou. O Seeking Spell nesse alvo é recusado.
- **Tela:**
  - na magia conjurada, os botões "Counterspell (personagem, círculo)" para quem tem a magia e um espaço de 3º ou mais, e o da Protective Magic para o mestre;
  - a etiqueta "anulada" esconde as partes;
  - no bloco do Pit Fiend, a escolha das duas magias do Hellfire.

## Alternativas descartadas

- **Uma janela de reação em toda magia** (as partes só liberam depois de confirmar que ninguém reage): mais fiel, mas um clique a mais em toda conjuração. O usuário escolheu o limite pela primeira parte usada.
- **Guardar "anulada" no próprio `spell_cast`:** o chat só cresce; a entrada `spell_countered` registra quem anulou e quando.
- **Um Hellfire de uma magia só, usado duas vezes:** a segunda conjuração gastaria a recarga de novo, ou precisaria de uma exceção no uso.

## Limites conhecidos

- **"Ver a conjuração"** (alcance de visão, magias sem componentes visíveis) fica com a mesa, com nota quando falta a distância.
- **Anular o próprio Counterspell** não existe: a salvaguarda é rolada junto da conjuração.
- **A falha que vira sucesso depois** (uma reação na salvaguarda já aceita) deixa a magia anulada, com nota ao mestre: o espaço já voltou.
- **Os usos do monstro** e as cargas dos itens não voltam: o SRD só devolve o espaço de magia.
- **O raio refletido** usa o mesmo bônus de ataque contra a CA de quem conjurou; o "Erra sozinho" do Greater Magic Resistance segue igual.
