# 0121 — Formas dos personagens

## Contexto

O 21c é a terceira parte da frente de invocações e formas (nota 0119): as criaturas que trocam de bloco. Restavam:
- o Wild Shape do druida;
- as magias Shapechange, Polymorph, True Polymorph e Animal Shapes;
- as trocas de forma dos monstros (Shape-Shift, Incubus e Succubus Form, Misty Escape).

Escolhas do usuário (03/12/2026), todas as recomendadas:
- **as formas conhecidas do Wild Shape são uma escolha da construção,** com os limites do nível; trocar uma forma é editar a escolha;
- **a camada de forma vale para personagens e para tokens de monstro;**
- **os itens se fundem à forma por padrão,** com a opção de mantê-los no Wild Shape;
- **o 21c em três PRs:** 21c1, as formas do personagem (Wild Shape e Shapechange); 21c2, as magias em outras criaturas (Polymorph, True Polymorph, Animal Shapes), inclusive monstros; 21c3, as trocas de forma dos monstros.

Este é o 21c1. O princípio da ficha derivada pede que a forma seja calculada, não copiada: a ficha guarda só qual é a forma, e o motor aplica o bloco por cima.

## Decisão

- **A escolha `beast_form`:**
  - `limits` vale pelo nível atual na escala da fonte: ND máximo e voo. O druida tem três escolhas (4 formas no 2º nível, mais 2 no 4º e mais 2 no 8º) com os mesmos limites: ND 1/4 sem voo, ND 1/2, ND 1 com voo;
  - como uma forma pode ser trocada no Descanso Longo, todas são conferidas no fim pelo nível final;
  - cada forma gera o efeito `known_form` (3.73), e a ficha lista as formas em `knownForms`.
- **A forma ativa** no cálculo da ficha (`SheetForm`: o bloco, `keepMental`, `keepItems`):
  - FOR, DES e CON vêm do bloco; INT, SAB e CAR também, sem `keepMental`;
  - a salvaguarda ou perícia publicada no bloco vale quando é maior (regra do Wild Shape de 2024);
  - a CA do bloco é a base; as fórmulas não valem, os bônus sim;
  - os deslocamentos são os do bloco, sem os bônus da espécie;
  - o tamanho, as defesas e os sentidos são os do bloco;
  - a ficha não tem ataques próprios: os ataques são as ações do bloco, pelo token;
  - com os itens fundidos, nenhum efeito de item conta.
- **No Host:**
  - **`form.start`:**
    - pelo Wild Shape: uma forma conhecida, um uso do recurso a cada vez, PV temporários iguais ao nível de druida;
    - pelo `spell_cast` com `shape` (Shapechange): a forma cabe no ND máximo (o nível de quem conjura) e não é Construto nem Morto-vivo; PV temporários iguais aos PV médios só na primeira forma da conjuração; a forma fica presa à Concentração;
    - os PV temporários não se somam, e os tokens mudam de tamanho.
  - **`form.end`:** volta ao tamanho da ficha. Na magia, os PV temporários que sobraram somem; no Wild Shape, não.
  - **Fim automático,** na passada depois de cada mudança: a morte, Incapacitado (Wild Shape) ou a Concentração da magia.
  - **Na forma:** conjurar é recusado quando a forma não guarda a conjuração. O `attack.make` pelo token do personagem usa as ações do bloco.
- **Tela:**
  - a seção "Forma" junto dos usos de características, com as formas conhecidas, "manter os itens", o Wild Shape, os ataques do bloco e "deixar a forma";
  - a busca de forma na entrada do Shapechange;
  - a escolha "Formas de Fera (Wild Shape)" na construção, com o ND, a CA, os PV e os deslocamentos de cada candidata.
- **Banco:** a coluna `form` nos personagens (migração nova). **Protocolo:** `PROTOCOL_VERSION = 78`.

## Alternativas descartadas

- **Qualquer Fera válida no uso, sem formas conhecidas:** mais simples, mas ignora o limite de formas e foge da ficha derivada das escolhas.
- **Um token de monstro à parte para a forma:** os PV, as características e as escolhas são do personagem; o token separado duplicaria estado.
- **Recalcular a ficha inteira a partir do bloco:** perderia as características, os talentos e as proficiências que o personagem guarda.

## Limites conhecidos

- **A duração do Wild Shape** (metade do nível de druida em horas) fica com a mesa; o dono ou o mestre encerra.
- **A Percepção passiva** continua a calculada, mesmo quando a Percepção do bloco é maior.
- **Os traços do bloco** (Pack Tactics, Keen Smell) não entram na ficha; os ataques do bloco pelo token não usam os traços do personagem.
- **Os itens mantidos** não são conferidos (se cabem na forma): o mestre decide.
- **Na forma, as características que dependem de arma ou armadura** ficam sem efeito, como o cálculo já faz sem os itens.
- **O Shapechange:** "já ter visto a criatura" fica com o mestre.
