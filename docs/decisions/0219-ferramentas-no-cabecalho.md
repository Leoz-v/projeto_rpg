# 0219 — Ferramentas da mesa no cabeçalho

## Contexto

A faixa de 76 px do mestre continuava na tela mesmo com o painel fechado. Com a largura inicial de 304 px, a navegação e o painel ocupavam juntos 380 px. Sessão aparecia duas vezes. A lista de mapas mostrava poucas cenas e os controles do token selecionado ficavam misturados à criação de outro.

## Decisão

O cabeçalho reúne os destinos de cada papel em uma única navegação. A ferramenta ativa tem sublinhado e estado pressionado. O painel começa com 264 px e pode ser redimensionado. Repetir a seleção ou usar o botão de recolher libera toda a largura. Esc dentro do painel também recolhe, preservando as teclas de edição de campos e diálogos.

A lista de cenas vem antes das ações de criação. A seleção de um token da cena abre o inspetor e guarda o formulário de criação. O botão de adicionar limpa a seleção e recupera o rascunho. O título e a ação de recolher permanecem visíveis durante a rolagem.

## Alternativas descartadas

Reduzir só os ícones deixaria a faixa permanente. Sobrepor o painel ao mapa no desktop esconderia parte da cena e dificultaria o arraste.

## Consequências

Em 1600 × 900 com chat aberto, o mestre ganha 116 px de mapa com o painel na largura inicial. A preferência de largura já gravada continua valendo. Em janelas estreitas a navegação usa ícones com nomes acessíveis e dicas. O conteúdo e as permissões das fichas permanecem iguais.
