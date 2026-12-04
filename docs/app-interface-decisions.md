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

## ZIO-42: Limite do cartão (saldo total vs. fatura) e tratamento de estorno

**Data:** 2026-12-03  
**Status:** Aprovada e implementada

### Contexto

`src/database/repositories/invoices.ts` já calculava `used_cents` somando o saldo pendente de todas as parcelas `EXPENSE` / `PENDING` ativas do cartão, enquanto `month_total_cents`, `month_paid_cents`, `month_pending_cents`, `getInvoiceMonthSummary` e `payInvoice` ainda não filtravam por `t.type = 'EXPENSE'`. Além disso, `getLimitUsagePercent` limitava o percentual a `100%` e tratava limite zero como `100%`/`0%`, e `InvoicesScreen.tsx` não explicava a diferença entre o limite usado global e a fatura do mês nem ocultava todos os indicadores quando o limite era zero ou o modo privado estava ativo.

### Decisão

- **Regra do limite usado (`usedLimit`):** o limite usado é o saldo atual (`SUM(i.amount - i.paid_amount)`) de **todas** as despesas (`EXPENSE`) parceladas reais e ativas (`PENDING`, sem soft delete) vinculadas ao cartão (vencidas, atuais e futuras), independentemente do mês consultado na tela.
- **Pagamentos e estornos de pagamento:** qualquer pagamento confirmado (total, parcial, de parcela isolada, antecipado de parcela futura ou quitação de fatura) libera imediatamente o valor pago do limite usado. Estornar um pagamento (soft delete em `installment_payments` com recálculo do cache em `installments`) desfaz a liberação e aumenta `usedLimit` no valor revertido.
- **Receitas (`INCOME`) vinculadas ao cartão:** uma receita vinculada ao cartão — mesmo chamada `"Estorno"` — não representa crédito da operadora. Ela **não** abate o limite usado, **não** entra nos totais, pendências, pagos ou lista de lançamentos da fatura (`INVOICE_SELECT_FROM` e `getInvoiceMonthSummary`) e **não** é quitada por `payInvoice`. Receitas existentes não são apagadas nem reclassificadas; permanecem disponíveis em **Lançamentos**. Crédito/estorno da operadora será tratado em tarefa dedicada futura.
- **Meses passados e recorrências projetadas:** consultar um mês passado exibe o estado atual do limite e das parcelas, não uma fotografia histórica. Recorrências projetadas sem parcela persistida em `installments` não comprometem o limite.
- **Limite zero (não configurado):** cartão com `limitAmount <= 0` é tratado como limite não configurado — `getLimitUsagePercent` retorna `null`; a tela exibe `"Limite não informado"` no limite total, mantém o valor usado e mostra `"Disponível não calculado"` no lugar do disponível, sem percentual, sem barra de progresso e sem alerta de limite excedido.
- **Percentual real e barra limitada:** `getLimitUsagePercent` retorna o percentual arredondado real (podendo passar de `100%`, ou `null` quando `limitAmount <= 0`). A largura visual da barra e `accessibilityValue.now` ficam limitados ao intervalo `[0, 100]` (`min(100, max(0, percentual ?? 0))`), enquanto o texto (`"{percentual}% do limite utilizado"`), o alerta (`"Limite excedido em {valor}"`) e os rótulos acessíveis (`accessibilityLabel`) informam o percentual real e o excesso.
- **Privacidade:** com o modo privado ativo, barra, percentual, alerta de excesso e valores monetários (inclusive nos rótulos acessíveis) são ocultados, mantendo apenas os textos explicativos estáticos na tela de faturas.

### Exemplos

