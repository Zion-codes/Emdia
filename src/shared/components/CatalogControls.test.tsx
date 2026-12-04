import { render, screen } from "@testing-library/react-native";
import { CatalogCreate } from "./CatalogControls";
import { palettes } from "../../theme/colors";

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
