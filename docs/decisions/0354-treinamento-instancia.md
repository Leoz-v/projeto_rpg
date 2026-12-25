# 0354 — Treinamento excepcional de uma instância física

## Contexto

As abas de detalhes de arma e equipamento de Tidy Quadrone têm a seleção de proficiência com herança da ficha. O VTT calcula treinamento a partir das concessões e dos efeitos ativos, mas não permitia a exceção explícita de uma entrada.

## Decisão

A entrada de inventário guarda `trainingOverride?: boolean`. Ausente, herda a ficha; verdadeiro ou falso, o treinamento explícito prevalece apenas sobre a arma (inclusive Pacto), armadura ou escudo desta entrada. O mestre pode alterar a exceção na ficha React do item possuído, com `inventory.update` e valor anterior obrigatório; `null` restaura herança. O Host valida o tipo físico, inclusive base de item mágico. A maestria já concedida fica indisponível enquanto a exceção negar proficiência; treinamento positivo não concede maestria. A CA dos escudos e as penalidades e conjuração de armaduras seguem as regras existentes. Não se altera a definição, compilação de escolhas ou proficiência geral. A exceção acompanha a entrada no estoque, suas unidades herdam o mesmo valor quando divididas e não se acumulam automaticamente itens novos nessa entrada; materiais automáticos a ignoram. Uma revisão que alteraria seu tipo físico é recusada até remover a exceção.

## Limites

Aplica-se ao cálculo de personagens. NPCs já possuem controle de treinamento de arma e aplicação de equipamento separados do cálculo do personagem; não se inventa proficiência de categoria no bloco do NPC. Ferramentas são roladas pelo ID do catálogo, sem seleção de instância: o override correspondente de Tidy precisa de contrato explícito por cópia e não é simulado aqui.

## Consequências

Protocolo 295. Campo opcional no JSON de inventário, sem migração de coluna. Cópias existentes mantêm a herança antiga.
