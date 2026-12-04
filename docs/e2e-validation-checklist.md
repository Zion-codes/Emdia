# Checklist de Validação E2E — Android

> A execução em emulador Android e dispositivos físicos é **externa ao sandbox Linux** onde os testes unitários e de integração em memória são executados. Este documento registra os pré-requisitos, comandos Maestro e checklist manual para validação em ambiente nativo.

## 1. Pré-requisitos

- **Identificador do app:** `app.zioncodes.emdia` (`expo.android.package` em `app.json`).
- **Maestro CLI:** instalado e disponível no `PATH` (`maestro --version`).
- **Android:**
  - Android Studio / SDK com emulador API 33+ iniciado (`adb devices` listando o emulador) ou aparelho físico com depuração USB.
  - Build dev ou release instalado: `npx expo run:android` ou `eas build --platform android`.

## 2. Execução dos Flows Maestro

Todos os flows em `.maestro/` usam `appId: app.zioncodes.emdia` e os `testID` reais do app. Os que precisam de banco vazio usam `launchApp` com `clearState: true`. Não ligue o bloqueio biométrico nos flows (o padrão é desligado).

### Localmente (Android)

1. Gere o projeto nativo e o APK sem Metro (a pasta `android/` não é versionada):

```bash
npx expo prebuild --platform android --no-install
(cd android && ./gradlew assembleRelease -PreactNativeArchitectures=x86_64)
```

2. Inicie um emulador (API 34, x86_64, `google_apis`) e instale o APK:

```bash
adb install -r android/app/build/outputs/apk/release/app-release.apk
```

3. Instale o Maestro (versão de referência: `2.13.0`) e rode:

```bash
curl -fsSL "https://get.maestro.mobile.dev" | MAESTRO_VERSION=2.13.0 bash
maestro test .maestro/
```

Ou individualmente: `maestro test .maestro/smoke-navigation.yaml`.

### Flows

- `smoke-navigation.yaml`: primeiro uso na Início (atalhos Transações, Faturas e Recorrências), Categorias, o botão `+` abrindo o formulário de Novo lançamento, a navegação de volta pelos atalhos da Início, Pessoas (`tab-responsibles`, com "Novo responsável" e "Abrir extrato de Você") e Ajustes (`tab-settings`, com a tela de ajustes e "Aparência"), e o retorno à Início.
- `settings-profile-theme-privacy.yaml`: perfil, tema e modo privacidade em Configurações, com persistência após reiniciar.
- `transaction-pay-balance.yaml`: cria categoria e despesa de R$ 50,00, paga e confere o saldo, inclusive após reiniciar.
- `transaction-feedback-undo.yaml`: feedback de criação/edição/exclusão, desfazer a exclusão e expiração antes de reiniciar.
- `transaction-form-validation-discard.yaml`: erro por campo, cancelamento da confirmação e descarte explícito do rascunho.
- `transaction-edit-type-guard.yaml`: bloqueia a troca de tipo em despesa parcialmente paga e em despesa ligada a cartão.
- `recurrence-edit-scope-reactivate.yaml`: despesa recorrente com adiantamento de ocorrências, edição "Só esta" e "Esta e as próximas", encerramento e reativação.
- `invoice-limit-payment-revert.yaml`: cartão e compra parcelada acima do limite, pagamento, estorno, navegação entre meses e persistência.
- `home-goal-category-filter.yaml`: categoria, despesa e meta mensal, filtro por categoria e retorno da meta ao remover o filtro.
- `zio-63-accessibility.yaml`: nomes de campos, ação de data e alternância visual de valores.

### Sem CI

O repositório não tem mais workflows de CI. Os flows rodam só localmente, com `maestro test .maestro/` num emulador ou aparelho com o build instalado.

## 3. Checklist Manual — Android (Emulador / Aparelho)

- [ ] App inicializa sem crash após splash screen e cria/migra o banco SQLite (`PRAGMA user_version = 6`) com owner `Você`.
- [ ] A barra inferior exibe Início, Categorias, +, Pessoas e Ajustes e respeita a área segura. O botão + abre direto o formulário de Novo lançamento. Transações, Faturas e Recorrências são atalhos da Início.
- [ ] Edição de perfil (`Nome` e cor do avatar) persiste após fechar e reabrir o app.
- [ ] Alternância de tema (`Automático`, `Claro`, `Escuro`) atualiza imediatamente a interface e a barra de status e persiste entre sessões.
- [ ] Modo privacidade (`Ocultar valores`) persiste entre sessões.
- [ ] Bloqueio por biometria (quando biometria está cadastrada no emulador/aparelho): solicita autenticação ao ativar/desativar, bloqueia ao ir para segundo plano e desbloqueia com biometria válida.
