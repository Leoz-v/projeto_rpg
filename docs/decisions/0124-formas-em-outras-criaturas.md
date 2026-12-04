# 0124 — Formas em outras criaturas

## Contexto

O 21c2 é a segunda parte das formas (nota 0121). O 21c1 deu a camada de forma ao próprio personagem (Wild Shape, Shapechange). Faltavam as magias que mudam outra criatura, inclusive monstros: Polymorph, True Polymorph e Animal Shapes.

Escolhas do usuário (04/12/2026), todas as recomendadas:
- **o True Polymorph só de criatura em criatura;** objeto em criatura e criatura em objeto ficam com o mestre;
- **o Host rola a salvaguarda ao aplicar:** quem conjurou escolhe o alvo e a forma; a forma só entra na falha; "alvo voluntário" pula a salvaguarda;
- **a camada de forma no token do monstro,** como no personagem: o token guarda qual é a forma e o bloco dela vale por cima.

## Decisão

- **O `shape` da magia** (curado em `summons.py` com o texto do SRD) ganha:
  - `save`: a salvaguarda de quem não quer mudar (Polymorph, True Polymorph);
  - `many`: vários alvos (Animal Shapes); sem isso, um alvo só, contando quem fez a salvaguarda;
  - `reshape`: trocar de forma enquanto a magia dura (Shapechange, Animal Shapes);
  - `endsWithoutTempHp`: a forma acaba sem os PV temporários (Polymorph);
  - `targetEnds`: o alvo encerra quando quiser (Animal Shapes);
  - `takesType`: o tipo de criatura passa a ser o da forma (True Polymorph);
  - `maxCr: "target"`: o ND do monstro ou o nível do personagem.
- **O bloco do monstro em outra forma** (`shiftedCreature`, no motor): as estatísticas e as ações da forma, com os PV, o alinhamento, o ND e o XP do monstro; INT, SAB e CAR do monstro com `keepMental`; o tipo dele, menos com `takesType`. No Host, `tokenBlock` é o único lugar que lê o bloco de um token, então ataques, salvaguardas, CA, deslocamentos, sentidos, defesas, reações, Multiattack e usos seguem a forma.
- **No Host:**
  - **`form.start`** aceita `target` (o personagem ou um token; o token de um personagem muda o personagem) e `willing`.
    - Pela magia: quem controla quem conjurou (personagem ou monstro) ou o mestre, com a Concentração dela.
    - Com `save` e sem `willing`, a salvaguarda contra magia (CD calculada na conjuração) sai numa `save_roll` com `failure.form`. A Resistência Lendária e o dado de inspiração esperam como nas outras falhas.
    - `willing` num monstro sem dono jogador é só do mestre.
    - Os PV temporários são os da primeira forma desta conjuração em cada alvo.
  - **A forma guarda** a Concentração de quem conjurou (`characterId` ou `tokenId`; a migração converte a do Shapechange, que era só o id da magia), `locked` quando o alvo não conjurou e não pode encerrar, e o tamanho do token antes.
  - **`form.end`:** quem controla a criatura ou o mestre; numa forma `locked`, só o mestre.
  - **Fim automático:** a morte, o fim da Concentração de quem conjurou, a falta de PV temporários (Polymorph) e a falha que vira sucesso depois (Cutting Words, Countercharm: motivo `saved`).
  - **O Shapechange conjurado por um monstro** dá a forma ao próprio token, com o ND do monstro.
- **Tela:**
  - na entrada da magia, o alvo no mapa, a busca da criatura e "alvo voluntário";
  - no painel do mestre, a forma do token com "deixar a forma";
  - o bloco, o Multiattack e as reações do token mostram os da forma.
- **Banco:** a coluna `form` nos tokens (migração nova). **Protocolo:** `PROTOCOL_VERSION = 82`.

## Alternativas descartadas

- **Trocar o `monsterId` do token e guardar o original:** mais simples, mas perde o tipo, o ND e as defesas do monstro e mistura estado.
- **A salvaguarda pela parte estruturada da magia (`spell.effect`) e a forma depois:** dois passos na tela e o alvo preso a outra entrada.
- **Objeto em criatura no True Polymorph:** um token novo ligado a quem conjurou, como as invocações; fica com o mestre, pelo texto.

## Limites conhecidos

- **"Que você possa ver" e o alcance** ficam com a mesa.
- **O True Polymorph mantido pela duração inteira** (fica até ser dissipado) fica com o mestre: o fim da Concentração encerra a forma.
- **Objetos** (objeto em criatura, criatura em objeto) ficam com o mestre.
- **A ficha do personagem no Polymorph** guarda as proficiências dele; a salvaguarda ou perícia do bloco vale quando é maior, como no Wild Shape.
- **A tela do monstro** mostra o bloco da forma sem as INT, SAB e CAR mantidas (Animal Shapes); o Host usa as certas.
- **"Não pode falar"** fica com a mesa.
