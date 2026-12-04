# Runbook de Release EAS e Lojas — Em Dia v2.0.0

O app é somente Android. O perfil de produção gera um APK assinado para instalação direta e publicação no GitHub Releases. Este guia também documenta a etapa opcional de distribuição pela Google Play.

---

## 1. Pré-requisitos

1. Conta Expo/EAS com acesso ao projeto (`app.zioncodes.emdia`).
2. Para distribuição pela Google Play, conta **Google Play Console** (com o app criado para o package `app.zioncodes.emdia`).
3. Para publicação na loja, política de privacidade publicada em URL HTTPS pública a partir de [docs/privacy-policy/index.html](./privacy-policy/index.html) e preenchida na Play Console.
4. Para publicar no GitHub Releases, o [GitHub CLI](https://cli.github.com/) (`gh`) autenticado com permissão de escrita no repositório.
5. Sessão autenticada no EAS CLI:
   ```bash
   npx eas-cli login
   ```
6. Caso `extra.eas.projectId` ainda não esteja vinculado em `app.json`, vincular o projeto uma única vez:
   ```bash
   npx eas-cli init
   ```

---

## 2. Credenciais e Assinatura (Android)

Todas as credenciais de assinatura devem ser gerenciadas remotamente pelo EAS. **Nunca** versione arquivos `.jks`, `.keystore` ou `google-play-service-account.json` no repositório (todos já estão listados no `.gitignore`).

- O EAS gera e armazena o **Upload Keystore** automaticamente no primeiro build `production`, ou você pode configurar previamente via:
  ```bash
  npx eas-cli credentials --platform android
  ```
- Para submissão automatizada na Play Console via `eas submit`, configure uma **Service Account JSON** do Google Cloud com permissão de lançamento no Play Console e informe o caminho apenas localmente ou via segredo do EAS (`GOOGLE_SERVICES_ACCOUNT_JSON` / prompt interativo do `eas submit`), sem gravar no Git.
- O versionamento automático está configurado em `eas.json` com `"appVersionSource": "remote"` e `"autoIncrement": true` no perfil `production` (incrementando o `versionCode` a cada build de produção).

---

## 3. Perfis de Build (`eas.json`)

| Perfil | Finalidade | Formato |
| --- | --- | --- |
| `development` | Dev Client para testes locais em dispositivo físico | APK |
| `preview` | Homologação interna rápida | APK |
| `production` | Instalação direta no Android | APK assinado |

---

## 4. Geração dos Builds de Produção

Abra os PRs de tarefa para `develop`. Para uma release, abra um PR da `develop` do próprio repositório para `main`. O repositório não tem workflows de CI: depois do merge, rode as verificações abaixo e dispare o build manualmente com `npm run eas:build:prod`.

O projeto configurado em `app.json` é `@ze_fernando/emdia`. O build exige que a keystore de upload do Android já esteja configurada no EAS.

Antes de disparar os builds, valide a qualidade local:

```bash
npm run typecheck && npm run lint && npm run format:check && npm test
```

Gere o APK de produção:

```bash
npm run eas:build:prod
```

Quando o EAS indicar que o build terminou, abra o link do build no dispositivo Android, baixe o arquivo `.apk` e abra-o para instalar. Se o Android solicitar, permita a instalação pelo aplicativo que abriu o arquivo.

---

## 5. Publicar no GitHub Releases

1. Abra e faça o merge do PR `develop` → `main`.
2. Crie a tag `vX.Y.Z` em `main`:
   ```bash
   git checkout main
   git pull --ff-only
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```
3. Gere o build de produção a partir de `main`:
   ```bash
   npm run eas:build:prod
   ```
4. Baixe o APK pelo link do build exibido pelo EAS (ou pelo painel do Expo).
5. Crie a release anexando o APK:
   ```bash
   gh release create vX.Y.Z <arquivo>.apk --title "Em Dia vX.Y.Z" --notes-file <notas>.md
   ```

---

## 6. Distribuição pela Google Play (opcional)

O perfil `production` gera APK, que a Play Store não aceita para publicação. Para enviar à Google Play é preciso um perfil de build dedicado com `android.buildType` definido como `app-bundle`, que gera um Android App Bundle (`.aab`).

### Teste Interno (`internal`)
O perfil `submit.production.android` em `eas.json` já aponta para `"track": "internal"` e `"releaseStatus": "draft"`. Depois de gerar o `.aab` com o perfil `app-bundle`, envie-o:

```bash
npm run eas:submit:android
```

1. No Google Play Console, acesse **Teste > Teste interno**.
2. Revise o rascunho criado, adicione os testadores internos e publique apenas para a faixa interna.
3. Valide instalação, SQLite, biometria, backup/restauração e telas principais em aparelho físico.

### Promoção para Produção Pública
Somente após aprovação nos testes internos:
1. Confirme que os metadados em [docs/store/store-listing-pt-br.md](./store/store-listing-pt-br.md), screenshots, Feature Graphic (1024×500) e URL da Política de Privacidade estão completos.
2. No Google Play Console, promova a versão validada de **Teste interno** para **Produção**.

---

## 7. Passo a passo dos comandos e necessidade de cada um

Esta seção resume todos os comandos do fluxo de qualidade, publicação da política de privacidade e pipeline EAS (mantido apenas no Git até o momento em que você decidir publicar).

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

### C. Pipeline EAS

1. `npx eas-cli login`
   - **Necessidade:** autentica sua sessão local na conta Expo/EAS que será dona dos builds e credenciais.
2. `npx eas-cli init`
   - **Necessidade:** cria/vincula o projeto no EAS e grava `extra.eas.projectId` em `app.json` (pré-requisito para qualquer `eas build` ou `eas submit`).
3. `npx eas-cli credentials --platform android`
   - **Necessidade:** gera e armazena remotamente nos servidores do EAS a **Upload Keystore**, evitando versionar chaves privadas no Git.
4. `npm run eas:build:dev`
   - **Necessidade:** gera o Development Client (APK) para testar módulos nativos (`expo-sqlite`, `expo-local-authentication`, `expo-sharing`) em aparelho físico durante o desenvolvimento.
5. `npm run eas:build:preview`
   - **Necessidade:** gera builds internos de homologação (APK) para validar o app compilado fora da loja.
6. `npm run eas:build:prod`
   - Gera o APK assinado para instalação direta e incrementa o `versionCode` remoto do Android.
7. `npm run eas:submit:android`
   - **Necessidade:** envia à faixa `internal` (`draft`) da Google Play Console o `.aab` gerado com um perfil `app-bundle`. O perfil `production` atual gera APK, que não pode ser enviado à Play Store; exige conta Play Console ativa e chave Service Account JSON informada localmente ou via segredo do EAS.
