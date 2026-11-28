# 0085 — Cunning Strike e Quivering Palm

## Contexto

Parte 5b2 da Fase 9 (notas 0082 e 0083): Cunning Strike, Improved Cunning Strike e Devious Strikes trocam dados do Sneak Attack por efeitos no alvo; o Quivering Palm marca o alvo num acerto e é encerrado depois. Os quatro eram só texto no backlog.

## Decisão

Escolhas do usuário:

- **Cunning Strike escolhido antes de rolar**, junto com o Sneak Attack (nota 0082).
- **Poison bloqueado sem o Poisoner's Kit** no inventário: o Host sabe o inventário, a regra é objetiva.
- **Pode trocar todos os dados:** o custo só precisa caber nos dados do Sneak Attack.
- **Quivering Palm com botão na ficha:** o personagem guarda quem está marcado (um de cada vez), e "encerrar" rola a salvaguarda do marcado, com o dano como proposta. A duração em dias fica com a mesa.

No modelo:

- Efeito novo **`rider_option`** (`docs/effects-spec.md` 3.35): uma opção de um dano extra, com o custo em dados (`dice`), um item exigido (`requires`) e as partes do `feature_use` (3.30) contra o alvo do ataque. **`rider_option_limit`** diz quantas por ataque (sem ele, uma).
- A ficha lista as opções no dano extra (`options`), com os números da fonte (CD 8 + DES + proficiência) e se o item está no inventário.
- `attack.make` leva as opções em `riders[].options`, conferidas antes de rolar. No acerto, o Sneak Attack rola o que sobra, e cada opção vira um `feature_used` ligado ao ataque (`attackOf`), com as partes resolvidas pela mesma sessão das características. As opções rodam em ordem, cada uma a partir do estado que a anterior deixou (`inSequence`, o mesmo passo a passo do Multiattack, que passou a usá-lo): Trip e Poison juntos deixam as duas condições. O dano do próprio ataque não encerra o que a opção impôs (o Knock Out não acorda com o dano do Sneak Attack que o derrubou).
- Na parte `save`: `maxSize` (o Trip só em Grande ou menor) e `until: "target_turn_end"` (o Obscure, até o fim do próximo turno do alvo).
- Parte nova **`mark`** e campo **`marked`** no `feature_use`: o personagem guarda as marcas em `marks` (`<campanha>.db` v24); a característica com `marked` age no marcado e tira a marca.
- Curadoria: Poison, Trip e Withdraw; Daze, Knock Out e Obscure; o limite de duas do Improved Cunning Strike; o Quivering Palm em duas características (marcar no acerto desarmado por 4 Focus Points; encerrar com CON, 10d12 de energia, metade no sucesso). Backlog: 712.
- Na tela, as opções aparecem embaixo do Sneak Attack marcado, com o custo; o Poison sem o kit fica desabilitado. Encerrar o Quivering Palm é um botão em "Usar características", com o nome do marcado.

## Alternativas descartadas

- **Opções como características no acerto (`onHit`)**, escolhidas depois de rolar: o custo sai dos dados do Sneak Attack, que já teriam sido rolados.
- **Avisar sem bloquear o Poison:** o Host tem o inventário; não há o que a mesa saiba e ele não.
- **Marcar o alvo com um efeito no token:** o personagem alvo não guarda efeitos de token, e a marca é de quem usou, um de cada vez.

## Limites conhecidos

- A salvaguarda repetida no fim de cada turno (Poison, Knock Out) é lembrada na nota; o mestre tira a condição no sucesso (como no Intimidating Presence, nota 0082).
- Daze e Withdraw ficam como nota: o Host não limita as ações do alvo nem move o token.
- O Quivering Palm não confere a Ação de Ataque nem conta os dias. Um alvo que saiu do mapa recusa o encerramento; marcar outro substitui.
- O Obscure com o alvo fora do combate fica com a mesa.
