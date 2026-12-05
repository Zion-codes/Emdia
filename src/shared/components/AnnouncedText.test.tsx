import { render, screen } from "@testing-library/react-native";
import { AccessibilityInfo } from "react-native";
import { AnnouncedText } from "./AnnouncedText";

describe("AnnouncedText", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("announces the message when it appears and renders it as a polite live region", async () => {
    const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
    await render(
      <AnnouncedText
        message="Algo aconteceu"
        accessibilityRole="alert"
        testID="msg"
      />
    );

    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith("Algo aconteceu");
    const node = screen.getByTestId("msg");
    expect(node.props.accessibilityLiveRegion).toBe("polite");
    expect(node.props.accessibilityRole).toBe("alert");
  });

  it("announces again when the message changes and keeps a plain role by default", async () => {
    const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
    const view = await render(<AnnouncedText message="Um" testID="msg" />);
    await view.rerender(<AnnouncedText message="Dois" testID="msg" />);

    expect(announce).toHaveBeenNthCalledWith(1, "Um");
    expect(announce).toHaveBeenNthCalledWith(2, "Dois");
    expect(screen.getByTestId("msg").props.accessibilityRole).toBeUndefined();
  });
});
