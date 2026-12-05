import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, ScrollView, View } from "react-native";
import {
  getOwnerStatement,
  MAX_SHARE_DETAIL_ITEMS,
  type Owner,
  type OwnerStatement,
  type OwnerStatementItem,
  type OwnerStatementTypeFilter,
  type OwnerStatementTotals,
} from "../../../database/repositories/owners";
import { ModalSheet } from "../../../shared/components/ModalSheet";
import { Text } from "../../../shared/components/Text";
import { useThemedStyles } from "../../../shared/theme";
import { useDatabase } from "../../../state/database";
import { useMoney } from "../../../state/privacy";
import { responsibleStyles } from "../styles";
import { CatalogAction } from "../../../shared/components/CatalogControls";
import { queryKeys } from "../../../shared/query/queryKeys";
import {
  buildStatementPeriodFilter,
  buildStatementPeriodLabel,
  DEFAULT_STATEMENT_PERIOD,
  DEFAULT_STATEMENT_TYPE,
  STATEMENT_PERIOD_OPTIONS,
  STATEMENT_TYPE_OPTIONS,
  type StatementPeriodId,
  type StatementTypeId,
} from "../statementFilters";
import { OwnerShareSheet } from "./OwnerShareSheet";
import { ShareStatementButton } from "./ShareStatementButton";
import { StatementChoiceGroup } from "./StatementChoiceGroup";

function itemStatusLabel(item: OwnerStatementItem): string {
  if (item.type === "INCOME") {
    return item.status === "PAID" ? "Recebido" : "A receber";
  }
  if (item.status === "PAID") return "Pago";
  return item.isOverdue ? "Em atraso" : "Pendente";
}

function StatementTotals({
  totals,
  type,
}: {
  totals: OwnerStatementTotals;
  type: StatementTypeId;
}) {
  const money = useMoney();
  const styles = useThemedStyles(responsibleStyles);
  return (
    <View accessibilityLiveRegion="polite" style={styles.content}>
      {type !== "EXPENSE" && (
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.title}>
            Entradas · {money(totals.incomeTotal)}
          </Text>
          <Text style={styles.body}>
            Recebido · {money(totals.incomePaidTotal)}
          </Text>
          <Text style={styles.body}>
            A receber · {money(totals.incomePendingTotal)}
          </Text>
        </View>
      )}
      {type !== "INCOME" && (
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.title}>
            Saídas · {money(totals.expenseTotal)}
          </Text>
          <Text style={styles.body}>
            Pago · {money(totals.expensePaidTotal)}
          </Text>
          <Text style={styles.body}>
            Pendente · {money(totals.expensePendingTotal)}
          </Text>
          <Text style={styles.body}>
            Em atraso · {money(totals.expenseOverdueTotal)}
          </Text>
        </View>
      )}
      {type === "ALL" && (
        <Text style={styles.title}>Saldo · {money(totals.netTotal)}</Text>
      )}
    </View>
  );
}

