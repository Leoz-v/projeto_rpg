# 0259 - Bandeja persistente de dados

> **Migração MIT:** o comportamento abaixo é a especificação de referência do port anterior. A implementação nativa preserva o Host, protocolo e controles originais, mas substitui o executor gráfico de forma independente. Não se presume que todas as animações, física, efeitos ou biblioteca visual já estejam disponíveis. Ver src/renderer/src/dice/README.md.

A bandeja da campanha (`sharedDice`) é pública e opcional no estado legado.
O Host cria a identidade, guarda as posições normalizadas, e autoriza ações
pelo dono ou mestre e pela revisão atual. Há no máximo 32 dados na mesa e
oito por jogador. Somente `dice.throw` gera um resultado: o Host rola e
grava a nova face e a entrada pública de chat na mesma revisão. Não é
possível copiar um resultado de outro tipo de entrada ou de uma rolagem
privada. Protocolo 177; SQLite registra toda a bandeja numa coluna separada.

O cliente desenha dados estáticos no mesmo renderer, sem controlar o RNG.
Arrastar um dado confirma só a posição final. Uma nova sessão restaura
posições e faces diretamente, sem animação de histórico. Os dados que
sobram de rolagens locais e a ação de limpá-los continuam separados.

Desde o protocolo 178, um gesto rápido solta o dado com direção e
intensidade limitadas. O cliente só envia coordenadas normalizadas, não
o resultado nem o estado da física. O Host grava a posição final e
publica a origem e direção da animação; todos animam a mesma face rolada
pelo Host, sem reproduzir a trajetória da física da outra máquina.

Desde o protocolo 179, selecione de dois a oito dados, inclusive tamanhos
diferentes. O Host valida os donos e as revisões de todos antes de usar o
RNG. Um gesto usa o dado agarrado como âncora, preservando as posições
relativas até o limite da bandeja. Uma entrada pública associa cada dado
ao seu resultado e os clientes os animam em uma única simulação.

Desde o protocolo 180, o d100 ocupa uma vaga e usa uma única revisão,
identidade e face de 1 a 100. No cliente, as duas peças recebem o mesmo
gesto e voltam juntas à pose persistida; 00 + 0 representa 100.
Os limites da bandeja contam dados lógicos, não peças físicas.

Na animação, dados compartilhados em repouso são obstáculos fixos com o
mesmo formato e pose das peças visíveis. Cada simulação cria e remove
seus próprios obstáculos. Um dado em arremesso não colide com a sua pose
em repouso. Contatos não geram resultados, movimento sincronizado nem
mudanças no protocolo.

Desde o protocolo 181, cada dado guarda um identificador opcional de um
acabamento do catálogo embutido. O dono ou mestre pode trocá-lo sem
mudar a face ou posição. O Host grava o acabamento da rolagem no chat
para que mudanças posteriores não alterem animações já enfileiradas.
Dados antigos conservam o azul padrão. Modelos, arquivos e configurações
pessoais não são transmitidos.

Desde o protocolo 182, o dono ou mestre pode escolher um efeito visual
embutido por dado. O Host resolve a condição pela face oficial e registra
até um efeito por rolagem pública; os clientes o tocam após a animação,
sem alterar resultados, reproduzir histórico ou transmitir sons, macros
e configurações pessoais. Movimento reduzido desativa os efeitos visuais.

**Ainda fora do port:** efeitos compartilhados e anexos personalizados.
