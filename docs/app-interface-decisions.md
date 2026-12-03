# Decisões de Interface e Arquitetura — Em Dia

## ZIO-31: Estratégia de Backup Local

**Data:** 2026-12-03  
**Status:** Aprovada e implementada (Opção 1)

### Contexto

O aplicativo possuía infraestrutura completa de exportação, validação e restauração de backup local (`src/database/backup.ts` e `src/shared/backupFiles.ts`), porém os controles de interface haviam sido removidos de `SettingsScreen.tsx` e o backup automático em nuvem do Android permanecia desativado (`allowBackup: false` em `app.json`).

### Opções Avaliadas

1. **Opção 1 (Escolhida):** Reativar a seção **Backup** em **Configurações** com exportação e restauração manuais via arquivo JSON, protegidas por reautenticação biométrica obrigatória antes de cada operação, suporte a migração de payloads de schemas anteriores, limites explícitos de tamanho para campos textuais e manutenção de `allowBackup: false` no Android.
2. **Opção 2:** Manter o aplicativo sem UI de backup local e remover a infraestrutura órfã.
3. **Opção 3:** Reabilitar backup automático em nuvem do sistema operacional (`allowBackup: true`).

### Decisão

Adotar a **Opção 1**:

- **Reautenticação biométrica obrigatória:** tanto exportar quanto restaurar chamam `authenticateWithBiometrics` antes de acessar ou substituir dados. Se o usuário cancelar (`cancelled`), a operação é abortada sem erro; se a biometria/senha do dispositivo estiver indisponível (`unavailable`) ou falhar (`error`), a operação é bloqueada com mensagem clara na interface.
- **`allowBackup: false` mantido em `app.json`:** o backup automático em nuvem do Android permanece desativado porque o backup do Em Dia é estritamente manual via arquivo sob controle do usuário, evitando cópias automáticas não autorizadas de dados financeiros locais.
- **Migração de schema no restore:** `parseAndValidateBackup` e `restoreDatabaseBackup` aceitam `schemaVersion` menor ou igual à versão atual das `MIGRATIONS` (`1 <= schemaVersion <= currentVersion`), migrando o payload sequencialmente até a versão atual por meio de `migrateBackupPayload`. Versões maiores que a suportada pelo aplicativo continuam sendo rejeitadas com `VALIDATION_ERROR` e mensagem clara.
- **Limites de campos textuais:** `MAX_BACKUP_NAME_LENGTH = 120` e `MAX_BACKUP_NOTES_LENGTH = 2000` são aplicados na validação de entrada (`parseAndValidateBackup`), rejeitando valores excedentes com `VALIDATION_ERROR` em português, mantendo compatibilidade com dados já existentes na exportação.
- **Segurança na restauração:** antes de sobrescrever o banco, a interface exibe o resumo do arquivo (`summarizeBackup`), exige confirmação destrutiva explícita, cria um *safety backup* local (`createSafetyBackupFile`, com retenção de até 3 arquivos) e, após restaurar em transação exclusiva, invalida o cache do React Query e atualiza o perfil local (`refreshProfile`).

### Consequências

- Usuários conseguem migrar de aparelho ou recuperar dados localmente sem depender de servidores externos.
- A política de privacidade e a ficha das lojas permanecem consistentes com o comportamento real do aplicativo.
- Novas migrações de banco em `src/database/migrations` deverão registrar, quando adicionarem ou alterarem colunas obrigatórias, o respectivo passo de migração em `BACKUP_SCHEMA_MIGRATIONS` (`src/database/backup.ts`).