1. **Compra parcelada com receita vinculada:** cartão com limite de R$ 500,00, compra de R$ 600,00 em 3x (R$ 200,00 em maio, junho e julho) e uma receita `"Estorno"` de R$ 50,00 em maio. Em qualquer mês consultado, `usedLimit = 600`, `availableLimit = -100`, `usagePercent = 120%` (barra em 100%, texto `"120% do limite utilizado"` e `"Limite excedido em R$ 100,00"`), e a fatura de maio soma apenas R$ 200,00 (a receita de R$ 50,00 fica fora da fatura).
2. **Pagamento antecipado e estorno:** pagando R$ 50,00 de uma parcela futura (julho), o limite usado cai imediatamente para R$ 550,00 (`availableLimit = -50`) em todos os meses, e o pagamento de maio não inclui o valor pago em julho se pago em outro mês (regime de caixa em `monthPaid` pelo mês de `paid_at`). Ao estornar o pagamento de R$ 50,00, `usedLimit` volta a R$ 600,00 (`availableLimit = -100`).
3. **Cartão com limite zero:** limite R$ 0,00 e compra pendente de R$ 100,00 exibe `"Limite não informado"`, usado `R$ 100,00` e `"Disponível não calculado"`, sem barra, sem percentual e sem alerta de excedido.

### Consequências

- Consultas de fatura (`INVOICE_SELECT_FROM`, `getInvoiceMonthSummary`) e `payInvoice` passam a filtrar explicitamente por `t.type = 'EXPENSE'`, mantendo `schemaVersion = 5`, contratos públicos (`Invoice`, `PayInvoiceInput`) e backup inalterados.
- `TransactionsScreen` e `PurchaseDetailScreen` mantêm a invalidação global de `["invoices"]` e `["invoice-summary"]` após criar, editar, pagar, estornar ou excluir lançamentos, garantindo atualização do limite em todos os meses.

## ZIO-43: Bloqueio de troca de tipo na edição com pagamentos ou fatura

**Data:** 2026-12-03  
**Status:** Aprovada e implementada

### Contexto

`updateTransaction` (`src/database/repositories/transactions.ts`) permitia alterar `transactions.type` entre `EXPENSE` e `INCOME` mesmo quando o lançamento já possuía parcelas pagas ou parcialmente pagas, ou vínculo com fatura. Como `getMonthlySummary` (`src/database/repositories/summary.ts`) classifica o realizado pelo tipo atual da transação (`t.type`) somando `installment_payments`, trocar o tipo reescrevia silenciosamente o histórico financeiro e deixava receitas ligadas a faturas ou despesas fora da coerência esperada.

### Opções Avaliadas

1. **Opção 1 (Escolhida):** bloquear no repositório (`updateTransaction`) qualquer troca real de `type` (`nextType !== existing.type`) quando houver qualquer pagamento ativo em qualquer parcela do lançamento ou vínculo com fatura no estado atual ou no proposto (`existing.invoice_id !== null || nextInvoiceId !== null`), mantendo o seletor disponível na interface com orientação explícita na edição.
2. **Opção 2:** bloquear apenas no formulário desabilitando os botões de tipo na edição.
3. **Opção 3:** permitir a troca e estornar/desvincular automaticamente no mesmo salvamento.

### Decisão

- **Validação atômica no repositório (`updateTransaction`):** logo após carregar `installmentRows` e antes de qualquer escrita na transação exclusiva, somente quando `nextType !== existing.type`:
  1. Verifica primeiro pagamentos em qualquer parcela ativa (`status = 'PAID'` ou `paid_amount > 0`) ou via `EXISTS` parametrizado em `installment_payments` unido a `installments` (ambos com `deleted_at IS NULL` para `existing.id`), respeitando o ledger da ZIO-39. Pagamentos estornados não bloqueiam. Em caso positivo, lança `DatabaseError("CONFLICT", "Estorne todos os pagamentos deste lançamento antes de alterar o tipo.")`.
  2. Verifica em seguida vínculo com fatura (`existing.invoice_id !== null || nextInvoiceId !== null`), cobrindo fatura atual (inclusive arquivada), proposta no mesmo salvamento ou tentativa de remoção simultânea da fatura junto com a troca de tipo. Em caso positivo, lança `DatabaseError("CONFLICT", "Não é possível alterar o tipo de um lançamento vinculado a uma fatura. Salve a desvinculação antes de alterar o tipo.")`.
