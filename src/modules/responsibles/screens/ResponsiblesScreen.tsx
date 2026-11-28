import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { TextInput, View } from "react-native";
import { DatabaseError } from "../../../database/errors";
import {
  createOwner,
  deleteOwner,
  listOwners,
  updateOwner,
  type Owner,
} from "../../../database/repositories/owners";
import { ModalSheet } from "../../../shared/components/ModalSheet";
import { ScreenContainer } from "../../../shared/components/ScreenContainer";
import { Text } from "../../../shared/components/Text";
import { useThemedStyles } from "../../../shared/theme";
import { useDatabase } from "../../../state/database";
import { ResponsibleAction } from "../components/ResponsibleAction";
import { ResponsibleStatement } from "../components/ResponsibleStatement";
import { responsibleStyles } from "../styles";

type EditAction =
  { kind: "create" } | { kind: "edit" | "delete"; owner: Owner };
type Dialog = EditAction | { kind: "statement"; owner: Owner };

export function ResponsiblesScreen() {
  const styles = useThemedStyles(responsibleStyles);
  const db = useDatabase();
  const client = useQueryClient();
  const owners = useQuery({
    queryKey: ["owners"],
    queryFn: () => listOwners(db),
  });
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [name, setName] = useState("");
  const submitting = useRef(false);
  const mutation = useMutation({
    mutationFn: async (action: EditAction) => {
      if (action.kind === "create") await createOwner(db, { name });
      else if (action.kind === "edit")
        await updateOwner(db, action.owner.id, { name });
      else await deleteOwner(db, action.owner.id);
    },
    onSuccess: async () => {
      await Promise.all(
        ["owners", "transactions", "invoice-summary"].map((key) =>
          client.invalidateQueries({ queryKey: [key] })
        )
      );
      setDialog(null);
    },
    onSettled: () => {
      submitting.current = false;
    },
  });

  function open(action: Dialog) {
    mutation.reset();
    setName(action.kind === "edit" ? action.owner.name : "");
    setDialog(action);
  }

  function close() {
    if (!submitting.current) setDialog(null);
  }

  function submit(action: EditAction) {
    if (submitting.current) return;
    submitting.current = true;
    mutation.mutate(action);
  }

  return (
    <ScreenContainer scrollable contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.heading}>
        Responsáveis
      </Text>
      <ResponsibleAction
        primary
        label="Novo responsável"
        onPress={() => open({ kind: "create" })}
      />
      {owners.isPending && (
        <Text style={styles.body}>Carregando responsáveis…</Text>
      )}
      {owners.isError && (
        <>
          <Text style={styles.body}>
            Não foi possível carregar os responsáveis.
          </Text>
          <ResponsibleAction
            label="Tentar novamente"
            onPress={() => void owners.refetch()}
          />
        </>
      )}
      {owners.data?.length === 0 && (
        <Text style={styles.body}>Nenhum responsável cadastrado.</Text>
      )}
      {owners.data?.map((owner) => (
        <View style={styles.card} key={owner.id}>
          <Text style={styles.title}>{owner.name}</Text>
          {owner.isSelf && <Text style={styles.meta}>Você</Text>}
          <View style={styles.actions}>
            <ResponsibleAction
              label="Extrato"
              accessibilityLabel={`Abrir extrato de ${owner.name}`}
              onPress={() => open({ kind: "statement", owner })}
            />
            {!owner.isSelf && (
              <>
                <ResponsibleAction
                  label="Editar"
                  accessibilityLabel={`Editar ${owner.name}`}
                  onPress={() => open({ kind: "edit", owner })}
                />
                <ResponsibleAction
                  destructive
                  label="Excluir"
                  accessibilityLabel={`Excluir ${owner.name}`}
                  onPress={() => open({ kind: "delete", owner })}
                />
              </>
            )}
          </View>
        </View>
      ))}
      {dialog?.kind === "statement" && (
        <ResponsibleStatement owner={dialog.owner} onClose={close} />
      )}
      {dialog && dialog.kind !== "statement" && (
        <ModalSheet
          visible
          onClose={close}
          title={
            dialog.kind === "delete"
              ? "Excluir responsável"
              : dialog.kind === "edit"
                ? "Editar responsável"
                : "Novo responsável"
          }
        >
          {dialog.kind === "delete" ? (
            <Text style={styles.body}>
              Excluir {dialog.owner.name} da lista de responsáveis?
            </Text>
          ) : (
            <>
              <Text style={styles.body}>Nome</Text>
              <TextInput
                accessibilityLabel="Nome do responsável"
                autoCapitalize="words"
                editable={!mutation.isPending}
                value={name}
                onChangeText={setName}
                style={styles.input}
              />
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
            <ResponsibleAction
              label="Cancelar"
              disabled={mutation.isPending}
              onPress={close}
            />
            <ResponsibleAction
              label={dialog.kind === "delete" ? "Confirmar exclusão" : "Salvar"}
              primary={dialog.kind !== "delete"}
              destructive={dialog.kind === "delete"}
              disabled={
                mutation.isPending || (dialog.kind !== "delete" && !name.trim())
              }
              onPress={() => submit(dialog)}
            />
          </View>
        </ModalSheet>
      )}
    </ScreenContainer>
  );
}
