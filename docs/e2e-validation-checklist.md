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

Execute os dois flows em `.maestro/` após instalar o app no emulador/simulador alvo:

```bash
maestro test .maestro/
```

Ou individualmente:

```bash
maestro test .maestro/smoke-navigation.yaml
maestro test .maestro/settings-profile-theme-privacy.yaml
```

Flows cobertos:
- `.maestro/smoke-navigation.yaml`: inicialização do app, abertura do cadastro de categoria e acesso a Novo lançamento, Transações e Faturas pelo menu `+`, além de Responsáveis e Configurações.
- `.maestro/settings-profile-theme-privacy.yaml`: abertura da aba `Configurações`, edição do nome do perfil, alternância de tema (`Escuro` / `Automático`) e alternância do modo privacidade.

## 3. Checklist Manual — Android (Emulador / Aparelho)

- [ ] App inicializa sem crash após splash screen e cria/migra o banco SQLite (`PRAGMA user_version = 1`) com owner `Você`.
- [ ] A navegação exibe Início, Categorias, +, Responsáveis e Configurações. O menu + abre Novo lançamento, Transações e Faturas. A barra inferior respeita a área segura (`edgeToEdgeEnabled: true`).
- [ ] Edição de perfil (`Nome` e cor do avatar) persiste após fechar e reabrir o app.
- [ ] Alternância de tema (`Automático`, `Claro`, `Escuro`) atualiza imediatamente a interface e a barra de status e persiste entre sessões.
- [ ] Modo privacidade (`Ocultar valores`) persiste entre sessões.
- [ ] Bloqueio por biometria (quando biometria está cadastrada no emulador/aparelho): solicita autenticação ao ativar/desativar, bloqueia ao ir para segundo plano e desbloqueia com biometria válida.

## 4. Checklist Manual — iOS (Simulador / Aparelho)

- [ ] App inicializa com `bundleIdentifier` `app.zioncodes.emdia` sem crash e cria/migra o banco SQLite com owner `Você`.
- [ ] A navegação exibe Início, Categorias, +, Responsáveis e Configurações, respeitando o indicador de início. O menu + abre Novo lançamento, Transações e Faturas.
- [ ] Edição de perfil (`Nome` e cor do avatar) persiste após encerrar e reabrir o app.
- [ ] Alternância de tema (`Automático`, `Claro`, `Escuro`) atualiza UI e status bar corretamente.
- [ ] Modo privacidade persiste entre sessões.
- [ ] Face ID / Touch ID (habilitado no Simulator via *Features > Face ID > Enrolled*): solicita permissão (`NSFaceIDUsageDescription`), autentica ao ativar/desativar e bloqueia/desbloqueia corretamente.
