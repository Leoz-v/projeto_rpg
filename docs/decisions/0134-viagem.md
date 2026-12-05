# 0134 — Viagem

## Contexto

O 23d é a quarta parte do resto do SRD (nota 0131). As regras de viagem estão em dois lugares:
- **"Travel" (p. 12):**
  - a tabela de ritmo: Rápido, Normal e Lento, com a distância por minuto, hora e dia;
  - o efeito de cada ritmo nos testes: o Rápido dá Desvantagem em Percepção, Sobrevivência e Furtividade; o Normal, em Furtividade; o Lento dá Vantagem em Percepção e Sobrevivência;
  - montados, o dobro da distância por 1 hora, e depois as montarias precisam de descanso;
  - os navios ficam na velocidade deles, sem ritmo.
- **"Travel Pace" (p. 192):**
  - a tabela de terreno: o ritmo máximo, a distância do encontro e as CDs de forragear, navegar e buscar;
  - a estrada boa sobe o ritmo máximo um passo; com alguém de Deslocamento na metade ou menos, só Lento;
  - a viagem estendida: depois de 8 horas, uma salvaguarda de CON por hora, CD 10 + as horas passadas de 8, e a falha dá Exaustão;
  - o deslocamento especial: Speed ÷ 10 milhas por hora, Rápido × 1⅓ e Lento × 2/3; voando, Rápido em qualquer terreno;
  - os veículos usam a velocidade em milhas por hora.

  A grande altitude (p. 195, já no 23b) faz cada hora contar como 2 para a viagem.

As escolhas do usuário (05/12/2026):
- o ritmo como estado da viagem, valendo sozinho nas rolagens da ficha de quem viaja, gravado na campanha;
- o Host rola os testes do terreno dos personagens, contra a CD, com o ritmo;
- o Host rola as salvaguardas da viagem estendida e aplica a Exaustão;
- o painel com tudo: ritmo, terreno, estrada, voo, galope, navio e deslocamento especial.

## Decisão

- **Dados:** um importador novo, `import_travel.py`, gera `travel.json`.
  - As duas tabelas vêm do PDF, com o texto das duas seções.
  - O efeito de cada ritmo nos testes é curado no script, com a citação conferida; as fórmulas do deslocamento especial também são conferidas.
- **Motor** (`rules-engine/travel`, sem o compêndio, para a tela usar também):
  - `TravelSetupSchema` (o terreno, o modo, a estrada, voando, alguém lento, os esquis e a grande altitude) e `TravelModeSchema`: no ritmo, no deslocamento especial ou no navio;
  - `maxTravelPace` e `travelSetupProblem`: o ritmo máximo e o motivo quando o escolhido não cabe;
  - `travelMiles`: no ritmo, cada dia de 8 horas pela coluna "Dia" da tabela, e as outras horas pela coluna "Hora". As duas colunas não batem (4 × 8 = 32, não 30), e assim cada uma vale onde o SRD a usa. A hora de galope dobra;
  - `extendedTravelDcs` e `exertionPerHour`: as CDs de cada hora contada depois da 8ª;
  - `travelPaceCheck` e `TRAVEL_CHECK`: o ritmo nos testes, e a perícia de cada teste do terreno. O SRD só dá as CDs: forragear e navegar com Sobrevivência ("forage, find a trail", na descrição da perícia), buscar com Percepção;
  - `DeclaredRoll.circumstances`: uma Vantagem ou Desvantagem da mesa com nome, para o log dizer "Ritmo Rápido da viagem".
- **Estado (protocolo 91; banco: a coluna `travel` na campanha):** `travel` na sessão traz a etapa, quem viaja e o dia corrente:
  - as horas;
  - as horas contadas para a viagem estendida, que dobram em grande altitude;
  - as horas de galope.
- **Host (só o mestre):**
  - `travel.set` começa, muda ou acaba a viagem. O Host confere o ritmo máximo e põe o nome e a velocidade do navio, vindos do equipamento;
  - `travel.advance` passa horas. Depois da 8ª, uma por vez: cada uma rola a salvaguarda de CON de quem tem token na mesa (com a espera da inspiração) e aplica a Exaustão. No navio não há salvaguarda: a tripulação conduz;
  - `travel.roll` rola a distância do encontro ou o teste do terreno de quem viaja (ou dos marcados), contra a CD, com o ritmo;
  - nas rolagens de perícia da ficha de quem viaja, o ritmo entra sozinho;
  - o "Amanhecer" começa outro dia; um personagem removido sai da viagem.
- **Tela:** a seção "Viagem" no painel do mestre:
  - a etapa, com o ritmo máximo, as CDs do terreno e as milhas de um dia;
  - quem viaja;
  - o dia corrente, com as horas antes da viagem estendida;
  - os botões das horas e das rolagens.

  A entrada `travel` no chat.

## Alternativas descartadas

- **O ritmo só nas rolagens do painel:** os testes de Furtividade e Percepção que os jogadores rolam pela ficha ficariam sem o efeito.
- **A distância só pela coluna "Hora":** 8 horas no Rápido dariam 32 milhas, contra as 30 da tabela.
- **Só as CDs, com os jogadores rolando:** o mestre conferiria cada resultado de cabeça.

## Limites conhecidos

- **"Alguém lento"** é marcado pelo mestre: o Host não compara o Deslocamento de cada um com o normal.
- **O descanso das montarias** depois do galope não é contado: o chat lembra, e o mestre decide.
- **O que acontece** depois de forragear, navegar ou buscar (comida, se perder, achar algo) fica com o mestre.
- **Sem token na mesa,** a salvaguarda da viagem estendida fica com o mestre (o chat avisa).
- **Os veículos de terra** viajam no ritmo, como os que andam (p. 12). A velocidade em milhas por hora só existe nos navios do equipamento.
