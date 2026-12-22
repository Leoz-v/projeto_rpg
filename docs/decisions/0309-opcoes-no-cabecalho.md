# 0309 — Opções no cabeçalho

## Contexto

Temas e regras das fichas, dados 3D e Sobre estavam em Sessão. As preferências locais do mapa e do carrossel de combate dependiam de abrir suas respectivas ferramentas.

## Decisão

Adicionar Opções à barra de ferramentas dos dois papéis. Reutilizar os diálogos existentes para fichas e dados. Dados 3D, Carrossel de combate e VTT usam a mesma janela de configurações, com navegação por categorias, ajuste responsivo e restauração de padrões. VTT reúne efeitos, mira, indicadores e Sobre; Carrossel reúne layout, retratos, recursos e informações. Os atalhos contextuais permanecem sincronizados. Sessão fica reservada à presença, conexão, pedidos de rolagem e recuperação/exportação da campanha. A aparência do carrossel usa uma única fonte local de preferências para atualizar todos os controles imediatamente.

## Alternativas descartadas

- Manter preferências globais misturadas com a sessão.
- Duplicar configurações ou alterar sua persistência e permissões.

## Consequências

As opções ficam disponíveis mesmo antes de abrir um mapa ou iniciar combate. As chaves locais, as permissões e os contratos do Host permanecem iguais; não há alteração de protocolo ou banco.
