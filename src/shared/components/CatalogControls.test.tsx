import { render, screen } from "@testing-library/react-native";
import { CatalogAction, CatalogCreate } from "./CatalogControls";
import { palettes } from "../../theme/colors";
import { controlHeight } from "../../theme/tokens";

describe("CatalogControls functional field contrast", () => {
  it("uses borderStrong for the editable catalog name", async () => {
    await render(
      <CatalogCreate
        label="Nova categoria"
        fieldLabel="Nome da categoria"
        editing
        name=""
        pending={false}
        onChange={jest.fn()}
        onOpen={jest.fn()}
        onSave={jest.fn()}
        onClose={jest.fn()}
      />
    );
    const input = screen.getByLabelText("Nome da categoria");
    expect(input.props.style).toMatchObject({
      borderColor: palettes.light.borderStrong,
    });
    expect(palettes.dark.borderStrong).not.toBe(palettes.dark.border);
  });
});

describe("CatalogAction touch size", () => {
  it("raises the minimum height to the touch target only when requested", async () => {
    await render(
      <>
        <CatalogAction label="Padrão" onPress={jest.fn()} testID="plain" />
        <CatalogAction label="Toque" onPress={jest.fn()} touch testID="big" />
      </>
    );
    const flatten = (id: string) =>
      Object.assign({}, ...[screen.getByTestId(id).props.style].flat(Infinity));
    expect(flatten("plain").minHeight).toBe(controlHeight.dialogButton);
    expect(flatten("big").minHeight).toBe(controlHeight.touch);
  });
});
