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

## ZIO-36: Fechamento do cartão na competência da fatura

**Data:** 2026-12-03  
**Status:** Aprovada e implementada

### Contexto

O `closing_day` do cartão era salvo e exibido, mas nunca usado: as parcelas eram agrupadas pelo mês de `installments.due_date`, que era simplesmente a data digitada no lançamento. Num cartão que fecha dia 25 e vence dia 5, uma compra de 28/11 caía na fatura errada.

### Opções Avaliadas

1. **Opção 1 (Escolhida):** em lançamento de cartão com `closing_day`, a data informada é a **data da compra** e o vencimento de cada parcela é calculado a partir dela.
2. **Opção 2:** manter a data informada como vencimento e apenas explicar isso na interface.

### Decisão

- **Data da compra:** com um cartão que tenha `closing_day` selecionado (e lançamento não recorrente), o rótulo da data vira "Data da compra" e o formulário mostra "1ª parcela na fatura que vence em DD/MM" (com o ano quando o vencimento cai em outro ano), calculado ao vivo. A data fica guardada em `transactions.purchase_date` (migração 002), incluída no backup (schema v2; backups v1 são aceitos e ficam com `purchase_date` nulo).
- **Regra do ciclo** (helper puro `computeCardInstallmentDueDates`, em `src/database/cardInstallments.ts`): compra até o `closing_day` (inclusive) fecha no mês da compra; depois dele, no mês seguinte. O vencimento fica no mês do fechamento quando `due_day > closing_day`; caso contrário, no mês seguinte ao fechamento. Dias inexistentes no mês (ex.: 31 em fevereiro) vão para o último dia do mês. A parcela _k_ vence _k−1_ meses depois da primeira. Exemplo (fecha 25, vence 5): compra em 20/11 vence em 05/12; compra em 28/11 vence em 05/01.
- **Agrupamento da fatura:** continua pelo mês de `installments.due_date`; nada mudou nas consultas de fatura.
- **Sem `closing_day` válido, lançamento recorrente ou sem cartão:** a data informada continua sendo o vencimento (comportamento anterior), e a interface informa isso quando um cartão é escolhido. Recorrentes não usam o ciclo porque a data é o dia de vencimento repetido a cada mês.
- **Edição:** alterar valor, data ou parcelas de um lançamento de cartão recalcula só as parcelas em aberto com a configuração atual do cartão (parcelas pagas não mudam). Trocar para um cartão com fechamento passa a tratar a data exibida como data da compra; trocar para um cartão sem fechamento limpa `purchase_date` e mantém os vencimentos. Em lançamentos divididos entre responsáveis, a troca de cartão não recalcula vencimentos.
- **Duplicidade:** a verificação de lançamento duplicado compara o vencimento calculado da 1ª parcela.
- **Formulário:** a escolha da fatura passou para o passo 2 (junto da data), para que o rótulo e o texto auxiliar reajam à escolha do cartão.

### Dados existentes

Lançamentos criados antes desta mudança **não são migrados nem remanejados**: não há como saber se a data antiga era a da compra ou o vencimento. Eles ficam com `purchase_date` nulo, mantêm os vencimentos atuais e só passam a usar o ciclo se a data for alterada na edição ou se o lançamento for movido para outro cartão com fechamento.

### Consequências

- Alterar o `closing_day` ou o `due_day` de um cartão não remaneja lançamentos já criados; as parcelas em aberto são recalculadas apenas na próxima edição de valor, data ou parcelas do lançamento.
- O contrato de sincronização (`docs/postgres-sync-contract.md`) ganha a coluna opcional `transactions.purchase_date`.

## ZIO-38: Padronizar `paid_at` como data local

**Data:** 2026-12-03  
**Status:** Aprovada e implementada

### Contexto

`purchasePayments.ts` e o fallback sem parâmetro de `resolvePaidAt` em `installments.ts` e `invoices.ts` gravavam `paid_at` com `nowIsoUtc()`, enquanto os modais de pagamento enviavam `toLocalDateKey`. Um pagamento registrado às 22h de 30/11 em UTC-3 ficava salvo com data UTC de 01/12.

### Decisão