- **Abrangência:** vale nas duas direções (`EXPENSE` ↔ `INCOME`), para lançamentos simples, parcelados (qualquer parcela), divididos e recorrentes (sem depender de `recurrenceScope`), enquanto edições com `type` igual ao atual ou omitido seguem sem restrição.
- **Interface (`TransactionFormModal.tsx`):** mantém os botões `Saída` e `Entrada` habilitados e com estado `selected`, exibe apenas na edição o texto auxiliar `"Para alterar o tipo, estorne todos os pagamentos e salve a desvinculação da fatura antes."` (`testID="tx-form-type-edit-hint"`, `accessibilityRole="text"`) e reutiliza o tratamento de erro existente (`tx-form-error`, `accessibilityRole="alert"`, `accessibilityLiveRegion="polite"`), preservando o modal aberto e os campos preenchidos em caso de conflito.
- **Sem mudança estrutural:** schema, migrações, backup, `schemaVersion` (`5`), assinaturas públicas, hooks, invalidação de cache e receitas legadas ligadas a cartão (ZIO-42) permanecem inalterados.

### Consequências

- Trocas legítimas de tipo em lançamentos sem pagamentos ativos e sem fatura continuam funcionando diretamente nas duas direções.
- Para alterar o tipo de um lançamento pago ou vinculado a cartão, o usuário precisa primeiro estornar os pagamentos e/ou salvar a desvinculação da fatura antes de realizar a troca de tipo.

## ZIO-44 / ZIO-73: Overrides por ocorrência em recorrentes, `template_amount` e reativação

**Data:** 2026-12-03  
**Status:** Aprovada e implementada

### Contexto

1. **ZIO-44:** editar nome, categoria ou responsável de um lançamento recorrente sobrescrevia diretamente `transactions`, reescrevendo todo o histórico (inclusive ocorrências passadas e pagas), enquanto o seletor de escopo (`"Só esta"`, `"Esta e as próximas"`, `"Todas"`) era aplicado apenas a valor e data. Além disso, encerrar uma recorrência gravava `active = 0` sem oferecer reativação na interface ou no repositório.
2. **ZIO-73:** as projeções futuras (`listTransactions` e `getRecurringExpensesOverview`) e a geração de novas parcelas (`ensureRecurringInstallmentsInTransaction` e `advanceRecurringInstallment`) liam o valor da última parcela materializada. Editar com `"Só esta"` a última parcela gerada vazava esse valor pontual para todos os meses seguintes.

### Decisão

- **Modelo de dados (migração `006_recurrence_overrides_and_template`, schema v6):**
  - `installments` recebe `override_name` (`TEXT`), `override_category_id` (`TEXT REFERENCES categories(id) ON DELETE SET NULL`), `override_category_set` (`INTEGER NOT NULL DEFAULT 0 CHECK (IN (0, 1))`, permitindo representar "Sem categoria" explícito em uma ocorrência mesmo quando `override_category_id` é `NULL`) e `override_owner_id` (`TEXT REFERENCES owners(id) ON DELETE RESTRICT`).
  - `transactions` recebe `template_amount` (`INTEGER`, nulo para não recorrentes), preenchido na migração com o valor da última parcela materializada ativa de cada recorrente (com fallback para `transactions.amount`).
  - O backup (v6) exporta e restaura as novas colunas e migra payloads anteriores derivando `template_amount` da última parcela ativa de cada recorrente e inicializando overrides nulos.
- **Regras de edição em transação SQL exclusiva (`updateTransaction`):**
  - O escopo (`recurrenceScope`) é obrigatório em recorrentes sempre que qualquer um dos campos `name`, `categoryId`, `ownerId`, `amount` ou `dueDate` muda. Ocorrências pagas ou parcialmente pagas nunca são alteradas.
  - `"Só esta"` (ocorrência `N`): grava `override_*` e/ou altera `amount`/`due_date` apenas na parcela `N` (se em aberto); não altera `transactions` nem `template_amount`.
  - `"Esta e as próximas"` (a partir de `N`): preserva os valores antigos via `override_*` nas ocorrências materializadas `< N` e nas pagas/parciais `>= N` que ainda não tenham override daquele campo; atualiza a base em `transactions` (`name`, `category_id`, `owner_id`, `amount`, `template_amount`), limpa `override_*` nas ocorrências `>= N` não pagas e aplica novos valor/data nelas.
  - `"Todas"`: preserva os valores antigos via `override_*` nas ocorrências pagas/parciais que ainda não tenham override daquele campo; atualiza a base e `template_amount`, limpa `override_*` nas não pagas e aplica novos valor/data nelas.
  - Ocorrência projetada (não materializada): bloqueada na interface com `"Ocorrência futura ainda não gerada: edite uma ocorrência já gerada"`, mantendo o bloqueio de edição da ZIO-34.
