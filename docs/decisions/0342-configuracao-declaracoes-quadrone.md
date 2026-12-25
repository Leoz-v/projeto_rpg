# 0342 — Configuração das concessões e atividades Quadrone

## Contexto

A nota 0341 introduziu tabelas de concessões, partes de magia e efeitos, mas a configuração de cada linha ainda era essencialmente o formulário genérico. A referência Quadrone usa identificação visual, configuração explícita do tipo, resumos do valor, ações contextuais e agrupamento dos dados.

## Decisão

As declarações concretas do motor ganham configuração React recursiva. A criação de uma concessão, efeito ou parte de magia escolhe primeiro uma variante realmente suportada. Cada variante organiza os campos em seções semânticas (concessão, escolha, ataque, salvaguarda, dano, cura, efeitos, recursos etc.); listas estruturadas, inclusive opções de escolhas e efeitos aninhados, usam as mesmas tabelas Quadrone expansíveis. Os campos opcionais são adicionados diretamente, literais booleanos opcionais são caixas de seleção e referências exibem o nome fornecido pelo catálogo. Se o schema ganhar outro campo, ele aparece em configuração adicional, sem perda de dados.

As linhas mostram valores declarados, ícones e ações de edição, reordenação e remoção. Novos níveis são escolhidos diretamente, sem concessão implícita; os identificadores locais de novas escolhas, características, opções e variantes são gerados no momento da inclusão, sem alterar IDs existentes nem referências a regras. O menu contextual nativo permite duplicar declarações sem identificadores próprios; não se copiam cegamente identificadores que poderiam conflitar com referências. As ações de menus obsoletos ou abas inativas não modificam o rascunho. O modo de consulta mostra os mesmos dados sem controles de escrita.

## Alternativas descartadas

- Criar atividades ou avanços no formato Foundry: não correspondem necessariamente às regras do motor.
- Substituir o schema por formulários escritos à mão para cada efeito: novos campos ficariam inacessíveis.
- Duplicar IDs e tentar reescrever referências por heurística.

## Consequências

Sem protocolo, banco ou motor novos. A validação e publicação da definição continuam usando o contrato da nota 0341. Configurações sem representação no motor, como atividades ou modificadores exclusivos do Foundry, continuam fora do escopo.
