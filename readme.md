# Em Dia

Aplicativo de controle financeiro pessoal e doméstico, feito com Expo e React Native. Funciona **100% local**: os dados ficam no aparelho, em um banco SQLite cifrado com SQLCipher, sem conta, login ou servidor. O app é **somente Android**.

## Requisitos

- Node.js e npm (o projeto usa npm e o `package-lock.json`).
- Android SDK com emulador ou um aparelho Android com depuração USB.
- Conta Expo/EAS para gerar builds (`npm run eas:build:*`).

## Comandos

```bash
npm ci
npm start
npm run android
npm run typecheck
npm run lint
npm run format:check
npm test
```

- `npm start`: inicia o servidor Expo.
- `npm run android`: compila e roda o app no emulador ou aparelho Android.
- `npm test`: roda o Jest com cobertura; o projeto exige 100% de linhas, branches, funções e statements.

## Estrutura

```text
src/
├── database/    cliente SQLite/SQLCipher, migrações e repositórios
├── modules/     telas e componentes por domínio (home, transactions, invoices,
│                recurrences, categories, responsibles, settings)
├── navigation/  navegação raiz, abas e barra inferior
├── shared/      componentes, hooks, utilitários, tema e cache de consultas
├── state/       estados globais (banco, bloqueio, snackbar, preferências)
└── theme/       tokens, cores e layout
tests/           configuração global do Jest
docs/            documentação de release, privacidade, QA e decisões de interface
.maestro/        flows E2E do Maestro
```

## Fluxo de branches

- PRs de tarefa são abertos para `develop`.
- Uma release é feita por um PR de `develop` para `main`.

## Documentação

- [Runbook de release com EAS](docs/release-eas-runbook.md)
- [Política de privacidade](docs/privacy-policy.md)
