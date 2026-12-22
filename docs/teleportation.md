# Teleporte estruturado

Misty Step é a primeira magia com uma parte de resolução `teleport`. O alcance de conjuração continua Self; a distância de deslocamento é um campo separado. O Host valida a identidade do conjurador, alcance, espaço desocupado, obstáculos no destino e visão do próprio token. A trajetória não é movimento normal: armadilhas e áreas são avaliadas apenas na entrada do destino. A resolução instantânea usa o registro `spell_applied` para impedir repetição. Na conjuração com efeitos iniciais, a transação existente reverte o gasto se o destino for recusado.

Primeiro incremento: mapas 2D, chão, sem montaria; destino por coordenadas ou seletor visual na própria janela de conjuração e no chat (círculo fixo de alcance, visão individual e prévia verde/vermelha/amarela). O mapa embutido usa a renderização e a névoa da mesa sem oferecer ações de edição; a seleção só é aplicada quando a conjuração é confirmada. O seletor cancela ao trocar de mapa e não cria gabarito persistente. A visão usa o solver de células iluminadas e a linha de visão até o centro do destino. Detecção somente por sentidos não é visão neste incremento. O mestre ainda pode resolver manualmente os casos não suportados.

Próximos incrementos: prévia de alcance e seletor na janela de conjuração 3D; suporte de modelos, camada Interior e volume livre no cenário 3D; efeitos visuais de saída/chegada; passageiros e outros alvos, teleporte repetível, recursos de classe e monstro; importação de conteúdo com revisão das regras. Não se deve oferecer um modo de movimento de teleporte livre pelo cliente.

## Terreno 3D (incremento inicial)

O Host aceita destinos no chão da camada Surface quando o documento tem heightfield válido e não possui objetos sólidos de superfície ou líquidos. A distância é euclidiana em 3D, contando altura do terreno e elevação de origem. A chegada zera a elevação relativa, sem exigir deslocamento de voo ou escalada; não é um modo de movimento livre. Buracos, bordas sem apoio, paredes no destino e sobreposição vertical de criaturas são recusados. Visão usa o raio do conjurador, relevo, altura de paredes, luz da célula e névoa manual. Altura de criaturas usa a dimensão de seu espaço como aproximação.

A resolução inicial aceita coordenadas; o chat pode selecionar o chão com raycast na visualização 3D (sem fallback no plano). Sem prévia de alcance 3D neste incremento. Plataformas/escadas de modelos, obstáculos de malha, líquidos, camada Interior e destinos suspensos precisam de geometria autoritativa adicional e continuam manuais. O cache do Host não confia em alturas fornecidas pelo cliente.

## Colisão de modelos (proxy conservador)

Ao salvar um mapa no editor, cada modelo de superfície não decorativo ganha um proxy imutável com caixa sólida em coordenadas da cena e retângulos de apoio confirmados por pares de triângulos horizontais do topo real. O Host lê e valida esses dados do asset do mapa, não da intenção de conjurar. A chegada usa a altura do apoio real, exige cobertura de toda a base do token e verifica o volume contra caixas sólidas; o raio de visão também testa essas caixas. A elevação relativa continua zero na chegada, como no renderizador.

Mapas antigos com modelos precisam ser abertos e salvos novamente; mapas sem modelos continuam compatíveis. Plataformas e pontes retangulares horizontais com topo verificável são suportadas, inclusive sobre buracos. Apoio em degraus inferiores, rampas, formas rotacionadas fora dos eixos, aberturas de janelas/portas em caixas e líquidos permanece conservador/manual. A iluminação ainda usa a grade de terreno existente. Esta versão não pretende substituir colisão de malha exata no Host.

## Superfícies trianguladas (escadas, rampas, rotações)

Modelos estáticos caminháveis com malha completa e dentro do orçamento de serialização recebem triângulos em coordenadas da cena. O Host calcula a altura superior real em cada ponto, exige cobertura integral da base por triângulos coplanares e rejeita geometria acima do plano de apoio ou terreno atravessando o modelo. Degraus inferiores são válidos se a base inteira couber no mesmo patamar; rampas contínuas com inclinação até 1:2 (2,5 ft por célula) e plataformas horizontais rotacionadas também. Triângulos duplicados não preenchem lacunas. A visão testa os triângulos nos modelos com dados completos; os outros conservam caixas de colisão.

O formato anterior de retângulos de apoio continua aceito. Salve novamente os mapas para gerar as malhas novas. Modelos animados, incompletos ou acima do limite continuam conservadores. O Host limita a 3.000 triângulos por modelo e 30.000 por cena, e limita a complexidade da prova de cobertura. Ainda não há seleção de camadas sobrepostas, escadas estreitas, líquidos ou teleporte no ar.

## Prévia interativa 3D

No fluxo adiado (chat), o seletor desenha três círculos máximos da esfera de alcance e a base de chegada projetada sobre a câmera 3D, com distância euclidiana e diferença de altura. A prévia usa o mesmo destino encaixado no grid do clique e os validadores compartilhados de terreno, modelos, ocupação e visão. Verde é provisório; vermelho bloqueia a seleção local; amarelo indica informação incompleta e permite tentar a resolução no Host. A geometria e as luzes são preparadas quando o estado muda, não a cada movimento do mouse. O Host continua responsável por dados ocultos. Uma recusa mantém o seletor aberto, sem aplicar outro efeito, e o seletor antigo não fecha uma nova seleção após uma resposta assíncrona. Os círculos são guias HUD, não superfícies visíveis do cenário.

Ainda não há seletor 3D embutido na janela de conjuração inicial: use coordenadas ou o fluxo adiado. O visualizador 3D de mapas planos também oferece a prévia.

