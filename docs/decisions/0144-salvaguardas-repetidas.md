# 0144 — Salvaguardas repetidas

## Contexto

O terceiro grupo do 23g (salvaguardas em etapas) juntava três mecanismos diferentes e foi dividido em três PRs ao começar (escolha do usuário, 07/12/2026):
- **23g3a, a salvaguarda repetida:** esta nota;
- **23g3b, as etapas:** a segunda falha e a contagem de sucessos e falhas (Flesh to Stone, Contagion, Sleep, os olhares e os sopros que petrificam ou paralisam);
- **23g3c, as áreas por turno:** Stinking Cloud e Sleet Storm.

Muitas magias e ações de monstro do SRD 5.2.1 dizem que o alvo repete a salvaguarda e, no sucesso, o efeito acaba nele:
- **No fim de cada turno:**
  - Hold Person, Hold Monster, Blindness/Deafness, Slow, Ray of Enfeeblement;
  - Sunburst, enquanto Cego;
  - Phantasmal Killer e Weird (enquanto Amedrontado), com o dano de novo na falha.
- **Ao sofrer dano:** Dominate Beast, Dominate Person, Dominate Monster.
- **Nos dois:** Hideous Laughter, com Vantagem quando é o dano.
- **Com uma ação:** Irresistible Dance.
- **Ações de monstro:** Chuul, Doppelganger, Quasit, Sphinx of Valor, Vrock.

Antes, a repetição era um lembrete ("Repete a salvaguarda no fim de cada turno"), e o mestre tirava a condição à mão. Phantasmal Killer e Weird tinham uma segunda parte que o jogador usava a cada turno.

## Decisão

Escolha do usuário (07/12/2026): o Host rola sozinho no combate; fora dele, um botão na condição.

- **Motor:** `repeat` na parte `save` das magias (`at`, `onDamage`, `damage` com `same` para o dano da parte, `whileCondition`), com o dano calculado no círculo usado.
- **Dados:**
  - **As 14 magias** ganham o `repeat`.
  - **Phantasmal Killer e Weird** perdem a segunda parte. O Phantasmal Killer ganha a Desvantagem nos testes de atributo e nas jogadas de ataque, que faltava.
  - **Slow e Ray of Enfeeblement** perdem o lembrete da repetição.
  - **O importador de monstros** marca também a frase "At the end of each of its turns, the target repeats the save" (o Quasit). Deixa de marcar as ações de duas falhas, que esperam as etapas (23g3b).
- **Host (protocolo 101, sem migração):**
  - **O registro:** `repeats` nas condições da criatura (personagem ou token), com o atributo, a CD, quando rola, o dano, a magia (`spell`) e a falha (`save`) de onde veio. Entra na falha, também na que esperou a Resistência Lendária ou a inspiração.
  - **Quando rola:**
    - no fim (ou no início) do turno, depois do resto do fim do turno;
    - ao sofrer dano aplicado;
    - pelo intent `save.repeat` (o dono da criatura ou o mestre).

    A rolagem é uma salvaguarda comum (`save_roll`), contra magia quando vem de magia. O dano da falha vira proposta para o mestre.
  - **No sucesso:** saem da criatura as condições da falha ou da magia, as que dependem delas e os efeitos da magia. Também vale quando o sucesso vem da Resistência Lendária, da inspiração ou de uma reação (Cutting Words ao contrário, Bardic Inspiration).
  - **A limpeza:** depois de cada mudança, sai a salvaguarda que não tem mais nada na criatura (a Concentração acabou, o mestre tirou a condição).
- **Tela:** as salvaguardas repetidas aparecem nas condições, com o atributo, a CD, quando se repetem e o botão "repetir salvaguarda".

## Alternativas descartadas

- **Um botão no fim do turno para quem controla a criatura:** mais um clique por turno, e fácil de esquecer; o Host já rola as salvaguardas dos contágios sozinho.
- **Guardar a repetição na condição:** o Slow e o Ray of Enfeeblement não têm condição, só efeitos. O registro à parte nas condições serve aos dois.
- **Automatizar já as ações de duas falhas como repetidas comuns:** a segunda falha (Petrificado) e a repetição só uma vez ficariam erradas até o 23g3b.

## Limites conhecidos

- **"After 1 minute, it succeeds automatically"** (Chuul, Doppelganger, Quasit) fica com o mestre.
- **O dano que não passa por `damage.apply`** (o mestre mexendo nos PV à mão) não dispara a salvaguarda.
- **Ficam de fora:**
  - Confusion, Compulsion e Power Word Stun (sem resolução estruturada);
  - Befuddlement (a cada 30 dias);
  - Conjure Elemental;
  - o sopro do dragão de ouro e a canção da Harpy (os efeitos não estão nos dados).
- **As etapas** (23g3b) e **as áreas por turno** (23g3c) ficam para os próximos PRs.
