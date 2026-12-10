# 0182 — Rolagens contextuais avulsas de NPCs

## Contexto

A ficha Tidy de monstros apresentava os bônus publicados, mas seus testes avulsos enviavam uma fórmula livre. Isso ignorava as condições, a Exaustão, o equipamento e os efeitos que o Host já usa ao resolver salvaguardas e iniciativa.

## Decisão

- Novo intent `roll.npc_d20`, restrito ao mestre e aos controladores de um token de monstro. O cliente envia apenas o token, o tipo de teste, a declaração de Vantagem/Desvantagem e a visibilidade.
- O Host usa `tokenBlock`, `saveOf`, `creatureD20`, os traços e os efeitos de equipamento já existentes. Os testes de atributo e perícia consultam também os alvos específicos `check.*` e `skill.*` do catálogo; armadura sem treinamento impõe Desvantagem nos testes de Força e Destreza.
- A entrada `npc_d20_roll` compartilha a apresentação do d20 da ficha e as regras de visibilidade e ocultação do log, sem confundir o UUID do token com o de um personagem.
- A versão do protocolo passa de 129 a 130. Não há alteração da estrutura persistida do banco: a nova entrada é registrada pelo caminho existente do log JSON.

## Alternativas descartadas

- Enviar o modificador ou uma fórmula calculada no renderer: perde a autoridade do Host e os efeitos da sessão.
- Usar o intent de salvaguarda forçada com uma CD fictícia: pode consumir recursos ou aplicar consequências indevidas.
- Reutilizar `characterId` para um token: quebraria a identidade usada nas reações e inspiração de personagens.

## Consequências

Os valores exibidos continuam sendo os do bloco atual; a conta contextual aparece no chat após a rolagem. Sem CD, falha ou sucesso automático é um lembrete, não um resultado binário. O teste manual não muda a ordem de combate nem aplica efeitos. Reações pós-rolagem que dependem de entradas de personagem não são habilitadas para essa nova entrada nesta entrega. A versão de rede exige atualização conjunta dos clientes e Host.
