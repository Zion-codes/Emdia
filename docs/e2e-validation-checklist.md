# Checklist de Validação E2E — Android e iOS

> A execução em emulador Android, simulador iOS e dispositivos físicos é **externa ao sandbox Linux** onde os testes unitários e de integração em memória são executados. Este documento registra os pré-requisitos, comandos Maestro e checklist manual para validação em ambiente nativo.

## 1. Pré-requisitos

- **Identificador do app:** `app.zioncodes.emdia` (`expo.android.package` e `expo.ios.bundleIdentifier` em `app.json`).
- **Maestro CLI:** instalado e disponível no `PATH` (`maestro --version`).
- **Android:**
  - Android Studio / SDK com emulador API 33+ iniciado (`adb devices` listando o emulador) ou aparelho físico com depuração USB.
  - Build dev ou release instalado: `npx expo run:android` ou `eas build --platform android`.
- **iOS (macOS):**
  - Xcode com Simulator iniciado (`xcrun simctl list devices booted`) ou aparelho físico provisionado.
  - Build dev ou release instalado: `npx expo run:ios` ou `eas build --platform ios`.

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

3. Instale o Maestro (versão usada no CI: `2.13.0`) e rode:

```bash
curl -fsSL "https://get.maestro.mobile.dev" | MAESTRO_VERSION=2.13.0 bash
maestro test .maestro/
```

Ou individualmente: `maestro test .maestro/smoke-navigation.yaml`.

### Flows

- `smoke-navigation.yaml`: primeiro uso na Início, Categorias, opções do menu `+` (Novo lançamento, Transações, Faturas, Recorrências), Responsáveis e Configurações, todos com `assertVisible`.
- `settings-profile-theme-privacy.yaml`: edição do nome do perfil, tema e modo privacidade, com persistência após `stopApp`/`launchApp`.
- `transaction-pay-balance.yaml`: cria categoria e despesa de R$ 50,00, confere pendente e "Falta pagar", paga, confere "Tudo pago" e a persistência após reiniciar o app.

### No CI

O workflow `.github/workflows/e2e-android.yml` roda os flows em um emulador Android (API 34, x86_64) nos pull requests para `main` (ou seja, `develop` → `main`) e manualmente (`workflow_dispatch`). Ele gera o APK release com a assinatura debug do template do Expo (sem keystore de produção nem segredos), grava o resultado em JUnit e publica screenshots e logs do Maestro como artefato `maestro-resultados`.

## 3. Checklist Manual — Android (Emulador / Aparelho)

- [ ] App inicializa sem crash após splash screen e cria/migra o banco SQLite (`PRAGMA user_version = 1`) com owner `Você`.
- [ ] A navegação exibe Início, Categorias, +, Responsáveis e Configurações. O menu + abre Novo lançamento, Transações, Faturas e Recorrências. A barra inferior respeita a área segura (`edgeToEdgeEnabled: true`).
- [ ] Edição de perfil (`Nome` e cor do avatar) persiste após fechar e reabrir o app.
- [ ] Alternância de tema (`Automático`, `Claro`, `Escuro`) atualiza imediatamente a interface e a barra de status e persiste entre sessões.
- [ ] Modo privacidade (`Ocultar valores`) persiste entre sessões.
- [ ] Bloqueio por biometria (quando biometria está cadastrada no emulador/aparelho): solicita autenticação ao ativar/desativar, bloqueia ao ir para segundo plano e desbloqueia com biometria válida.

## 4. Checklist Manual — iOS (Simulador / Aparelho)

- [ ] App inicializa com `bundleIdentifier` `app.zioncodes.emdia` sem crash e cria/migra o banco SQLite com owner `Você`.
- [ ] A navegação exibe Início, Categorias, +, Responsáveis e Configurações, respeitando o indicador de início. O menu + abre Novo lançamento, Transações, Faturas e Recorrências.
- [ ] Edição de perfil (`Nome` e cor do avatar) persiste após encerrar e reabrir o app.
- [ ] Alternância de tema (`Automático`, `Claro`, `Escuro`) atualiza UI e status bar corretamente.
- [ ] Modo privacidade persiste entre sessões.
- [ ] Face ID / Touch ID (habilitado no Simulator via *Features > Face ID > Enrolled*): solicita permissão (`NSFaceIDUsageDescription`), autentica ao ativar/desativar e bloqueia/desbloqueia corretamente.
