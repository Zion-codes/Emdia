# Runbook de Release EAS e Lojas — Em Dia v2.0.0

O workflow de produção gera um APK Android assinado para instalação direta. Este guia também documenta as etapas opcionais de distribuição pelas lojas.

---

## 1. Pré-requisitos

1. Conta Expo/EAS com acesso ao projeto (`app.zioncodes.emdia`).
2. Para distribuição pela Google Play, conta **Google Play Console** (com o app criado para o package `app.zioncodes.emdia`).
3. Para distribuição iOS, conta **Apple Developer Program** e **App Store Connect** (com o App ID `app.zioncodes.emdia` registrado).
4. Para publicação nas lojas, política de privacidade publicada em URL HTTPS pública a partir de [docs/privacy-policy/index.html](./privacy-policy/index.html) e preenchida nas duas lojas.
5. Sessão autenticada no EAS CLI:
   ```bash
   npx eas-cli login
   ```
6. Caso `extra.eas.projectId` ainda não esteja vinculado em `app.json`, vincular o projeto uma única vez:
   ```bash
   npx eas-cli init
   ```

---

## 2. Credenciais e Assinatura (Android e iOS)

Todas as credenciais de assinatura devem ser gerenciadas remotamente pelo EAS. **Nunca** versione arquivos `.jks`, `.keystore`, `.p8`, `.p12`, `.mobileprovision` ou `google-play-service-account.json` no repositório (todos já estão listados no `.gitignore`).

### Android (APK assinado)
- O EAS gera e armazena o **Upload Keystore** automaticamente no primeiro build `production`, ou você pode configurar previamente via:
  ```bash
  npx eas-cli credentials --platform android
  ```
- Para submissão automatizada na Play Console via `eas submit`, configure uma **Service Account JSON** do Google Cloud com permissão de lançamento no Play Console e informe o caminho apenas localmente ou via segredo do EAS (`GOOGLE_SERVICES_ACCOUNT_JSON` / prompt interativo do `eas submit`), sem gravar no Git.

### iOS (IPA)
- O EAS gerencia o **Apple Distribution Certificate** e o **App Store Provisioning Profile** para `app.zioncodes.emdia`:
  ```bash
  npx eas-cli credentials --platform ios
  ```
- O versionamento automático está configurado em `eas.json` com `"appVersionSource": "remote"` e `"autoIncrement": true` no perfil `production` (incrementando `versionCode` no Android e `buildNumber` no iOS a cada build de produção).

---

## 3. Perfis de Build (`eas.json`)

| Perfil | Finalidade | Formato |
| --- | --- | --- |
| `development` | Dev Client para testes locais em dispositivo físico | APK (Android) / Ad-hoc (iOS) |
| `preview` | Homologação interna rápida | APK (Android) / Internal (iOS) |
| `production` | Instalação direta no Android | APK Android assinado. A configuração iOS permite um IPA para a loja em execução separada. |

---

## 4. Geração dos Builds de Produção

Abra os PRs de tarefa para `develop`. Para uma release, abra um PR da `develop` do próprio repositório para `main`. O merge desse PR dispara o workflow `Expo production build` no GitHub Actions. Ele executa primeiro o job `verify` (`typecheck`, `lint`, `format:check` e testes com cobertura) no commit integrado e, somente se todas as verificações passarem, inicia e aguarda o build Android no perfil `production`. A submissão às lojas é uma etapa posterior.

O projeto configurado em `app.json` é `@ze_fernando/emdia`. Cadastre um token Expo com acesso de build ao projeto como segredo de Actions chamado `EXPO_TOKEN` no repositório `Zion-codes/Emdia`. O modo não interativo exige que a keystore de upload do Android já esteja configurada no EAS.

Antes de disparar os builds, valide a qualidade local:

```bash
npm run typecheck && npm run lint && npm run format:check && npm test
```

O mesmo APK pode ser gerado manualmente com o comando abaixo.

```bash
npm run eas:build:prod
```

Quando o EAS indicar que o build terminou, abra o link do build no dispositivo Android, baixe o arquivo `.apk` e abra-o para instalar. Se o Android solicitar, permita a instalação pelo aplicativo que abriu o arquivo.

---

## 5. Distribuição Inicial em Faixa de Teste

### Google Play Console — Teste Interno (`internal`)
Para enviar esta versão à Google Play, gere separadamente um Android App Bundle (`.aab`) com `android.buildType` definido como `app-bundle` em um perfil de build dedicado à loja. Selecione esse AAB na submissão. O perfil `submit.production.android` em `eas.json` já aponta para `"track": "internal"` e `"releaseStatus": "draft"`:

```bash
npm run eas:submit:android
```

1. No Google Play Console, acesse **Teste > Teste interno**.
2. Revise o rascunho criado, adicione os testadores internos e publique apenas para a faixa interna.
3. Valide instalação, SQLite, biometria, backup/restauração e telas principais em aparelho físico.

### Apple App Store Connect — TestFlight
```bash
npm run eas:submit:ios
```

