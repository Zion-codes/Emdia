import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Image, TextInput, View } from "react-native";
import { DatabaseError } from "../../../database/errors";
import {
  createCategory,
  deleteCategory,
  listCategories,
  removeCategoryBudget,
  updateCategory,
  type Category,
} from "../../../database/repositories/categories";
import { ModalSheet } from "../../../shared/components/ModalSheet";
import { ScreenContainer } from "../../../shared/components/ScreenContainer";
import { Text } from "../../../shared/components/Text";
import { useThemedStyles } from "../../../shared/theme";
import { useDatabase } from "../../../state/database";
import {
  CatalogCreate,
  CatalogAction,
} from "../../../shared/components/CatalogControls";
import { images } from "../../../theme/images";
import {
  formatAmountInput,
  formatMonthYear,
  INVALID_AMOUNT_FORMAT_MESSAGE,
  parseAmount,
  toMonthKey,
} from "../../../shared/utils/format";
import { useMoney } from "../../../state/privacy";
import { categoryStyles } from "../styles";
import { queryKeys } from "../../../shared/query/queryKeys";
import { invalidateFinance } from "../../../shared/query/invalidateFinance";

type Dialog =
  | { kind: "create" }
  | { kind: "edit"; category: Category; month: string; monthLabel: string }
  | {
      kind: "remove-budget";
      category: Category;
      month: string;
      monthLabel: string;
      nextName?: string;
    }
  | { kind: "delete"; category: Category; month: string; monthLabel: string };

