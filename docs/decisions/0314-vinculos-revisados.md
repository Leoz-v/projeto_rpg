# 0314 — Vínculos externos revisados na prévia

Uma referência ausente pode apontar para uma regra de outro livro. Nomes
podem se repetir entre edições. O mestre escolhe a revisão e o registro
explicitamente. A busca por nome serve apenas para navegar.

O primeiro mapeamento limita a oferta a 100 identificadores ausentes em
campos tipados. Exclui ambiguidades, nomes reservados pelo SRD e vínculos
já declarados. O total continua sujeito ao limite de dependências. O worker
consulta a biblioteca pelo par revisão e registro e verifica a identidade
de origem e o tipo da definição. A instalação repete a consulta.

A prévia pertence à campanha atual e recebe um novo identificador após
cada mudança. O resumo dos JSONs de origem precisa continuar igual.
As escolhas ordenadas por identificador entram no cálculo da revisão.
Sem escolhas, a identidade da revisão anterior é preservada. As travas
das regras liberadas seguem o fluxo normal de ativação e recuperação.
Nenhuma alteração no protocolo de rede ou na estrutura do banco.
