# Importação de compêndios (Compendium Studio)

Vale também para o código do Studio em `src/main/session/`, `src/shared/` e na interface.

- A prévia de pacotes do Compendium Studio lê o manifesto v2 em worker do main, sem executar programas. A importação de pequenos pacotes cria rascunhos atomicamente pelo Host, com identidade e referências mapeadas e sem publicação automática. Veja [contrato de importação](../../../docs/compendium-studio.md) e notas 0292–0303. A revisão de regras de personagem usa as mesmas escolhas no motor anterior e prospectivo e exige validação e confirmação. Os blocos de criaturas migráveis atualizam estatísticas e visão sem recriar tokens ou redefinir PV e recursos. A reconciliação de itens em uso usa o mesmo motor dos itens publicados e exige confirmação do plano. As dependências externas são identificadas por origem e travadas na revisão exata do provedor. A troca explícita da revisão ativa protege referências em uso e preserva revisões instaladas. Revisões locais são indexadas em studio-compendium.db; seleções e suas dependências podem virar rascunhos e ser publicadas em grupo. Revisões ativas guardam apenas descritores na campanha; fragmentos de regras nativas usam o AssetStore e são carregados antes de entregar o estado a cada cliente.

Nos detalhes de diários e tabelas, o renderer recebe somente hashes de imagens verificadas na revisão selecionada. Mídias externas permanecem indisponíveis (nota 0317).

A seleção de pasta do Studio procura apenas o manifesto na raiz escolhida ou em `projeto_rpg/`, sem percorrer o backup de origem (nota 0307).

Na prévia, o mestre pode vincular identificadores ausentes a regras instaladas. O Host confere tipo, identidade e revisão antes de recalcular o pacote (nota 0314).

Em magias do Studio, compile apenas programas completos equivalentes a uma regra nativa (nota 0319). O Host continua responsável pela conjuração, pelos recursos e pelas rolagens. Programas e suplementos brutos permanecem na biblioteca local.

Reações do Studio usam o evento de origem no Host. Valide o conjunto inteiro de capacidades, inclusive o reembolso e a duração. Confira a [matriz de cobertura](../../../docs/compendium-studio.md#cobertura-das-magias) e as notas 0320, 0322, 0323 e 0325 antes de ampliar os perfis. A interrupção por círculo compara os círculos efetivos e preserva os gastos da magia anulada. A interceptação elemental usa a proposta pendente e reserva o dano extra para o próximo turno do conjurador. A interrupção de um sucesso mantém o menor d20 e só aceita CD declarada pelo mestre em rolagem avulsa.

A cópia `.vttbackup` em Sessão inclui o estado da campanha e os fragmentos e a arte das revisões ativas. O worker confere os vínculos e hashes antes de restaurar uma campanha independente, sem instalar a biblioteca de origem (nota 0305). O JSON de emergência continua disponível separadamente.

A remoção local verifica a mesa em memória, as campanhas indexadas e as travas dos demais pacotes. Preserve o cache compartilhado de assets (nota 0315).

A extensão v1 do manifesto v2 compartilha a revisão dos schemas, a identidade de origem e o cálculo do resumo de conteúdo com o exportador. Versões incompatíveis são recusadas na prévia. Pacotes anteriores sem extensão continuam aceitos (nota 0306).

O navegador do compêndio identifica os livros ativos pela definição verificada que entrou no catálogo. Uma publicação local com o mesmo ID conserva a origem homebrew (nota 0316).