export function CategoriesScreen({
  creating = false,
  onCreateHandled,
}: {
  creating?: boolean;
  onCreateHandled?: () => void;
}) {
  const styles = useThemedStyles(categoryStyles);
  const db = useDatabase();
  const client = useQueryClient();
  const money = useMoney();
  const today = new Date();
  const month = toMonthKey(today);
  const categories = useQuery({
    queryKey: queryKeys.categories.byMonth(month),
    queryFn: () => listCategories(db, { month }),
  });
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const budget = amount.trim() ? parseAmount(amount.trim()) : null;
  const invalidBudget =
    budget !== null &&
    (!Number.isFinite(budget) ||
      budget <= 0 ||
      !Number.isSafeInteger(Math.round(budget * 100)));
  const submitting = useRef(false);
  const mutation = useMutation({
    mutationFn: async (action: Dialog) => {
      if (action.kind === "create") await createCategory(db, { name });
      else if (action.kind === "edit")
        await updateCategory(db, action.category.id, {
          name,
          budget:
            action.category.budget === null && budget === null
              ? undefined
              : budget,
          month: action.month,
        });
      else if (action.kind === "remove-budget") {
        if (action.nextName !== undefined) {
          await updateCategory(db, action.category.id, {
            name: action.nextName,
            budget: null,
            month: action.month,
          });
        } else {
          await removeCategoryBudget(db, action.category.id, action.month);
        }
      } else
        await deleteCategory(db, action.category.id, { month: action.month });
    },
    onSuccess: async () => {
      await invalidateFinance(client);
      setDialog(null);
    },
    onSettled: () => {
      submitting.current = false;
    },
  });

  function open(action: Dialog) {
    if (submitting.current) return;
    mutation.reset();
    setName(action.kind === "edit" ? action.category.name : "");
    setAmount(
      action.kind === "edit" && action.category.budget !== null
        ? formatAmountInput(action.category.budget)
        : ""
    );
    setDialog(action);
  }

  // Pedido de "nova categoria" vindo de outra tela: abre o formulário uma vez.
  const [creatingSeen, setCreatingSeen] = useState(false);
  if (creating !== creatingSeen) {
    setCreatingSeen(creating);
    if (creating) {
      setName("");
      setAmount("");
      setDialog({ kind: "create" });
    }
  }
  useEffect(() => {
    if (creating) onCreateHandled?.();
  }, [creating, onCreateHandled]);

  function close() {
    if (!submitting.current) setDialog(null);
  }

  function submit(action: Dialog) {
    if (submitting.current || (action.kind === "edit" && invalidBudget)) return;
    if (
      action.kind === "edit" &&
      action.category.budget !== null &&
      budget === null
    ) {
      mutation.reset();
      setDialog({
        kind: "remove-budget",
        category: action.category,
        month: action.month,
        monthLabel: action.monthLabel,
        nextName: name,
      });
      return;
    }
    submitting.current = true;
    mutation.mutate(action);
  }

  return (
    <ScreenContainer
      testID="categories-screen"
      scrollable
      contentContainerStyle={styles.content}
    >
      <Text accessibilityRole="header" style={styles.heading}>
        Categorias
      </Text>
      <CatalogCreate
        label="Nova categoria"
        fieldLabel="Nome da categoria"
        editing={dialog?.kind === "create"}
        name={name}
        pending={mutation.isPending}
        error={
          mutation.isError
            ? mutation.error instanceof DatabaseError
              ? mutation.error.message
              : "Não foi possível concluir a operação. Tente novamente."
            : undefined
        }
        onChange={setName}
        onOpen={() => open({ kind: "create" })}
        onClose={close}
        onSave={() => submit({ kind: "create" })}
      />
      {categories.isPending && (
        <Text style={styles.body}>Carregando categorias…</Text>
      )}
      {categories.isError && (
        <>
          <Text style={styles.body}>
            Não foi possível carregar as categorias.
          </Text>
          <CatalogAction
            label="Tentar novamente"
            onPress={() => void categories.refetch()}
          />
        </>
      )}
      {categories.data?.length === 0 && (
        <View style={styles.empty}>
          <Image
            accessible={false}
            source={images.empty.categories}
            style={styles.emptyImage}
            resizeMode="contain"
          />
          <Text style={styles.meta}>Nenhuma categoria cadastrada.</Text>
          <Text style={styles.meta}>
            Categorias agrupam seus lançamentos e permitem definir um orçamento
            mensal.
          </Text>
          <CatalogAction
            label="Criar categoria"
            primary
            onPress={() => open({ kind: "create" })}
          />
        </View>
      )}
      {categories.data?.map((category) => (
        <View style={styles.card} key={category.id}>
          <View style={styles.itemText}>
            <Text style={styles.itemName}>{category.name}</Text>
            <Text style={styles.meta}>
              {category.budget === null
                ? "Sem orçamento"
                : `Orçamento mensal · ${money(category.budget)}`}
            </Text>
          </View>
          <View style={styles.actions}>
            <CatalogAction
              icon="create-outline"
              label="Editar"
              accessibilityLabel={`Editar ${category.name}`}
              onPress={() =>
                open({
                  kind: "edit",
                  category,
                  month,
                  monthLabel: formatMonthYear(today),
                })
              }
            />
            <CatalogAction
              icon="trash-outline"
              label="Excluir"
              destructive
              accessibilityLabel={`Excluir ${category.name}`}
              onPress={() =>
                open({
                  kind: "delete",
                  category,
                  month,
                  monthLabel: formatMonthYear(today),
                })
              }
            />
          </View>
        </View>
      ))}
      {dialog && dialog.kind !== "create" && (
        <ModalSheet
          scrollable
          visible
          onClose={close}
          title={
            dialog.kind === "delete"
              ? "Excluir categoria"
              : dialog.kind === "remove-budget"
                ? "Remover orçamento"
                : "Editar categoria"
          }
        >
          {dialog.kind === "delete" ? (
            <>
              <Text style={styles.body}>
                Excluir a categoria {dialog.category.name}? Ela deixa de ser
                oferecida para novos lançamentos.
              </Text>
              <Text style={styles.body}>
                {dialog.category.transactionsCount === 0
                  ? "Nenhum lançamento usa esta categoria."
                  : dialog.category.transactionsCount === 1
                    ? "1 lançamento mantém a categoria no histórico."
                    : `${dialog.category.transactionsCount} lançamentos mantêm a categoria no histórico.`}
              </Text>
              <Text style={styles.body}>
                {dialog.category.budgetsEndingCount === 0
                  ? "Nenhum orçamento será encerrado."
                  : dialog.category.budgetsEndingCount === 1
                    ? `1 orçamento será encerrado a partir de ${dialog.monthLabel}. Os meses anteriores continuam nos relatórios.`
                    : `${dialog.category.budgetsEndingCount} orçamentos serão encerrados a partir de ${dialog.monthLabel}. Os meses anteriores continuam nos relatórios.`}
              </Text>
            </>
          ) : dialog.kind === "remove-budget" ? (
            <Text style={styles.body}>
              Remover o orçamento de {dialog.category.name} a partir de{" "}
              {dialog.monthLabel}? Os meses seguintes também ficarão sem
              orçamento. Meses anteriores não mudam.
            </Text>
          ) : (
            <>
              <Text style={styles.body}>Nome da categoria</Text>
              <TextInput
                accessibilityLabel="Nome da categoria"
                autoCapitalize="words"
                editable={!mutation.isPending}
                value={name}
                onChangeText={setName}
                style={styles.input}
              />
              <Text style={styles.body}>Orçamento mensal (R$)</Text>
              <TextInput
                accessibilityLabel="Orçamento mensal"
                keyboardType="decimal-pad"
                editable={!mutation.isPending}
                value={amount}
                onChangeText={setAmount}
                style={styles.input}
              />
              <Text style={styles.meta}>
                A partir de {dialog.monthLabel}. Deixe em branco para remover o
                orçamento.
              </Text>
              {invalidBudget && (
                <Text accessibilityRole="alert" style={styles.danger}>
                  {Number.isFinite(budget)
                    ? "Informe um orçamento positivo dentro do limite permitido."
                    : INVALID_AMOUNT_FORMAT_MESSAGE}
                </Text>
              )}
            </>
          )}
          {mutation.isError && (
            <Text accessibilityRole="alert" style={styles.danger}>
              {mutation.error instanceof DatabaseError
                ? mutation.error.message
                : "Não foi possível concluir a operação. Tente novamente."}
            </Text>
          )}
          {dialog.kind === "remove-budget" ? (
            <View style={[styles.actions, styles.dialogActions]}>
              <CatalogAction
                label="Cancelar"
                disabled={mutation.isPending}
                onPress={() => {
                  mutation.reset();
                  setDialog({
                    kind: "edit",
                    category: dialog.category,
                    month: dialog.month,
                    monthLabel: dialog.monthLabel,
                  });
                }}
              />
              <CatalogAction
                label="Remover"
                destructive
                disabled={mutation.isPending}
                onPress={() => submit(dialog)}
              />
            </View>
          ) : (
            <>
              <View style={[styles.actions, styles.dialogActions]}>
                <CatalogAction
                  label="Cancelar"
                  disabled={mutation.isPending}
                  onPress={close}
                />
                <CatalogAction
                  label={
                    dialog.kind === "delete" ? "Confirmar exclusão" : "Salvar"
                  }
                  primary={dialog.kind !== "delete"}
                  destructive={dialog.kind === "delete"}
                  disabled={
                    mutation.isPending ||
                    (dialog.kind !== "delete" && !name.trim()) ||
                    (dialog.kind === "edit" && invalidBudget)
                  }
                  onPress={() => submit(dialog)}
                />
              </View>
              {dialog.kind === "edit" && dialog.category.budget !== null && (
                <View style={[styles.actions, styles.dialogActions]}>
                  <CatalogAction
                    label="Remover orçamento"
                    destructive
                    disabled={mutation.isPending}
                    onPress={() => {
                      mutation.reset();
                      setDialog({
                        kind: "remove-budget",
                        category: dialog.category,
                        month: dialog.month,
                        monthLabel: dialog.monthLabel,
                      });
                    }}
                  />
                </View>
              )}
            </>
          )}
        </ModalSheet>
      )}
    </ScreenContainer>
  );
}
