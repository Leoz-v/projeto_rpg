# Testes de ponta a ponta

- **Ponta a ponta (Playwright, `e2e/`, nota 0073):** `pnpm test:e2e` abre o app de verdade, com o mestre e um jogador em perfis temporários. Localmente as janelas abrem fora do monitor, sem foco (`E2E_SHOW=1` as mostra).
- Na CI, só no Linux: `scripts/e2e-split.mjs` distribui os testes entre até 12 máquinas pelos tempos da última execução disponível na main e agrupa os testes de janela em uma máquina com Openbox (nota 0381).
- O mapa é conferido pela interface, sem comparar imagens. As capturas de falha são automáticas. Para as intermediárias, use `E2E_SCREENSHOTS=1`. Os testes de localização dos controles do editor 3D usam Vitest com happy-dom, sem WebGL.
