# Teleporte estruturado

Misty Step é a primeira magia com uma parte de resolução `teleport`. O alcance de conjuração continua Self; a distância de deslocamento é um campo separado. O Host valida a identidade do conjurador, alcance, espaço desocupado, obstáculos no destino e visão do próprio token. A trajetória não é movimento normal: armadilhas e áreas são avaliadas apenas na entrada do destino. A resolução instantânea usa o registro `spell_applied` para impedir repetição. Na conjuração com efeitos iniciais, a transação existente reverte o gasto se o destino for recusado.

Primeiro incremento: mapas 2D, chão, sem montaria; destino por coordenadas de célula. A visão usa o solver de células iluminadas e a linha de visão até o centro do destino. Detecção somente por sentidos não é visão neste incremento. O mestre ainda pode resolver manualmente os casos não suportados.

Próximos incrementos: seletor visual compartilhado entre os mapas 2D/3D, prévia de alcance e validação local sem revelar dados ocultos; altura, camada e volume livre no cenário 3D; efeitos visuais de saída/chegada; passageiros e outros alvos, teleporte repetível, recursos de classe e monstro; importação de conteúdo com revisão das regras. Não se deve oferecer um modo de movimento de teleporte livre pelo cliente.