export function ResponsibleStatement({
  owner,
  onClose,
}: {
  owner: Owner;
  onClose: () => void;
}) {
  const db = useDatabase();
  const money = useMoney();
  const styles = useThemedStyles(responsibleStyles);
  const [page, setPage] = useState(1);
  const [period, setPeriod] = useState<StatementPeriodId>(
    DEFAULT_STATEMENT_PERIOD
  );
  const [type, setType] = useState<StatementTypeId>(DEFAULT_STATEMENT_TYPE);
  const typeFilter = type === "ALL" ? undefined : type;
  const statement = useQuery({
    queryKey: queryKeys.transactions.ownerStatement(
      owner.id,
      period,
      typeFilter,
      page
    ),
    queryFn: () =>
      getOwnerStatement(db, {
        ownerId: owner.id,
        type: typeFilter,
        page,
        ...buildStatementPeriodFilter(period, new Date()),
      }),
  });
  const data = statement.data;
  const [shareButton, setShareButton] = useState<View | null>(null);
  const restoreFocus = useRef(false);
  const preparingRef = useRef(false);
  const [preparing, setPreparing] = useState(false);
  const [prepareFailed, setPrepareFailed] = useState(false);
  const [share, setShare] = useState<{
    statement: OwnerStatement;
    periodLabel: string;
    typeFilter: OwnerStatementTypeFilter | undefined;
  } | null>(null);

  useEffect(() => {
    if (share === null && shareButton && restoreFocus.current) {
      restoreFocus.current = false;
      AccessibilityInfo.sendAccessibilityEvent(shareButton, "focus");
    }
  }, [share, shareButton]);

  async function prepareShare(totalCount: number) {
    if (preparingRef.current) return;
    preparingRef.current = true;
    setPreparing(true);
    setPrepareFailed(false);
    const now = new Date();
    try {
      const full = await getOwnerStatement(db, {
        ownerId: owner.id,
        type: typeFilter,
        page: 1,
        pageSize: Math.min(totalCount, MAX_SHARE_DETAIL_ITEMS),
        referenceDate: now,
        ...buildStatementPeriodFilter(period, now),
      });
      restoreFocus.current = true;
      setShare({
        statement: full,
        periodLabel: buildStatementPeriodLabel(period, typeFilter, now),
        typeFilter,
      });
    } catch {
      setPrepareFailed(true);
    } finally {
      preparingRef.current = false;
      setPreparing(false);
    }
  }

  function changePeriod(next: StatementPeriodId) {
    setPeriod(next);
    setPage(1);
  }

  function changeType(next: StatementTypeId) {
    setType(next);
    setPage(1);
  }

  return (
    <>
      <ModalSheet
        visible={share === null}
        title={`Extrato de ${owner.isSelf ? "Você" : owner.name}`}
        onClose={onClose}
      >
        <ScrollView
          style={{ flexShrink: 1 }}
          contentContainerStyle={styles.content}
          key={page}
          testID="statement-scroll"
        >
          <View style={styles.content} testID="statement-controls">
            <StatementChoiceGroup
              label="Período"
              options={STATEMENT_PERIOD_OPTIONS}
              value={period}
              onChange={changePeriod}
              disabled={preparing}
            />
            <StatementChoiceGroup
              label="Tipo"
              options={STATEMENT_TYPE_OPTIONS}
              value={type}
              onChange={changeType}
              disabled={preparing}
            />
            <ShareStatementButton
              buttonRef={setShareButton}
              disabled={!data || preparing || data.totals.totalCount === 0}
              preparing={preparing}
              empty={data?.totals.totalCount === 0}
              failed={prepareFailed}
              onPress={() => void prepareShare(data!.totals.totalCount)}
            />
          </View>
          {statement.isPending && (
            <Text style={styles.body}>Carregando extrato…</Text>
          )}
          {statement.isError && (
            <>
              <Text style={styles.body}>
                Não foi possível carregar o extrato.
              </Text>
              <CatalogAction
                label="Tentar novamente"
                onPress={() => void statement.refetch()}
              />
            </>
          )}
          {data && (
            <>
              <StatementTotals totals={data.totals} type={type} />
              {data.totals.totalCount === 0 && (
                <Text style={styles.body}>
                  Nenhum lançamento para este responsável neste período.
                </Text>
              )}
              {data.items.map((item) => (
                <View key={item.installmentId} style={styles.card}>
                  <Text style={styles.body}>{item.transactionName}</Text>
                  <Text style={styles.body}>
                    {item.type === "INCOME" ? "Entrada" : "Saída"} ·{" "}
                    {money(item.amount)}
                  </Text>
                  <Text style={styles.meta}>
                    Vencimento{" "}
                    {item.dueDate.slice(0, 10).split("-").reverse().join("/")} ·{" "}
                    {itemStatusLabel(item)}
                  </Text>
                  {item.installmentsCount > 1 && (
                    <Text style={styles.meta}>
                      Parcela {item.number} de {item.installmentsCount}
                    </Text>
                  )}
                </View>
              ))}
              {data.totalPages > 1 && (
                <>
                  <Text style={styles.meta}>
                    Página {page} de {data.totalPages}
                  </Text>
                  <View style={styles.actions}>
                    <CatalogAction
                      label="Anterior"
                      disabled={page === 1}
                      onPress={() => setPage(page - 1)}
                    />
                    <CatalogAction
                      label="Próxima"
                      disabled={page >= data.totalPages}
                      onPress={() => setPage(page + 1)}
                    />
                  </View>
                </>
              )}
            </>
          )}
        </ScrollView>
      </ModalSheet>
      {share && (
        <OwnerShareSheet
          visible
          onClose={() => setShare(null)}
          statement={share.statement}
          periodLabel={share.periodLabel}
          typeFilter={share.typeFilter}
        />
      )}
    </>
  );
}
