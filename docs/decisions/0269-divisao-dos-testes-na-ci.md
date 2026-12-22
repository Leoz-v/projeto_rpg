# 0269 — Divisão dos testes de ponta a ponta na CI

## Contexto

A CI dividia os 102 testes de ponta a ponta em quatro máquinas, por arquivo. Os dois arquivos mais longos (`map` e `items`) caíam na mesma: numa rodada ela levou 20 minutos, e as outras, de 5 a 10.

## Decisão

- `scripts/e2e-split.mjs` distribui os testes um a um entre 12 máquinas, o que espalha os demorados de um mesmo arquivo. Pelos tempos daquela rodada, a máquina mais lenta fica em cerca de 4,7 minutos.
- Todo PR continua rodando a suíte inteira. Só um PR que muda apenas documentação não a roda.
- O check `e2e` continua reunindo o resultado de todas as máquinas.

## Alternativas descartadas

- **Rodar num PR só os testes das áreas alteradas:** simulado nos 40 merges anteriores, economizaria menos de 1 minuto em média, com erros descobertos só na `main` e uma lista de áreas para manter.
- **Mais máquinas:** tipos, lint e testes unitários já levam de 4 a 7 minutos, e a conta gratuita do GitHub roda até 20 trabalhos ao mesmo tempo.
- **Vários testes ao mesmo tempo por máquina:** cada um abre um ou mais apps, sem placa de vídeo na CI, e a lentidão causaria falhas falsas.

## Consequências

- O script acha os testes pela linha `test(` sem recuo. Um teste unitário falha se algum ficar de fora.
