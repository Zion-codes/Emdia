import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { TextInput, View } from "react-native";
import { DatabaseError } from "../../../database/errors";
import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
  type Category,
} from "../../../database/repositories/categories";
import { ModalSheet } from "../../../shared/components/ModalSheet";
import { ScreenContainer } from "../../../shared/components/ScreenContainer";
import { Text } from "../../../shared/components/Text";
import { useThemedStyles } from "../../../shared/theme";
import { useDatabase } from "../../../state/database";
import { CategoryAction } from "../components/CategoryAction";
import {
  formatAmountInput,
  formatMonthYear,
  parseAmount,
  toMonthKey,
} from "../../../shared/utils/format";
import { useMoney } from "../../../state/privacy";
import { categoryStyles } from "../styles";

type Dialog =
  | { kind: "create" }
  | { kind: "edit"; category: Category; month: string; monthLabel: string }
  | { kind: "delete"; category: Category };

export function CategoriesScreen() {
  const styles = useThemedStyles(categoryStyles);
  const db = useDatabase();
  const client = useQueryClient();
  const money = useMoney();
  const today = new Date();
  const month = toMonthKey(today);
  const categories = useQuery({
    queryKey: ["categories", month],
    queryFn: () => listCategories(db, { month }),
  });
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const budget = amount.trim() ? parseAmount(amount.trim()) : null;
  const invalidBudget =
    budget !== null &&
    (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(amount.trim()) ||
      budget <= 0 ||
      !Number.isSafeInteger(Math.round(budget * 100)));
  const submitting = useRef(false);
  const mutation = useMutation({
    mutationFn: async (action: Dialog) => {
      if (action.kind === "create") await createCategory(db, { name });
      else if (action.kind === "edit")
        await updateCategory(db, action.category.id, {
          name,
          budget,
          month: action.month,
        });
      else await deleteCategory(db, action.category.id);
    },
    onSuccess: async () => {
      await Promise.all(
        [
          "categories",
          "monthly-summary",
          "transactions",
          "invoice-summary",
        ].map((key) => client.invalidateQueries({ queryKey: [key] }))
      );
      setDialog(null);
    },
    onSettled: () => {
      submitting.current = false;
    },
  });

  function open(action: Dialog) {
    mutation.reset();
    setName(action.kind === "edit" ? action.category.name : "");
    setAmount(
      action.kind === "edit" && action.category.budget !== null
        ? formatAmountInput(action.category.budget)
        : ""
    );
    setDialog(action);
  }

  function close() {
    if (!submitting.current) setDialog(null);
  }

  function submit(action: Dialog) {
    if (submitting.current) return;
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
      <CategoryAction
        primary
        label="Nova categoria"
        onPress={() => open({ kind: "create" })}
      />
      {categories.isPending && (
        <Text style={styles.body}>Carregando categorias…</Text>
      )}
      {categories.isError && (
        <>
          <Text style={styles.body}>
            Não foi possível carregar as categorias.
          </Text>
          <CategoryAction
            label="Tentar novamente"
            onPress={() => void categories.refetch()}
          />
        </>
      )}
      {categories.data?.length === 0 && (
        <Text style={styles.body}>Nenhuma categoria cadastrada.</Text>
      )}
      {categories.data?.map((category) => (
        <View style={styles.card} key={category.id}>
          <Text style={styles.title}>{category.name}</Text>
          <Text style={styles.meta}>
            {category.budget === null
              ? "Sem orçamento"
              : `Orçamento mensal · ${money(category.budget)}`}
          </Text>
          <View style={styles.actions}>
            <CategoryAction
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
            <CategoryAction
              label="Excluir"
              destructive
              accessibilityLabel={`Excluir ${category.name}`}
              onPress={() => open({ kind: "delete", category })}
            />
          </View>
        </View>
      ))}
      {dialog && (
        <ModalSheet
          visible
          onClose={close}
          title={
            dialog.kind === "delete"
              ? "Excluir categoria"
              : dialog.kind === "edit"
                ? "Editar categoria"
                : "Nova categoria"
          }
        >
          {dialog.kind === "delete" ? (
            <Text style={styles.body}>
              Excluir a categoria {dialog.category.name}? Os lançamentos
              vinculados ficarão sem categoria.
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
              {dialog.kind === "edit" && (
                <>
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
                    A partir de {dialog.monthLabel}. Deixe em branco para
                    remover o orçamento.
                  </Text>
                  {invalidBudget && (
                    <Text accessibilityRole="alert" style={styles.danger}>
                      Informe um valor positivo com até duas casas decimais.
                    </Text>
                  )}
                </>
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
          <View style={styles.actions}>
            <CategoryAction
              label="Cancelar"
              disabled={mutation.isPending}
              onPress={close}
            />
            <CategoryAction
              label={dialog.kind === "delete" ? "Confirmar exclusão" : "Salvar"}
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
        </ModalSheet>
      )}
    </ScreenContainer>
  );
}
