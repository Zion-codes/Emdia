import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Image, Pressable, TextInput, View } from "react-native";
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
import {
  CatalogCreate,
  CatalogAction,
} from "../../../shared/components/CatalogControls";
import { images } from "../../../theme/images";
import { ResponsibleStatement } from "../components/ResponsibleStatement";
import { responsibleStyles } from "../styles";
import { queryKeys } from "../../../shared/query/queryKeys";
import { invalidateFinance } from "../../../shared/query/invalidateFinance";

type EditAction =
  { kind: "create" } | { kind: "edit" | "delete"; owner: Owner };
type Dialog = EditAction | { kind: "statement"; owner: Owner };

export function ResponsiblesScreen() {
  const styles = useThemedStyles(responsibleStyles);
  const db = useDatabase();
  const client = useQueryClient();
  const owners = useQuery({
    queryKey: queryKeys.owners.all(),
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
      <CatalogCreate
        label="Novo responsável"
        fieldLabel="Nome do responsável"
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
      {owners.isPending && (
        <Text style={styles.body}>Carregando responsáveis…</Text>
      )}
      {owners.isError && (
        <>
          <Text style={styles.body}>
            Não foi possível carregar os responsáveis.
          </Text>
          <CatalogAction
            label="Tentar novamente"
            onPress={() => void owners.refetch()}
          />
        </>
      )}
      {owners.data?.length === 0 && (
        <View style={styles.empty}>
          <Image
            accessible={false}
            source={images.empty.owners}
            style={styles.emptyImage}
            resizeMode="contain"
          />
          <Text style={styles.meta}>Nenhum responsável cadastrado.</Text>
        </View>
      )}
      <View style={styles.grid}>
        {owners.data?.map((owner) => (
          <View key={owner.id} style={styles.ownerCard}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Abrir extrato de ${owner.name}`}
              onPress={() => open({ kind: "statement", owner })}
              style={({ pressed }) => [
                styles.ownerLink,
                pressed && styles.dimmed,
              ]}
            >
              <View style={styles.avatar}>
                <Image
                  accessible={false}
                  source={images.avatars.default}
                  style={styles.avatarImage}
                  resizeMode="contain"
                />
              </View>
              <Text numberOfLines={1} style={styles.itemName}>
                {owner.name}
              </Text>
              <Text style={styles.hint}>
                {owner.isSelf ? "Você" : "Ver extrato"}
              </Text>
            </Pressable>
            {!owner.isSelf && (
              <>
                <View style={styles.edit}>
                  <CatalogAction
                    compact
                    icon="create-outline"
                    label={`Editar ${owner.name}`}
                    onPress={() => open({ kind: "edit", owner })}
                  />
                </View>
                <View style={styles.remove}>
                  <CatalogAction
                    compact
                    destructive
                    icon="trash-outline"
                    label={`Excluir ${owner.name}`}
                    onPress={() => open({ kind: "delete", owner })}
                  />
                </View>
              </>
            )}
          </View>
        ))}
      </View>
      {dialog?.kind === "statement" && (
        <ResponsibleStatement owner={dialog.owner} onClose={close} />
      )}
      {dialog && dialog.kind !== "create" && dialog.kind !== "statement" && (
        <ModalSheet
          scrollable
          visible
          onClose={close}
          title={
            dialog.kind === "delete"
              ? "Excluir responsável"
              : "Editar responsável"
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
          <View style={[styles.actions, styles.dialogActions]}>
            <CatalogAction
              label="Cancelar"
              disabled={mutation.isPending}
              onPress={close}
            />
            <CatalogAction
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
