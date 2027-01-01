# 0404 — Fichas da campanha e compartilhamento

## Contexto

Consultar o bestiário revelava dados de NPCs que o mestre não havia compartilhado. Personagens não podiam mudar de dono e retirar um NPC da cena descartava seu estado.

## Decisão

O mestre administra o compêndio e cria cópias em Fichas. A lista Personagens tem categorias fixas e pastas recolhíveis nomeadas pelo mestre. O filtro de pasta reúne as categorias. Uma pasta existe enquanto tiver fichas e cada pessoa vê apenas as pastas das fichas disponíveis para ela.

Cada ficha tem um dono, editores e leitores. O mestre mantém controle administrativo. Transferir a propriedade não mantém acesso implícito para o antigo dono. O Host aceita ações de jogo dos editores e donos, reserva a exclusão do personagem ao dono e ao mestre e sincroniza o controle de todos os tokens vinculados. A leitura inclui a biografia e o diário da ficha. A lealdade do NPC permanece exclusiva do mestre.

Um NPC independente usa o UUID de sua instância. Arrastar o mesmo monstro cria outra instância. Retirar o token guarda a ficha, encerra os vínculos com a cena e preserva os dados pessoais. Fora da cena, o mestre e os editores podem organizar o inventário, escrever a biografia e editar o diário. O mestre também pode editar o bloco e a arte. Ações que exigem alvos, movimento ou combate dependem de colocar a ficha no mapa. Uma variante identificada por `npcId` é resolvida pelo motor e fica fora da biblioteca, da busca de monstros e da exportação de homebrew. Invocações temporárias seguem o ciclo próprio. O mestre pode excluir uma ficha guardada. Uma cópia de item ou magia guarda a definição daquele momento, arte, nome e anotações. O mestre pode arrastar a cópia para uma ficha aberta. A concessão usa as regras ativas do item ou da magia. A cópia conserva suas anotações e os usos pertencem ao inventário ou ao grimório do ator.

## Alternativas descartadas

Esconder somente o botão manteria as consultas ao bestiário disponíveis por IPC. Agrupar NPCs pelo identificador de monstro misturaria vida, recursos e permissões de criaturas diferentes.

## Consequências

O protocolo 313 e a migração de campanha preservam donos antigos e aceitam a ausência dos novos campos. O Host restringe os detalhes nas projeções e reavalia o acesso nos patches. O aplicativo ainda precisa das regras do SRD, de pacotes ativados e das opções de criação de personagem para calcular fichas localmente. A biblioteca de consulta é exclusiva do mestre. O compartilhamento de uma ficha não altera a detecção do token nem concede visão ao leitor.

Os controles de acesso e o diretório pertencem à integração React da mesa. A integração Quadrone usa as permissões do Host para distinguir leitura, jogo e edição.
