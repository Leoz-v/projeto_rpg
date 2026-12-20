# 0258 — Dados 3D no renderer

> **Migração MIT:** o comportamento abaixo é a especificação de referência do port anterior. A implementação nativa preserva o Host, protocolo e controles originais, mas substitui o executor gráfico de forma independente. Não se presume que todas as animações, física, efeitos ou biblioteca visual já estejam disponíveis. Ver src/renderer/src/dice/README.md.

**Contexto:** o Host já resolve as rolagens; a animação não precisa de um
novo protocolo ou motor de regras.

**Decisão:** manter a fonte do port em `src/renderer/src/dice`, compilada
pelo Vite junto ao app. Sem bundle versionado, carregador de módulos do
Foundry ou instalação separada. Usar um worker local para física de
apresentação e `vtt-dice://assets/` apenas para os recursos empacotados.
A bandeja está presente em toda mesa, sem ativação. Sessão → Dados 3D abre as preferências.
Ela recebe somente novas entradas já filtradas da conversa; nunca refaz
a rolagem nem transmite a animação. A bandeja não intercepta o mapa por
padrão; o modo de mover dados é explícito.
A revelação de entradas novas e das auxiliares vinculadas espera só a
animação local. A espera é limitada a oito segundos e não se
aplica a histórico, janela em segundo plano ou movimento reduzido.
A iniciativa segue o mesmo prazo: o carrossel segura só a ordem visual e
os valores em animação, sem alterar os turnos ou permissões do Host.

**Alternativas:** incorporar o bundle pronto ou transmitir dados de física
pela rede. A primeira separa o build da fonte; a segunda duplica estado
sem melhorar a autoridade do Host.

**Consequências:** preferências locais por campanha e jogador, com efeitos
e modelos só no renderer. Tabelas de itens carregam as faces da tabela e
da sub-rolagem (protocolo 176); o histórico sem faces continua válido.
O protocolo 183 acrescenta faces de armadilhas e perigos, separadas do
resultado após defesa. O Host limita o registro visual a 200 faces por
entrada e só o envia a jogadores quando o alvo é percebido com precisão;
as armadilhas ocultas não enviam os metadados novos. As salvaguardas
continuam nas entradas já existentes. O protocolo 184 registra as faces
de recargas e de contágios, disponíveis ao mestre e ao dono, sem mudar
a visibilidade das notas que já existiam nem inventar faces de recargas fixas.
O protocolo 185 acrescenta o d20 da última carga e os testes de
pergaminho de NPCs, respeitando a privacidade do inventário e a visão.
O protocolo 186 acrescenta as faces da distância de encontro em viagem,
sem mudar a conversão em pés que aparece na conversa.
O protocolo 187 registra as faces de bônus de PV máximos por alvo,
filtradas pela visão e controle. O dano de retorno do Overchannel reutiliza
as faces já presentes no registro da conjuração.
O protocolo 188 acrescenta as faces de traços de monstros rolados no
início do turno, filtradas pela visão e controle.
O protocolo 189 registra os dados de Reflexos (Mirror Image) e de Free Casting
sem alterar o acerto, o dano ou o gasto do espaço de magia.
O protocolo 190 registra uma face de reflexão por alvo resolvido e evita
repetir dados de dano redirecionado, sem alterar a resolução do Host.
O protocolo 191 registra as faces brutas de penalidades no dano dos ataques,
sem alterar os pisos ou o dano final.
O protocolo 192 preserva as faces dos dados somados ou subtraídos nas
rolagens de d20, sem mudar o total calculado pelo motor.
O protocolo 193 preserva essas faces quando ataques e salvaguardas contra
a morte esperam uma decisão; o Host só as publica na resolução.
O protocolo 205 inclui `diceFinish` por resultado em iniciativa e
salvaguardas forçadas. A bandeja usa o acabamento do participante nos
dados dele, não no dano compartilhado. As projeções mantêm as regras de
visibilidade da iniciativa e omitem o acabamento de fontes não percebidas.

O protocolo 204 acrescenta `dice.actor_finish` e um acabamento opcional
por personagem ou NPC. O Host o registra nas rolagens de teste e ataque
compatíveis; jogadores não recebem o acabamento de uma fonte oculta.
O acabamento não altera resultados, preferências locais ou a bandeja compartilhada.

O protocolo 203 acrescenta `dice.tray_effect` (somente o mestre) e salva
`sharedDiceDefaultEffect` na campanha. Uma escolha explícita, inclusive
`none`, prevalece no novo dado; a alteração não afeta dados já colocados.

O protocolo 202 acrescenta `dice.tray_finish` (somente o mestre) e salva
`sharedDiceDefaultFinish` na campanha. O Host usa esse acabamento em
`dice.place` se não vier uma escolha explícita. Dados existentes não mudam.

O protocolo 201 acrescenta o comando `dice.tray_access` do mestre e o
campo opcional `sharedDiceAccess`, salvo na campanha. Sem configuração,
jogadores usam seus dados compartilhados. Em modo `gm`, apenas o mestre
pode alterar a bandeja, sem afetar a animação das rolagens normais.

O protocolo 200 acrescenta `spell_applied.healing.rollUnused` quando a
rolagem não determina a cura de nenhum alvo. O registro do Host fica intacto.
A cura dividida e a cura mista continuam a animar se dependem da rolagem.

O protocolo 199 marca com `fixed: true` as faces de dano determinadas
pelo gerador de máximo. O cálculo e o registro de dano são preservados.
A bandeja omite essas faces sem omitir dados realmente rolados na mesma ação.

O protocolo 198 acrescenta `hit_die.fixedMaximum` quando uma regra usa o
máximo do Dado de Vida sem chamar o gerador de dados. Vale no descanso
curto e nas características que gastam Dados de Vida; a cura não muda.

O protocolo 197 acrescenta `crafting.materialsRoll`: o d100 existente da
busca por materiais, tanto no início do projeto quanto na indisponibilidade.
A animação não altera as chances, a cobrança nem o progresso.

O protocolo 196 acrescenta `monster_action.healingRoll` com as faces e o
total bruto da cura própria de NPC. O campo é omitido se não houver
rolagem ou se o jogador não puder perceber ou controlar a fonte.
O valor de PV recuperados continua no campo `healed`.

O protocolo 195 acrescenta `attack_roll.damage.discardedWeaponRoll` com as
faces reais do conjunto descartado de dano da arma. Não altera o dano nem
gera outra rolagem. O Host aplica a mesma visibilidade das penalidades de dano.

O protocolo 194 acrescenta as faces novas de usos separados de Inspiração,
incluindo o d20 descartado, sem repetir os dados da rolagem original.
Rolagens sem formato reconhecido
continuam na conversa. Resta integrar os eventos sem rolagem estruturada, a revelação
de entradas sem vínculo estruturado e qualquer compartilhamento futuro de configurações. A
licença e as origens dos recursos estão em `src/renderer/src/dice/NOTICE.md`;
revisar distribuição antes de publicar.