- **Leituras centralizadas (`src/database/effectiveOccurrence.ts`):**
  - Valores efetivos (`COALESCE(override_name, transactions.name)`, `CASE WHEN override_category_set = 1 THEN override_category_id ELSE transactions.category_id END`, `COALESCE(override_owner_id, transactions.owner_id)`) aplicados em listagem real, detalhe/parcelas, `recurringExpenses`, `summary` (previsto, realizado em caixa, pendentes, atrasados, gastos por categoria, filtros de categoria e responsável), `invoices` e `owners` (extrato e trava de exclusão).
  - Projeções (`listTransactions`, `getRecurringExpensesOverview`) e geração (`ensureRecurringInstallmentsInTransaction`, `advanceRecurringInstallment`) usam os metadados da base e `transactions.template_amount`.
- **Reativação (`reactivateRecurrence`):**
  - Exige recorrência inativa (`recurrence = 1`, `active = 0`), grava `active = 1` e chama `ensureRecurringInstallmentsInTransaction` na mesma transação exclusiva, gerando da última parcela até o mês atual sem duplicar números nem apagar o histórico. Em `TransactionActionsModal`, recorrentes inativas exibem `"Reativar recorrência"` (`testID="action-reactivate-recurrence-button"`).
- **Formulário (`TransactionFormModal.tsx`):**
  - Envia apenas os campos realmente alterados na edição, passa a enviar `recurrenceScope` também quando apenas metadados mudam e exibe `"Ocorrências pagas ou parcialmente pagas serão mantidas."` quando há ocorrências pagas ou parcialmente pagas.

### Consequências

- Alterações pontuais (`"Só esta"`) em nome, categoria, responsável, valor ou data ficam isoladas na ocorrência escolhida e não afetam histórico nem meses futuros projetados.
- Recorrências encerradas mantêm suas ocorrências materializadas e podem voltar a gerar parcelas futuras ao serem reativadas.

## ZIO-45: Unificação da remoção de meta mensal e orçamento por categoria

**Data:** 2026-12-03  
**Status:** Aprovada e implementada

### Contexto

`removeGoalFromMonth` (`src/database/repositories/goals.ts`) já interrompia a meta no mês escolhido (gravando `0` quando havia valor efetivo anterior ou aplicando soft delete na linha do mês quando não havia) e aplicava soft delete em todos os registros futuros (`since > mês`), fazendo com que a meta deixasse de valer do mês em diante. Já `removeCategoryBudget` (`src/database/repositories/categories.ts`) apenas gravava `0` (ou apagava a linha) no mês via `writeBudget`, mantendo orçamentos já agendados para meses posteriores (`month > mês`) que voltavam a vigorar depois. Além disso, a interface ainda não oferecia remoção da meta em `HomeGoal` (`src/modules/home/components/HomeGoalBudgets.tsx`) nem confirmação explícita antes de remover meta ou orçamento de categoria.

### Decisão

- **Semântica única ("deixar de ter a partir deste mês"):** para meta mensal e orçamento por categoria, remover a partir de `mês` deixa o mês escolhido e todos os seguintes sem valor:
  - Se havia valor efetivo positivo antes do mês (`since < mês` / `month < mês` com `amount > 0`), grava `0` no mês para interromper a herança;
  - Se não havia valor efetivo anterior (sem registro anterior ou último registro anterior igual a `0`), aplica soft delete na linha do próprio mês em vez de gravar `0`;
  - Aplica soft delete em todos os registros ativos futuros (`since > mês` em `goals`; `month > mês` para a categoria em `category_budgets`);
  - Meses anteriores (`< mês`) permanecem inalterados;
  - Definir um novo valor em um mês futuro após a remoção volta a valer normalmente a partir daquele mês futuro.
