import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native";
import { AccessibilityInfo, Share, StyleSheet } from "react-native";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import * as owners from "../../../database/repositories/owners";
import { createOwner } from "../../../database/repositories/owners";
import { registerInstallmentPayment } from "../../../database/repositories/installments";
import { createTransaction } from "../../../database/repositories/transactions";
import { useDatabase } from "../../../state/database";
import { ResponsibleStatement } from "./ResponsibleStatement";

jest.mock("../../../state/database", () => ({ useDatabase: jest.fn() }));
jest.mock("../../../state/privacy", () => ({
  usePrivacy: () => ({ isHidden: false, toggle: jest.fn() }),
  useMoney: () =>
    jest.requireActual("../../../shared/utils/format").formatCurrency,
}));

const NOW = new Date(2026, 10, 15, 12, 0, 0);

async function openStatement(owner: owners.Owner) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ResponsibleStatement owner={owner} onClose={jest.fn()} />
    </QueryClientProvider>
  );
}

async function choose(name: string) {
  await fireEvent.press(await screen.findByRole("radio", { name }));
}

describe("ResponsibleStatement", () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  let bia: owners.Owner;

  beforeEach(async () => {
    jest.setSystemTime(NOW);
    db = await createTestDatabase();
    jest.mocked(useDatabase).mockReturnValue(db);
    bia = await createOwner(db, { name: "Bia" });
    const base = { ownerId: bia.id, installmentsCount: 1 } as const;
    await createTransaction(db, {
      ...base,
      name: "Salário",
      type: "INCOME",
      amount: 1000,
      dueDate: "2026-11-05",
    });
    await createTransaction(db, {
      ...base,
      name: "Aluguel",
      type: "EXPENSE",
      amount: 400,
      dueDate: "2026-11-01",
    });
    await createTransaction(db, {
      ...base,
      name: "Mercado",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-11-20",
    });
    await createTransaction(db, {
      ...base,
      name: "Escola",
      type: "EXPENSE",
      amount: 70,
      dueDate: "2026-09-10",
    });
    await createTransaction(db, {
      ...base,
      name: "Antiga",
      type: "EXPENSE",
      amount: 50,
      dueDate: "2026-08-10",
    });
    await createTransaction(db, {
      ...base,
      name: "Projeto",
      type: "INCOME",
      amount: 300,
      dueDate: "2026-12-10",
    });
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await db.closeAsync();
  });

  it("starts on the current month with entries and exits separated", async () => {
    await openStatement(bia);
    expect(await screen.findByText(/^Entradas · R\$\s1\.000,00$/)).toBeTruthy();
    expect(screen.getByText(/^Recebido · R\$\s0,00$/)).toBeTruthy();
    expect(screen.getByText(/^A receber · R\$\s1\.000,00$/)).toBeTruthy();
    expect(screen.getByText(/^Saídas · R\$\s500,00$/)).toBeTruthy();
    expect(screen.getByText(/^Pago · R\$\s0,00$/)).toBeTruthy();
    expect(screen.getByText(/^Pendente · R\$\s500,00$/)).toBeTruthy();
    expect(screen.getByText(/^Em atraso · R\$\s400,00$/)).toBeTruthy();
    expect(screen.getByText(/^Saldo · R\$\s500,00$/)).toBeTruthy();
    expect(screen.getByText("Aluguel")).toBeTruthy();
    expect(screen.getByText("Salário")).toBeTruthy();
    expect(screen.queryByText("Escola")).toBeNull();
    expect(screen.queryByText("Projeto")).toBeNull();
    expect(screen.getByText(/ · Em atraso$/)).toBeTruthy();
    expect(screen.getByText(/ · A receber$/)).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Mês atual" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Todos" })).toBeChecked();
  });

  it("filters by type and hides the other side's totals", async () => {
    await openStatement(bia);
    await choose("Saídas");
    expect(await screen.findByText("Mercado")).toBeTruthy();
    expect(screen.queryByText("Salário")).toBeNull();
    expect(screen.queryByText(/^Entradas ·/)).toBeNull();
    expect(screen.queryByText(/^Saldo ·/)).toBeNull();
    expect(screen.getByText(/^Saídas · R\$\s500,00$/)).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Saídas" })).toBeChecked();

    await choose("Entradas");
    expect(await screen.findByText("Salário")).toBeTruthy();
    expect(screen.queryByText("Aluguel")).toBeNull();
    expect(screen.queryByText(/^Saídas ·/)).toBeNull();
    expect(screen.getByText(/^Entradas · R\$\s1\.000,00$/)).toBeTruthy();
  });

  it("filters by period: next month, last 3 months and everything", async () => {
    await openStatement(bia);
    const everything = await screen.findByRole("radio", { name: "Tudo" });
    await choose("Próximo mês");
    expect(await screen.findByText("Projeto")).toBeTruthy();
    // os filtros não remontam ao mudar a seleção: o foco do teclado é preservado
    expect(screen.getByRole("radio", { name: "Tudo" })).toBe(everything);
    expect(screen.queryByText("Salário")).toBeNull();
    expect(screen.getByText(/^Entradas · R\$\s300,00$/)).toBeTruthy();
    expect(screen.getByText(/^Saídas · R\$\s0,00$/)).toBeTruthy();

    await choose("Últimos 3 meses");
    expect(await screen.findByText("Escola")).toBeTruthy();
    expect(screen.queryByText("Antiga")).toBeNull();
    expect(screen.queryByText("Projeto")).toBeNull();
    expect(screen.getByText(/^Saídas · R\$\s570,00$/)).toBeTruthy();
    expect(screen.getByText(/^Em atraso · R\$\s470,00$/)).toBeTruthy();

    await choose("Tudo");
    expect(await screen.findByText("Antiga")).toBeTruthy();
    expect(screen.getByText(/^Saídas · R\$\s620,00$/)).toBeTruthy();
    expect(screen.getByText(/^Entradas · R\$\s1\.300,00$/)).toBeTruthy();
  });

  it("goes back to the first page when a filter changes", async () => {
    const original = owners.getOwnerStatement;
    const spy = jest
      .spyOn(owners, "getOwnerStatement")
      .mockImplementation((database, filter) =>
        original(database, { ...filter, pageSize: 1 })
      );
    await openStatement(bia);
    await choose("Tudo");
    expect(await screen.findByText(/^Página 1 de 6$/)).toBeTruthy();
    await fireEvent.press(
      await screen.findByRole("button", { name: "Próxima" })
    );
    expect(await screen.findByText(/^Página 2 de 6$/)).toBeTruthy();
    await choose("Saídas");
    expect(await screen.findByText(/^Página 1 de 4$/)).toBeTruthy();
    expect(spy).toHaveBeenLastCalledWith(
      db,
      expect.objectContaining({ type: "EXPENSE", period: "all", page: 1 })
    );
  });

  it("labels paid exits as Pago and received entries as Recebido, apart from open ones", async () => {
    for (const [name, amount] of [
      ["Salário", 1000],
      ["Mercado", 100],
    ] as const) {
      const row = (await db.getFirstAsync<{ id: string }>(
        `SELECT i.id FROM installments i
         INNER JOIN transactions t ON t.id = i.transaction_id
         WHERE t.name = ?`,
        name
      ))!;
      await registerInstallmentPayment(db, {
        installmentId: row.id,
        amount,
        paidAt: "2026-11-10",
      });
    }
    await openStatement(bia);
    expect(await screen.findByText(/^Recebido · R\$\s1\.000,00$/)).toBeTruthy();
    expect(screen.getByText(/^A receber · R\$\s0,00$/)).toBeTruthy();
    expect(screen.getByText(/^Pago · R\$\s100,00$/)).toBeTruthy();
    expect(screen.getByText(/^Pendente · R\$\s400,00$/)).toBeTruthy();
    expect(screen.getByText(/ · Recebido$/)).toBeTruthy();
    expect(screen.getByText(/ · Pago$/)).toBeTruthy();
    const radio = screen.getByRole("radio", { name: "Tudo" });
    await fireEvent(radio, "responderGrant", {
      persist: () => {},
      nativeEvent: { touches: [], changedTouches: [] },
    });
    await fireEvent.press(radio);
    expect(await screen.findByText("Antiga")).toBeTruthy();
  });

  it("shows an empty message when the period has no entries", async () => {
    const empty = await createOwner(db, { name: "Caio" });
    await openStatement(empty);
    expect(
      await screen.findByText(
        "Nenhum lançamento para este responsável neste período."
      )
    ).toBeTruthy();
    expect(screen.getByText(/^Saldo · R\$\s0,00$/)).toBeTruthy();
  });

  describe("sharing", () => {
    beforeEach(() => {
      jest
        .mocked(AccessibilityInfo.isReduceMotionEnabled)
        .mockResolvedValue(true);
    });

    async function addMany(count: number) {
      for (let index = 0; index < count; index += 1) {
        await createTransaction(db, {
          ownerId: bia.id,
          installmentsCount: 1,
          name: `Extra ${index}`,
          type: "EXPENSE",
          amount: 10,
          dueDate: "2026-11-25",
        });
      }
    }

    async function pressShare() {
      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: "Compartilhar extrato" })
        ).toBeEnabled()
      );
      await fireEvent.press(
        screen.getByRole("button", { name: "Compartilhar extrato" })
      );
    }

    it("disables the button while loading and when the statement fails", async () => {
      jest
        .spyOn(owners, "getOwnerStatement")
        .mockRejectedValue(new Error("db down"));
      await openStatement(bia);
      expect(
        screen.getByRole("button", { name: "Compartilhar extrato" })
      ).toBeDisabled();
      expect(
        await screen.findByText("Não foi possível carregar o extrato.")
      ).toBeTruthy();
      expect(
        screen.getByRole("button", { name: "Compartilhar extrato" })
      ).toBeDisabled();
    });

    it("disables the button with a hint when there is nothing to share", async () => {
      const announce = jest.spyOn(
        AccessibilityInfo,
        "announceForAccessibility"
      );
      const empty = await createOwner(db, { name: "Caio" });
      await openStatement(empty);
      expect(
        await screen.findByText("Nada para compartilhar neste período.")
      ).toBeTruthy();
      expect(announce).toHaveBeenCalledWith(
        "Nada para compartilhar neste período."
      );
      expect(
        screen.getByTestId("share-empty-text").props.accessibilityLiveRegion
      ).toBe("polite");
      expect(
        screen.getByRole("button", { name: "Compartilhar extrato" })
      ).toBeDisabled();
    });

    it("fetches the whole statement, swaps sheets and restores focus on close", async () => {
      await addMany(25);
      const focus = jest.spyOn(AccessibilityInfo, "sendAccessibilityEvent");
      const spy = jest.spyOn(owners, "getOwnerStatement");
      await openStatement(bia);
      await choose("Saídas");
      expect(await screen.findByText(/^Página 1 de 2$/)).toBeTruthy();
      await fireEvent.press(screen.getByRole("button", { name: "Próxima" }));
      expect(await screen.findByText(/^Página 2 de 2$/)).toBeTruthy();

      await pressShare();

      expect(
        await screen.findByText("Compartilhar extrato de Bia")
      ).toBeTruthy();
      expect(spy).toHaveBeenCalledWith(
        db,
        expect.objectContaining({
          type: "EXPENSE",
          page: 1,
          pageSize: 27,
          period: "current_month",
        })
      );
      expect(screen.queryByRole("radio", { name: "Mês atual" })).toBeNull();
      await fireEvent.press(screen.getByRole("radio", { name: "Detalhado" }));
      const preview = screen.getByTestId("share-preview-text").props.children;
      expect(preview).toContain("novembro de 2026 · só saídas");
      expect(preview).not.toContain("Saldo líquido");
      expect(
        preview.split("\n").filter((l: string) => l.startsWith("•"))
      ).toHaveLength(27);
      expect(focus).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByTestId("modal-sheet-close"));

      expect(
        await screen.findByRole("radio", { name: "Saídas" })
      ).toBeChecked();
      expect(screen.getByText(/^Página 2 de 2$/)).toBeTruthy();
      expect(screen.queryByText("Compartilhar extrato de Bia")).toBeNull();
      await waitFor(() =>
        expect(focus).toHaveBeenCalledWith(expect.anything(), "focus")
      );
      expect(focus).toHaveBeenCalledTimes(1);
    });

    it("shares the real message and returns to the statement without a confirmation", async () => {
      const share = jest
        .spyOn(Share, "share")
        .mockResolvedValueOnce({ action: Share.sharedAction });
      await openStatement(bia);
      await pressShare();
      await fireEvent.press(
        await screen.findByRole("button", { name: "Compartilhar extrato" })
      );
      await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
      expect(share.mock.calls[0][0].message).toContain(
        "Extrato de Bia (novembro de 2026)"
      );
      expect(
        await screen.findByRole("radio", { name: "Mês atual" })
      ).toBeChecked();
    });

    it("returns to the statement when the share is dismissed", async () => {
      const share = jest
        .spyOn(Share, "share")
        .mockResolvedValueOnce({ action: Share.dismissedAction });
      await openStatement(bia);
      await pressShare();
      await fireEvent.press(
        await screen.findByRole("button", { name: "Compartilhar extrato" })
      );
      await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
      expect(
        await screen.findByRole("radio", { name: "Mês atual" })
      ).toBeChecked();
    });

    it("locks the filters while preparing and keeps the filter from the moment of the tap", async () => {
      await openStatement(bia);
      await choose("Saídas");
      await screen.findByRole("radio", { name: "Saídas", checked: true });
      await screen.findByText("Mercado");
      const original = owners.getOwnerStatement;
      let release!: () => void;
      jest.spyOn(owners, "getOwnerStatement").mockImplementationOnce(
        (database, filter) =>
          new Promise((resolve) => {
            release = () => resolve(original(database, filter));
          })
      );

      await pressShare();
      expect(
        screen.getByRole("button", { name: "Preparando extrato…" })
      ).toBeBusy();
      for (const name of [
        "Mês atual",
        "Próximo mês",
        "Últimos 3 meses",
        "Tudo",
        "Todos",
        "Entradas",
        "Saídas",
      ]) {
        expect(screen.getByRole("radio", { name })).toBeDisabled();
      }
      await fireEvent.press(screen.getByRole("radio", { name: "Entradas" }));
      expect(screen.getByRole("radio", { name: "Saídas" })).toBeChecked();

      await act(async () => release());
      expect(
        await screen.findByText("Compartilhar extrato de Bia")
      ).toBeTruthy();
      const preview = screen.getByTestId("share-preview-text").props.children;
      expect(preview).toContain("novembro de 2026 · só saídas");
      expect(preview).not.toContain("Saldo líquido");
      expect(preview).not.toContain("Entradas:");

      await fireEvent.press(screen.getByTestId("modal-sheet-close"));
      expect(
        await screen.findByRole("radio", { name: "Saídas" })
      ).toBeEnabled();
      expect(screen.getByRole("radio", { name: "Mês atual" })).toBeEnabled();
    });

    it("prepares only once when the button is activated twice in the same tick", async () => {
      await openStatement(bia);
      await screen.findByText("Aluguel");
      const spy = jest.spyOn(owners, "getOwnerStatement");
      spy.mockClear();
      const button = screen.getByRole("button", {
        name: "Compartilhar extrato",
      });

      await act(async () => {
        button.props.onClick();
        button.props.onClick();
      });

      expect(
        await screen.findByText("Compartilhar extrato de Bia")
      ).toBeTruthy();
      expect(spy).toHaveBeenCalledTimes(1);
    });

    it("searches at most 200 rows and still reports how many were left out", async () => {
      await addMany(248);
      const spy = jest.spyOn(owners, "getOwnerStatement");
      await openStatement(bia);
      await choose("Saídas");
      await screen.findByRole("radio", { name: "Saídas", checked: true });
      await waitFor(() =>
        expect(screen.getByText(/^Página 1 de 13$/)).toBeTruthy()
      );
      await pressShare();
      expect(
        await screen.findByText("Compartilhar extrato de Bia")
      ).toBeTruthy();
      expect(spy).toHaveBeenCalledWith(
        db,
        expect.objectContaining({ page: 1, pageSize: 200, type: "EXPENSE" })
      );
      await fireEvent.press(screen.getByRole("radio", { name: "Detalhado" }));
      const preview = screen.getByTestId("share-preview-text").props.children;
      expect(
        preview.split("\n").filter((l: string) => l.startsWith("•"))
      ).toHaveLength(200);
      expect(preview).toContain("… e mais 50 lançamentos.");
    });

    it("adds the year to the detailed lines when the statement covers more than one year", async () => {
      await createTransaction(db, {
        ownerId: bia.id,
        installmentsCount: 1,
        name: "Seguro 2025",
        type: "EXPENSE",
        amount: 30,
        dueDate: "2025-12-28",
      });
      await openStatement(bia);
      await choose("Tudo");
      await screen.findByText("Seguro 2025");
      await pressShare();
      await screen.findByText("Compartilhar extrato de Bia");
      await fireEvent.press(screen.getByRole("radio", { name: "Detalhado" }));
      const preview = screen.getByTestId("share-preview-text").props.children;
      expect(preview).toContain("• 28/12/2025 - Seguro 2025");
      expect(preview).toContain("• 01/11/2026 - Aluguel");
    });

    it("keeps day and month only when the period stays within one year", async () => {
      await openStatement(bia);
      await pressShare();
      await screen.findByText("Compartilhar extrato de Bia");
      await fireEvent.press(screen.getByRole("radio", { name: "Detalhado" }));
      const preview = screen.getByTestId("share-preview-text").props.children;
      expect(preview).toContain("• 01/11 - Aluguel");
      expect(preview).not.toContain("/2026 -");
    });

    it("scrolls filters, share button and list together so they are never squeezed", async () => {
      await openStatement(bia);
      await screen.findByText("Aluguel");
      const scroll = screen.getByTestId("statement-scroll");
      expect(StyleSheet.flatten(scroll.props.style).flexShrink).toBe(1);
      const inside = within(scroll);
      expect(inside.getByLabelText("Período")).toBeTruthy();
      expect(inside.getByLabelText("Tipo")).toBeTruthy();
      expect(
        inside.getByRole("button", { name: "Compartilhar extrato" })
      ).toBeTruthy();
      expect(inside.getByText("Aluguel")).toBeTruthy();
    });

    it("labels each period on the shared message", async () => {
      await openStatement(bia);
      const cases: [string, string][] = [
        ["Próximo mês", "dezembro de 2026"],
        ["Últimos 3 meses", "setembro a novembro de 2026"],
        ["Tudo", "todo o período"],
      ];
      for (const [choice, label] of cases) {
        await choose(choice);
        await screen.findByRole("radio", { name: choice, checked: true });
        await waitFor(() =>
          expect(
            screen.getByRole("button", { name: "Compartilhar extrato" })
          ).toBeEnabled()
        );
        await pressShare();
        expect(
          await screen.findByText("Compartilhar extrato de Bia")
        ).toBeTruthy();
        expect(
          screen.getByTestId("share-preview-text").props.children
        ).toContain(`Extrato de Bia (${label})`);
        await fireEvent.press(screen.getByTestId("modal-sheet-close"));
        await screen.findByRole("radio", { name: choice });
      }
    });

    it("reports a failure to prepare and can try again", async () => {
      await openStatement(bia);
      await screen.findByText("Aluguel");
      const original = owners.getOwnerStatement;
      let release!: () => void;
      jest
        .spyOn(owners, "getOwnerStatement")
        .mockImplementationOnce(
          () =>
            new Promise((_, reject) => {
              release = () => reject(new Error("db down"));
            })
        )
        .mockImplementation(original);

      const announce = jest.spyOn(
        AccessibilityInfo,
        "announceForAccessibility"
      );
      await pressShare();
      const busy = screen.getByRole("button", { name: "Preparando extrato…" });
      expect(busy).toBeBusy();
      expect(busy).toBeDisabled();

      await act(async () => release());
      expect(
        await screen.findByRole("alert", {
          name: "Não foi possível preparar o extrato. Tente novamente.",
        })
      ).toBeTruthy();
      expect(announce).toHaveBeenCalledWith(
        "Não foi possível preparar o extrato. Tente novamente."
      );
      expect(
        screen.getByTestId("share-prepare-error-text").props
          .accessibilityLiveRegion
      ).toBe("polite");
      expect(screen.getByRole("radio", { name: "Mês atual" })).toBeChecked();

      await pressShare();
      expect(
        await screen.findByText("Compartilhar extrato de Bia")
      ).toBeTruthy();
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("titles the sheet for the user's own statement", async () => {
      const self = (await owners.getSelfOwner(db))!;
      await createTransaction(db, {
        ownerId: self.id,
        installmentsCount: 1,
        name: "Café",
        type: "EXPENSE",
        amount: 5,
        dueDate: "2026-11-02",
      });
      await openStatement(self);
      await pressShare();
      expect(await screen.findByText("Compartilhar seu extrato")).toBeTruthy();
    });
  });
});
