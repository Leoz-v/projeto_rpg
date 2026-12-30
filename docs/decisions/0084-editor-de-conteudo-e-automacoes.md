# 0084 — Editor de conteúdo e automações

## Contexto

O compêndio tem todo o SRD 5.2.1 (12 classes, 12 subclasses, 339 magias, 330 monstros, 258 itens mágicos), mas o SRD traz só uma subclasse por classe e 4 antecedentes. O grupo quer usar também o conteúdo dos livros oficiais que cada um tem, e o próprio homebrew, sem que o app distribua nada fora do SRD (princípio 6). Pedido de 28/11/2026. Antes do editor vem completar o SRD: o resto do backlog de automação, as áreas de efeito, o que ficou fora da importação e os conversores de texto em TypeScript (`docs/historico/roadmap.md`), para o editor reutilizar o que já existir em vez de criar blocos só para ele.

## Decisão

Uma ferramenta no app para o usuário criar conteúdo à mão, de forma facilitada, com as automações declaradas por ele:

- **Formulários por tipo:** monstro, magia, item, subclasse, talento, antecedente e espécie, validados na hora pelos mesmos schemas Zod do SRD.
- **Colar e converter:** o usuário cola o texto (um bloco de monstro, uma magia), um conversor preenche o formulário e ele revisa antes de salvar. Absorve o extra futuro "colar texto de ficha de monstro".
- **Automações declarativas:** o editor abre os mesmos blocos que a curadoria do SRD usa: efeitos do catálogo (`docs/effects-spec.md`), resolução de magias e ações (ataque, salvaguarda, dano com escala, cura, condições, buffs), recursos e cargas, ações de monstro (Multiattack, usos, lendárias) e as características de classe da Fase 9. O que não cabe fica como texto, resolvido pelo mestre.
- **Testar:** roda a automação contra um alvo de teste e mostra a proposta que o Host faria, antes de usar na mesa.
- **Pacotes:** o conteúdo fica no `<campanha>.db` como homebrew, compartilhado com a mesa como qualquer estado; exportar e importar em arquivo para reaproveitar em outras campanhas.
- **Mecânica nova = código no motor:** o projeto é usado entre amigos e os mantenedores implementam o que faltar. Uma mecânica que o catálogo não cobre vira um efeito ou bloco novo (primeiro em `docs/`, depois no motor, com teste), disponível para todo mundo.

O conteúdo que o usuário digita ou cola é responsabilidade dele; o app e o repositório continuam com só o SRD. O princípio 6 fica, com o texto esclarecido.

## Alternativas descartadas

- **Importar os PDFs dos livros pelo app:** cada livro exigiria um parser próprio, a extração erraria e as mecânicas viriam como texto. Uma ferramenta feita para os livros de uma editora específica também chamaria mais atenção do que um editor genérico. Os testes no repositório público não poderiam usar os livros.
- **Scripts ou macros do usuário (como no Foundry):** quebrariam os princípios 3 e 4 (regras só no motor, a partir de dados), trariam a instabilidade que motivou o projeto e seriam um risco de segurança (um pacote alheio executando código na máquina do Host).

## Consequências

- O catálogo de efeitos continua fechado: homebrew com mecânica nova espera a extensão do motor.
- O editor depende de formulários para schemas grandes (subclasse com concessões por nível, escolhas e recursos); é a parte mais trabalhosa.
- Conteúdo homebrew passa a trafegar no snapshot da mesa; o tamanho precisa ser acompanhado (como a janela do chat, nota 0047).
- O schema do homebrew no `<campanha>.db` e o formato do pacote ganham versão própria quando forem implementados.