- **Repositório (`categories.ts`):** `removeCategoryBudget` e `updateCategory` (quando `budget === null`) compartilham `removeCategoryBudgetInTxn` dentro de transação SQL exclusiva, mantendo schema e backup inalterados.
- **Confirmação na interface:**
  - `HomeGoal` (`src/modules/home/components/HomeGoalBudgets.tsx`): quando há meta definida no mês, exibe a ação `"Remover meta"` com confirmação explícita `"Remover a meta a partir de {mês por extenso}? Os meses seguintes também ficarão sem meta. Meses anteriores não mudam."` e botões `"Cancelar"` e `"Remover"` (destrutivo), chamando `removeGoalFromMonth` e invalidando `["monthly-summary"]`.
  - `CategoriesScreen` (`src/modules/categories/screens/CategoriesScreen.tsx`): na edição de categoria com orçamento ativo, tanto a ação `"Remover orçamento"` quanto salvar com o campo de orçamento em branco exigem confirmação explícita `"Remover o orçamento de {categoria} a partir de {mês}? Os meses seguintes também ficarão sem orçamento. Meses anteriores não mudam."` com botões `"Cancelar"` e `"Remover"` (destrutivo), invalidando as queries de categorias, resumo mensal, lançamentos e faturas. Editar uma categoria sem orçamento mantendo o campo em branco não altera registros de orçamento.

### Consequências

- Meta mensal e orçamentos por categoria passam a ter exatamente a mesma regra de vigência e remoção a partir do mês escolhido.
- O usuário é informado antes de confirmar que meses futuros agendados também ficarão sem meta ou orçamento e que meses anteriores não mudam.

## ZIO-53: Criptografia do banco e backup exportado com senha

**Data:** 2026-12-03  
**Status:** Aprovada e implementada

### Contexto

O SQLite era aberto sem criptografia (`src/database/client.ts`) e o arquivo podia entrar em backups do sistema. Os backups JSON exportados (ZIO-31) saíam em texto puro. No Android, `allowBackup: false` já estava configurado.

### Decisão