- **Formato único (`YYYY-MM-DD` local):** `installments.paid_at` passa a ser sempre uma date key local `YYYY-MM-DD`, gerada por `toLocalDateKey` e centralizada no helper `resolvePaidAt` (`src/database/dates.ts`), usado em todos os caminhos de pagamento (parcela, fatura, compra e recorrência). `created_at`, `updated_at` e `deleted_at` continuam em ISO-8601 UTC (`nowIsoUtc()`).
- **Migração `004_paid_at_local_date`:** registros existentes em `installments` com `paid_at` em formato de timestamp ISO (contendo `"T"`) são convertidos em JavaScript para a date key local **usando o fuso horário atual do aparelho no momento da migração**; valores que já estão em `YYYY-MM-DD` ou `NULL` permanecem inalterados.
- **Backup e restauração:** o passo `v4` em `BACKUP_SCHEMA_MIGRATIONS` e a inserção em `restoreDatabaseBackup` normalizam `paid_at` com a mesma função (`normalizePaidAtToLocalDate`), convertendo timestamps de backups antigos para a date key local no fuso do aparelho no momento da restauração.
- **Contrato de sincronização:** `installments.paid_at` em `docs/postgres-sync-contract.md` passa a ser documentado como `DATE` (`TEXT` `AAAA-MM-DD` no SQLite).

## ZIO-39: Realizado em regime de caixa pela data do pagamento e registro de pagamentos parciais

**Data:** 2026-12-03  
**Status:** Aprovada e implementada

### Contexto

`src/database/repositories/summary.ts` calculava `paidIncomeTotal`, `paidExpenseTotal` e `realizedCashFlow` somando `installments.paid_amount` das parcelas filtradas por `due_date`. Assim, pagar em março uma conta vencida em janeiro alterava o realizado de janeiro. Além disso, pagamentos parciais apenas acumulavam em `installments.paid_amount`, sem registrar a data nem o valor de cada pagamento individual.

### Decisão

- **Regime de caixa no realizado:** o "Realizado"/"Pago" de um mês (`paidIncomeTotal`, `paidExpenseTotal` e `realizedCashFlow` em `summary.ts`, além de `monthPaid`/`paidAmount` em `invoices.ts`) passa a ser a soma de `installment_payments.amount` cujo `paid_at` (date key local `YYYY-MM-DD`, conforme ZIO-38) pertence àquele mês (`substr(paid_at, 1, 7)`).
- **Pendências e listas por vencimento:** "Falta pagar" (`toPayAmount`), "Vencidas" (`overdueCount` e `overdueAmount`), totais previstos (`incomeTotal` e `expenseTotal`), listas de contas e faturas pendentes continuam filtrando por `installments.due_date`.
- **Exemplo:** uma conta de R$ 100,00 com vencimento em janeiro (`2026-01-10`) paga integralmente em março (`2026-03-05`) soma R$ 100,00 no realizado de março (`2026-03`), não altera o realizado de janeiro (`2026-01`) e deixa de constar como pendente/em atraso em janeiro. Pagamentos parciais em meses diferentes (ex.: R$ 40,00 em fevereiro e R$ 60,00 em março) geram dois registros individuais em `installment_payments` e são contabilizados no realizado de cada respectivo mês.
- **Meta de gastos e orçamentos por categoria:** o gasto mensal exibido nos orçamentos por categoria (`categoryBudgets.spentAmount` em `summary.ts`) e na meta de gastos (`HomeGoal`, via `totals.expenseTotal`) já era calculado pelo vencimento/competência (`due_date`, incluindo parcelas recorrentes projetadas), não pelo realizado (`paidExpenseTotal`). Essa escolha foi mantida para que o orçamento e a meta reflitam os compromissos assumidos no mês de competência.
- **Tabela `installment_payments` e cache derivado (migração 005):** cada pagamento (total, parcial, de fatura, de grupo ou quitação de saldo de compra) insere um registro em `installment_payments`; estornos aplicam soft delete (`deleted_at`) nos registros correspondentes. As colunas `installments.paid_amount`, `installments.status` e `installments.paid_at` são mantidas como cache derivado dos pagamentos ativos, recalculado na mesma transação por um único helper do repositório (`recordInstallmentPaymentInTxn` / `voidInstallmentPaymentsInTxn` / `syncInstallmentPaymentCacheInTxn`).
- **Migração de dados e backup v5:** na migração `005_installment_payments` e no passo `v5` de `BACKUP_SCHEMA_MIGRATIONS`, cada parcela com `paid_amount > 0` gera 1 registro com `amount = paid_amount` e `paid_at = installments.paid_at` (ou `due_date` se nulo).
- **UI de parcelas parcialmente pagas:** nos locais já existentes de detalhe/ações do lançamento (`PurchaseDetailScreen` e `TransactionActionsModal`), parcelas parcialmente pagas exibem a lista de pagamentos registrados (data e valor).

## ZIO-40: "Falta pagar" mensal e atrasos de meses anteriores separados

**Data:** 2026-12-03  
**Status:** Aprovada e implementada

### Contexto

`src/database/repositories/summary.ts` calculava `overdueCount` e `overdueAmount` globalmente para qualquer parcela `EXPENSE`/`PENDING` com `due_date < todayKey`, somando esse total ao `toPayAmount` do mês selecionado. Ao consultar maio, entravam dívidas vencidas de janeiro; ao consultar um mês passado, entravam vencidas de meses posteriores, causando divergência entre "Falta pagar" e a lista "Para pagar" e falso contexto histórico.

