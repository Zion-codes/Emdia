import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import {
  getOwnerStatement,
  type Owner,
} from "../../../database/repositories/owners";
import { ModalSheet } from "../../../shared/components/ModalSheet";
import { Text } from "../../../shared/components/Text";
import { useThemedStyles } from "../../../shared/theme";
import { useDatabase } from "../../../state/database";
import { useMoney } from "../../../state/privacy";
import { responsibleStyles } from "../styles";
import { CatalogAction } from "../../../shared/components/CatalogControls";
import { queryKeys } from "../../../shared/query/queryKeys";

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
  const statement = useQuery({
    queryKey: queryKeys.transactions.ownerStatement(owner.id, page),
    queryFn: () =>
      getOwnerStatement(db, { ownerId: owner.id, period: "all", page }),
  });
  const data = statement.data;
  return (
    <ModalSheet
      visible
      title={`Extrato de ${owner.isSelf ? "Você" : owner.name}`}
      onClose={onClose}
    >
      <ScrollView
        style={{ maxHeight: "75%" }}
        contentContainerStyle={styles.content}
        key={page}
      >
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
            <Text style={styles.body}>
              Receitas · {money(data.totals.incomeTotal)}
            </Text>
            <Text style={styles.body}>
              Despesas · {money(data.totals.expenseTotal)}
            </Text>
            <Text style={styles.title}>
              Saldo · {money(data.totals.netTotal)}
            </Text>
            {data.totals.totalCount === 0 && (
              <Text style={styles.body}>
                Nenhum lançamento para este responsável.
              </Text>
            )}
            {data.items.map((item) => (
              <View key={item.installmentId} style={styles.card}>
                <Text style={styles.body}>{item.transactionName}</Text>
                <Text style={styles.body}>
                  {item.type === "INCOME" ? "Receita" : "Despesa"} ·{" "}
                  {money(item.amount)}
                </Text>
                <Text style={styles.meta}>
                  Vencimento{" "}
                  {item.dueDate.slice(0, 10).split("-").reverse().join("/")} ·{" "}
                  {item.status === "PAID"
                    ? "Quitado"
                    : item.isOverdue
                      ? "Em atraso"
                      : "Pendente"}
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
  );
}