- **Banco criptografado com SQLCipher:** `useSQLCipher: true` no config plugin do `expo-sqlite` (`app.json`). A chave são 32 bytes aleatórios (`expo-crypto`) em hex, guardados no armazenamento seguro do Android (`expo-secure-store`, Android Keystore). O backup automático do Android fica desativado (`allowBackup: false`), então a chave e o banco não entram em backups do sistema, e o arquivo copiado fica inútil sem a chave.
- **Histórico:** o app é somente Android desde a v2.0.0; a opção `keychainAccessible` do `expo-secure-store`, específica de iOS, foi removida do código.
- **Abertura (`client.ts`):** lê ou cria a chave, abre o banco, executa `PRAGMA key = "x'<hex>'"` antes de qualquer outra consulta e valida com `SELECT count(*) FROM sqlite_master`. A interface pública `openDatabase`/`closeDatabase` não mudou. Transações exclusivas abrem uma nova conexão e também aplicam `PRAGMA key`.
- **Migração única do banco em texto puro:** se o arquivo existe e não há chave, abre o arquivo em texto puro, executa `ATTACH` de um arquivo novo com a chave, `sqlcipher_export`, copia `user_version`, `DETACH`, renomeia o original para `emdia.db.plain-bak-<timestamp>`, põe o novo no lugar e só apaga o original depois de abrir e validar o novo e gravar a chave. Qualquer falha antes disso restaura o original intacto e a migração é tentada de novo na próxima abertura. Se a falha persistir, a tela de erro de abertura do banco é exibida e os dados continuam no arquivo original.
- **Chave ausente com banco criptografado** (arquivos do app copiados ou transferidos manualmente para outro aparelho, ou chave apagada): nada é apagado. O arquivo é renomeado para `emdia.db.unreadable-<timestamp>` (com `-wal`/`-shm`), um banco novo é aberto e um aviso é exibido: "Não foi possível abrir os dados deste aparelho. Se você tem um backup exportado, restaure em Configurações > Backup." Não há loop: a chave nova passa a existir e o estado fica registrado.
- **Backup exportado com senha opcional:** antes de exportar, a pessoa pode ativar "Proteger com senha (opcional)", informar senha e confirmação (mínimo de 8 caracteres) e vê o aviso "Sem a senha não será possível restaurar este backup." A criptografia usa `@noble/ciphers` (AES-256-GCM) e `@noble/hashes` (PBKDF2-SHA256, 310.000 iterações, `pbkdf2Async` com yield para a UI continuar responsiva), salt de 16 bytes e nonce de 12 bytes aleatórios. Formato: `{ "format": "emdia-backup-encrypted", "version": 1, "kdf": { "name": "PBKDF2-SHA256", "iterations": N, "salt": b64 }, "cipher": { "name": "AES-256-GCM", "nonce": b64 }, "ciphertext": b64 }`; o texto puro é exatamente o JSON de backup. Sem senha, o formato anterior permanece.
- **Restore:** detecta o formato criptografado, pede a senha e decifra. Senha errada ou dado adulterado (falha de autenticação do GCM) mostra "Senha incorreta ou arquivo corrompido" sem alterar nada; depois de decifrar, seguem a validação e a migração de payload existentes. A biometria continua exigida antes de exportar e de restaurar. Durante o PBKDF2 há indicador de progresso e os botões ficam desabilitados.
- **Iterações PBKDF2:** o tempo no Hermes não pôde ser medido em aparelho neste ambiente; mantido o valor de 310.000 (padrão OWASP) com `pbkdf2Async`, que cede a thread periodicamente. O arquivo guarda o número de iterações, então o valor pode mudar no futuro sem quebrar backups antigos (aceitos entre 100.000 e 1.000.000).

### Consequências

- Arquivos de banco copiados por backup do sistema não são legíveis sem a chave do Android Keystore daquele aparelho. Quem trocar de aparelho precisa restaurar por um backup exportado.
- Backups exportados sem senha continuam em texto puro; a interface oferece a senha como opção.
- Janela residual: um encerramento forçado do app entre a troca dos arquivos e a gravação da chave, durante a migração, deixaria o original em `emdia.db.plain-bak-<timestamp>` (nada é apagado).

## ZIO-58: Barra inferior responsiva e controles legíveis com fonte ampliada

**Data:** 2026-12-04

**Status:** Aprovada e implementada

### Decisão

- No celular, os rótulos são **Início**, **Categorias**, **Pessoas** e **Ajustes**. Os títulos das telas e os nomes acessíveis permanecem **Categorias**, **Responsáveis** e **Configurações**. “Tipos” não é usado porque o produto já usa “tipo” para Entrada/Saída.
- A interface respeita a escala de fonte do sistema, sem limitar o multiplicador. Até `fontScale` 1,3, os cinco destinos (incluindo Novo lançamento) ficam em uma linha. Acima de 1,3, a barra reflowa em três colunas e duas linhas, com Novo lançamento no centro da primeira linha e leitura dos demais itens em ordem.
- O fundo opaco da barra cobre toda a largura até a borda inferior, inclusive a safe area. O corpo mantém altura mínima de 72 dp, alvos de toque de pelo menos 44 dp, laterais e cantos superiores atuais. As telas reservam a altura medida da barra mais 12 dp de espaço; o inset inferior compõe essa medida uma única vez.
- Gatilho central, histórico de navegação, seleção acessível, IDs de teste e ocultação dos destinos de navegação secundários no celular são mantidos.
- Campos de data e diálogos de Configurações usam altura mínima e padding vertical para permitir que textos ampliados cresçam; as ações permanecem roláveis nos modais.

### Validação visual pendente

A validação visual em 360/390 dp, com fonte a 100%/200%, nos temas claro e escuro precisa ser concluída em um aparelho.

## ZIO-59: Erros por campo e confirmação ao descartar lançamentos

**Data:** 2026-12-04

**Status:** Aprovada e implementada

