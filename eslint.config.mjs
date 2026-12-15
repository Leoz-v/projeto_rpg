// @ts-check
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const nodeBuiltins = {
  group: ['node:*'],
  message: 'Módulos do Node não são permitidos aqui.',
};

export default tseslint.config(
  // A fonte importada do Tidy usa o typecheck e a suíte do app; as regras estritas do Host ficam no seu próprio código.
  { ignores: ['.local/**', '.agents/skills/**', '.claude/skills/**', '.github/skills/**', 'out/**', 'dist/**', 'release/**', 'node_modules/**', 'coverage/**', 'test-results/**', 'playwright-report/**', 'src/renderer/src/tidy/**'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-ignore': true, 'ts-expect-error': 'allow-with-description' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    files: ['**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
  },
  // Fronteira inviolável do motor de regras.
  {
    files: ['packages/rules-engine/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'react', message: 'rules-engine não pode depender de UI.' },
            { name: 'pixi.js', message: 'rules-engine não pode depender de UI.' },
            { name: 'electron', message: 'rules-engine não pode depender do Electron.' },
          ],
          patterns: [nodeBuiltins],
        },
      ],
    },
  },
  // Renderer: sem Electron e sem Node; tudo passa pelo preload.
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'electron', message: 'O renderer usa só a API exposta em window.vtt.' }],
          patterns: [nodeBuiltins],
        },
      ],
    },
  },
  // Motor e editor 3D (portado do vtt-3d-proto): permite `!` em laços de malha/terreno, mantendo sem `any` e sem `@ts-ignore`.
  {
    files: ['src/renderer/src/canvas3d/**/*.ts'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  {
    files: ['src/main/**/*.ts', 'src/preload/**/*.ts', '*.config.ts', 'e2e/**/*.ts', 'scripts/**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
);