1. Aguarde o processamento do build no App Store Connect > **TestFlight**.
2. Confirme a declaração de criptografia (já marcada como `ITSAppUsesNonExemptEncryption: false` em `app.json`).
3. Distribua para testadores internos/externos no TestFlight e valide em iPhone físico (incluindo Face ID e backup/restauração).

---

## 6. Promoção para Produção Pública

Somente após aprovação nos testes internos (Play Console + TestFlight):
1. Confirme que os metadados em [docs/store/store-listing-pt-br.md](./store/store-listing-pt-br.md), screenshots, Feature Graphic (1024×500) e URL da Política de Privacidade estão completos nas duas lojas.
2. No Google Play Console, promova a versão validada de **Teste interno** para **Produção**.
3. No App Store Connect, selecione o build validado no TestFlight e envie para revisão da App Store (*Submit for Review*).

---

## 7. Passo a passo dos comandos e necessidade de cada um

Esta seção resume todos os comandos do fluxo de qualidade, publicação da política de privacidade e pipeline EAS (mantido apenas no Git até o momento em que você decidir publicar nas lojas).

### A. Validação local (obrigatória antes de qualquer release)

1. `npm run typecheck` (`tsc --noEmit`)
   - **Necessidade:** garante zero erros de tipagem TypeScript antes de compilar código nativo no EAS.
2. `npm run lint` (`eslint .`)
   - **Necessidade:** valida regras de estilo, hooks do React e retornos explícitos nas camadas críticas.
3. `npm run format:check` (`prettier --check .`)
   - **Necessidade:** garante formatação padronizada em JSON, TS/TSX e HTML (como `docs/privacy-policy/index.html`).
4. `npx expo-doctor`
   - **Necessidade:** valida o schema de configuração do Expo (`app.json`), consistência de lockfile e compatibilidade das dependências com o Expo SDK.
5. `npm test` (`jest --coverage`)
   - **Necessidade:** executa a suíte de testes unitários e de integração garantindo 100% de cobertura antes de gerar builds ou publicar.

### B. Política de Privacidade no Netlify

O arquivo [netlify.toml](../netlify.toml) já aponta `publish = "docs/privacy-policy"` e o projeto `emdia-privacidade` (`siteId`: `46da7a24-5c34-46b7-8f97-97678fc26971`) já está criado no painel [app.netlify.com/projects/emdia-privacidade](https://app.netlify.com/projects/emdia-privacidade), com URL `https://emdia-privacidade.netlify.app`.

1. **Publicação manual direta (sem vínculo Git):**
   ```bash
   npx netlify-cli deploy --prod --dir=docs/privacy-policy --site 46da7a24-5c34-46b7-8f97-97678fc26971
   ```
   - **Necessidade:** envia apenas a pasta estática `docs/privacy-policy` para produção no Netlify e coloca a página no ar imediatamente (útil se você não quiser conectar o repositório GitHub no Netlify).
2. **Publicação contínua via Git (alternativa no painel):**
   - No painel do projeto `emdia-privacidade`, conecte o repositório `ze-fernando/emdia` na branch `main`.
   - **Necessidade:** sempre que `docs/privacy-policy/index.html` for atualizado na `main`, o Netlify lê o `netlify.toml` e republica automaticamente.

### C. Pipeline EAS (quando decidir subir nas lojas)

1. `npx eas-cli login`
   - **Necessidade:** autentica sua sessão local na conta Expo/EAS que será dona dos builds e credenciais.
2. `npx eas-cli init`
   - **Necessidade:** cria/vincula o projeto no EAS e grava `extra.eas.projectId` em `app.json` (pré-requisito para qualquer `eas build` ou `eas submit`).
3. `npx eas-cli credentials --platform android` e `npx eas-cli credentials --platform ios`
   - **Necessidade:** gera e armazena remotamente nos servidores do EAS a **Upload Keystore** (Android) e o **Distribution Certificate + Provisioning Profile** (iOS), evitando versionar chaves privadas no Git.
4. `npm run eas:build:dev`
   - **Necessidade:** gera o Development Client (APK Android / ad-hoc iOS) para testar módulos nativos (`expo-sqlite`, `expo-local-authentication`, `expo-sharing`) em aparelho físico durante o desenvolvimento.
5. `npm run eas:build:preview`
   - **Necessidade:** gera builds internos de homologação (APK no Android e distribuição interna no iOS) para validar o app compilado fora da loja.
6. `npm run eas:build:prod`
   - Gera o APK assinado para instalação direta e incrementa o `versionCode` remoto do Android.
7. `npm run eas:submit:android`
   - **Necessidade:** envia o `.aab` gerado separadamente para a loja para a faixa `internal` (`draft`) da Google Play Console; exige conta Play Console ativa e chave Service Account JSON informada localmente ou via segredo do EAS.
8. `npm run eas:submit:ios`
   - **Necessidade:** envia o `.ipa` gerado para o **TestFlight** no App Store Connect; exige conta Apple Developer Program ativa e App ID `app.zioncodes.emdia` registrado.