### Decisão

- A criação e edição de lançamento validam todos os campos relevantes no envio, e apenas os campos do passo atual ao continuar. Erros de nome, parcelas, valor e responsável aparecem junto ao respectivo controle, com estado inválido acessível e foco no primeiro erro na ordem visual (Parcelas antes de Valor).
- Erros de entrada ficam por campo. Falhas de operação e conflitos de duplicidade continuam no aviso global; a ação de confirmação “Salvar mesmo assim” permanece disponível para duplicidade.
- X, toque no fundo, voltar do sistema e Cancelar na edição usam a mesma solicitação de fechamento. Quando o rascunho difere do snapshot inicial completo, a pessoa pode continuar editando ou confirmar o descarte. Durante o envio, a solicitação é ignorada. Voltar no wizard muda de passo sem descartar.
- O snapshot cobre tipo, nome, valor, data local, parcelas, recorrência, categoria, responsável, cartão, notas, modo do valor, distribuição dos centavos e escopo da edição recorrente. Restaurar os valores iniciais elimina o estado alterado.
- A hidratação assíncrona de valor e vencimento atualiza os campos não tocados e seus valores iniciais; campos já editados preservam o rascunho. Essa regra também evita alertas falsos quando a carga automática termina.
- Os componentes compartilhados recebem suporte opcional a `requestClose`, refs e mensagens de erro, sem alterar os demais usos.

### Validação em aparelho

TalkBack/VoiceOver, teclado e fonte em 200% precisam ser validados em um aparelho.

## ZIO-60: Feedback de sucesso e desfazer ações financeiras

**Data:** 2026-12-04  
**Status:** Aprovada

### Decisão

- Operações financeiras concluídas confirmam o sucesso por snackbar global. Exclusão de lançamento e estorno de pagamento são aplicados imediatamente e oferecem **Desfazer** por 10 segundos enquanto o app permanece em primeiro plano.
- O token de desfazer existe somente em memória. Reiniciar o app, entrar em segundo plano, bloquear o app, restaurar backup ou desmontar o provider elimina ações pendentes; não há exclusões financeiras pendentes de confirmação.
- Desfazer um estorno reativa os mesmos registros de `installment_payments`, preservando IDs, valores e datas originais. Não cria um novo pagamento, para manter corretamente o regime de caixa e pagamentos parciais.
- A exclusão individual conserva pagamentos e parcelas parciais existentes. O desfazer só restaura registros efetivamente alterados pela exclusão e falha em caso de conflito com alterações posteriores.
- O snackbar não contém nomes ou valores financeiros, não toma foco, respeita safe area e escala de fonte, e anuncia mensagens de forma acessível sem duplicidade.

### Validação em aparelho

TalkBack/VoiceOver, fonte ampliada, tema escuro e teclado precisam ser validados em um aparelho.


## ZIO-63: Acessibilidade, contraste e privacidade falada

### Decisão

- Quitar e Estornar na lista são ações com papel `button`, sem estado `checked`, pois abrem diálogos; preservam os rótulos, ações, conteúdo de status e ausência de ação em lançamentos projetados.
- O valor mascarado continua visualmente como `R$ ••••`; leitores de tela recebem `valor oculto` no contexto da frase, sem expor o montante real.
- Campos funcionais e trilhos desligados de switches usam `borderStrong` para maior contraste.

## ZIO-65 — Invalidação centralizada do React Query

Depois de qualquer escrita financeira confirmada, invalidamos por prefixo as
famílias `transactions`, `monthly-summary`, `invoices`, `invoice-summary`,
`categories` e `owners`. Os callbacks dos pais fazem uma única chamada a
`invalidateFinance`; os repositórios SQLite não conhecem o cache do React Query.
Mantemos as opções padrão de `invalidateQueries`, sem `exact: true` nem
`refetchType: 'all'`. A política pode refazer consultas de mais telas após uma
escrita, em troca de evitar dados obsoletos em superfícies financeiras
relacionadas. O catálogo de categorias sem mês mantém a chave própria
`["categories"]`, distinta das consultas mensais `["categories", month]`.