## Seletor 3D na conjuração inicial

O formulário usa o mesmo visualizador 3D da mesa em modo de rascunho isolado. A seleção altera somente coluna e linha do formulário e marca o destino em dourado, inclusive quando as coordenadas são digitadas. Não há envio de movimento, atualização de token, névoa, alvo ou conjuração pelo seletor. O mapa começa centrado no conjurador; perspectiva, topo e ortográfica estão disponíveis. A confirmação usa a transação de conjuração já existente, com o Host validando o destino antes do gasto definitivo. O fluxo adiado e as coordenadas manuais continuam disponíveis.

## Névoa visual de teleporte

A resolução bem-sucedida adiciona uma marca opcional ao registro de chat, sem coordenadas. Cada cliente deriva os dois pontos exclusivamente de snapshots consecutivos já filtrados pela visibilidade do Host. Sem detecção precisa em ambos os pontos, não há efeito; seletores embutidos, troca de mapa, reconexão, histórico e saltos de revisão não reproduzem animações. A névoa prateada dura aproximadamente 720 ms, em duas nuvens independentes sem trajeto entre elas; o token já está na posição autoritativa. Em 2D ela fica sob a máscara de visão, em 3D é projetada na HUD. Respeita a preferência do sistema por movimento reduzido. Não há sincronização de relógio, áudio nem atraso artificial do movimento.

## Contrato reutilizável para magias importadas e homebrew

Não há tratamento por nome ou ID da magia. Inclua uma parte em `resolution` no JSON validado por `SpellSchema`:

```json
{
  "kind": "teleport",
  "subject": "self",
  "distanceFeet": 40,
  "distancePerSlotFeet": 10,
  "requiresSight": true,
  "requiresUnoccupiedSpace": true,
  "timing": "cast",
  "animation": {
    "departure": "flash",
    "arrival": "rings",
    "color": 3386094,
    "durationMs": 900
  }
}
```

`distancePerSlotFeet` é opcional e calculado pelo motor no círculo usado; o Host recebe a distância resolvida. `timing: "cast"` permite incluir explicitamente a parte na conjuração inicial, inclusive em magias compostas; `"manual"` deixa para o chat. Sem timing, preserva-se a política anterior. Cada parte de teleporte é de uso único por conjuração, mesmo em magias de duração longa, até haver contrato explícito de duração/recorrência. As animações aceitam `mist`, `flash`, `rings` e `none` em cada extremidade, cor RGB inteira opcional e duração de 150–2000 ms. Sem configuração, usa-se a névoa prateada. Nenhum código, URL ou autorização é aceito no efeito visual.

O conversor de texto sugere a resolução apenas para a frase simples de teleporte próprio instantâneo em espaço desocupado; revisão humana é necessária. Importadores de JSON devem preservar o campo `resolution` e validar com o schema compartilhado, não deduzir uma automação pelo ID. A integração externa ainda depende de o importador realmente fornecer esses dados. O serviço interno `teleportToken` pode ser reutilizado por outras fontes autorizadas. Transporte de terceiros, grupos, destinos entre mapas, recorrência e espaços ocupados ainda não fazem parte deste contrato.

## Seleção na mesa

O seletor principal da conjuração usa o mapa da mesa em vez de outra janela 3D. A janela de conjuração é suspensa sem desmontar o rascunho; clicar num destino válido retorna às opções, sem gastar espaços ou mover tokens. Esc/Cancelar retorna ao rascunho. A prévia em janela continua opcional, maior e inicialmente em vista superior. A seleção do chat mantém o seletor aberto se o Host recusar o destino. O clique indica o centro da criatura (Tiny usa meios quadrados), e a prévia 3D usa um único contorno horizontal de alcance; distância vertical continua sendo verificada. Mapas 3D abertos em 2D mostram validação de altura pendente.

## Diagnóstico de destinos indisponíveis

Com névoa automática desligada, o teleporte segue a visibilidade manual da mesa (células reveladas); não exige uma grade de visão que a mesa desativou. Com névoa automática ligada, exige visão real de quem conjura. A colisão/ocupação continua obrigatória nos dois modos. O relevo admite inclinação moderada, sem exigir terreno perfeitamente plano; paredes sintéticas de penhasco não são obstáculos infinitamente altos. O seletor 3D informa a causa de recusa geométrica conhecida (origem, destino, apoio, ocupação, dimensão ou objeto). O Host mantém detalhes de geometria oculta genéricos para jogadores. Mapas antigos sem proxies de colisão ainda exigem salvar novamente no editor.

## Pisos de modelos e efeitos visuais

Pisos finos e plataformas usam a altura real da malha, não a altura inflada da caixa de colisão. Pequenas bordas chanfradas são toleradas; o volume de colisão não se estende indefinidamente até o teto. O seletor nativo usa meios quadrados sobre modelos elevados para encaixar pisos fora da grade. O orçamento de malhas foi ampliado (90.000 coordenadas por modelo, 900.000 por mapa). Mapas existentes devem ser salvos novamente no editor para gerar os proxies atualizados; andares sobrepostos continuam limitados à superfície caminhável mais alta.

As transições confirmadas são capturadas no store antes do batching do React. A névoa padrão agora dura 1100 ms, começa no primeiro quadro renderizado, tem maior opacidade e aparece acima da HUD dos tokens. Com movimento reduzido, usa uma marca estática. As extremidades continuam sujeitas à visibilidade do cliente e não há reprodução de histórico. Com um token selecionado, o mestre vê a névoa se aquele token enxerga quem se teleportou. A névoa segue a opção "Efeitos no mapa" e tem um som próprio (nota 0277).