### Decisão

- **"Falta pagar" estritamente mensal:** `toPayAmount` (`summary.ts`) passa a somar apenas o saldo pendente (`amount - paidAmount`) das despesas (`EXPENSE` / `PENDING`) com `due_date` dentro do mês selecionado, incluindo as parcelas vencidas desse mesmo mês e as recorrências projetadas. `overdueCount` e `overdueAmount` de `MonthlySummary` também contabilizam exclusivamente as parcelas reais vencidas (`!isProjected && isOverdue`) do mês selecionado.
- **Atrasos de meses anteriores separados e restritos ao mês corrente:** `MonthlySummary` ganha `previousMonthsOverdueCount` e `previousMonthsOverdueAmount`, calculados via `getOverdueSummary` com cutoff exclusivo `substr(i.due_date, 1, 10) < "{mês}-01"` (respeitando `EXPENSE`, `PENDING`, soft deletes e filtros de responsável/categoria) apenas quando `month === toMonthKey(referenceDate)`. Em meses passados e futuros, ambos são sempre zero.
- **Consulta histórica:** meses passados continuam exibindo o estado atual das parcelas do mês (não uma fotografia da época), sem absorver dívidas de outros meses. O regime de caixa do realizado (ZIO-39) permanece inalterado.
- **Apresentação na Início:**
  - `HomeBalance`: logo abaixo da pílula mensal, exibe o bloco de alerta `"Atrasado de meses anteriores"` somente quando `previousMonthsOverdueCount > 0`. Quando o mês corrente está quitado mas há atraso anterior, a pílula troca `"Tudo pago"` por `"Nenhuma pendência em {mês}"` em apresentação neutra; meses vazios mantêm `"Nenhum lançamento em {mês}"` sem sinal de sucesso.
  - `HomeScreen`: o headline do mês corrente soma `overdueCount + previousMonthsOverdueCount`; nos meses não correntes, o texto delimita o atraso ou a ausência dele ao próprio mês (`"Nenhuma conta atrasada em {mês}"`, `"1 conta atrasada em {mês}"`, `"N contas atrasadas em {mês}"`), evitando o `"você está em dia"` global.
  - `HomeBills`: continua exclusivamente mensal e exibe ícone neutro no estado vazio quando `previousMonthsOverdueCount > 0`.
  - Gráficos (`HomeExpenses`), orçamentos (`HomeBudgets`) e lista `bills` permanecem estritamente mensais.

## ZIO-41: Meta mensal global condicionada aos filtros da Início

**Data:** 2026-12-03  
**Status:** Aprovada e implementada

### Contexto

`HomeGoal` (`src/modules/home/components/HomeGoalBudgets.tsx`) compara `summary.goalAmount` (meta global do mês) com `summary.totals.expenseTotal`, que é filtrado por categoria e por responsável. `HomeScreen.tsx` ocultava `HomeGoal` quando `categoryId !== null` sem explicar o motivo e continuava exibindo o cartão quando apenas o filtro de responsável (ZIO-35) estava ativo, comparando a meta global da casa com os gastos de um único responsável.

### Decisão

- **Meta mensal estritamente global:** `HomeGoal` só é exibido no bloco `primary` de `HomeScreen.tsx` quando nenhum filtro que reduza o total mensal está ativo (`categoria = Todas` **e** `responsável = Todos`).
- **Aviso explícito quando filtrada:** com qualquer filtro de categoria ativo (inclusive `"Sem categoria"`) ou com responsável diferente de `Todos` (ou ambos), `HomeScreen.tsx` substitui `HomeGoal` por um aviso informativo (`testID="home-goal-filter-notice"`, `accessible`, `accessibilityRole="text"`), sem ação interativa, sem valor financeiro e sem anúncio de alerta, inclusive quando não há meta definida ou quando o recorte filtrado não tem despesas:
  - Apenas categoria: `"Meta de gastos oculta enquanto o filtro de categoria está ativo. Selecione Todas para acompanhar a meta mensal."`
  - Apenas responsável: `"Meta de gastos oculta enquanto o filtro de responsável está ativo. Selecione Todos para acompanhar a meta mensal."`
  - Ambos: `"Meta de gastos oculta enquanto há filtros ativos. Selecione Todas as categorias e Todos os responsáveis para acompanhar a meta mensal."`
- **Cálculo preservado:** o cálculo da meta e dos gastos continua inalterado por competência/vencimento (`due_date`), incluindo recorrências projetadas (`totals.expenseTotal`, sem usar `paidExpenseTotal`). `HomeGoalBudgets`, `HomeBudgets` (orçamentos por categoria), `MonthlySummary`, consultas, cache, schema e backup não mudam.
