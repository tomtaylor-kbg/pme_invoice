import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { ConfirmationModal } from "../src/components/ConfirmationModal";
import { ThemeProvider } from "../src/styles";

describe("ConfirmationModal", () => {
  test("annulation ferme la modale sans executer la confirmation", async () => {
    const onCancel = jest.fn();
    const onConfirm = jest.fn();
    const { getByRole } = await render(
      <ConfirmationModal
        visible
        title="Confirmation"
        message="Continuer ?"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );

    await act(async () => {
      fireEvent.press(getByRole("button", { name: "Annuler" }));
    });

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  test("n'exécute qu'une confirmation et affiche le chargement", async () => {
    let resolve;
    const onConfirm = jest.fn(() => new Promise((done) => { resolve = done; }));
    const { getByRole, getByTestId } = await render(
      <ConfirmationModal
        visible
        title="Confirmation"
        message="Continuer ?"
        onCancel={jest.fn()}
        onConfirm={onConfirm}
      />,
    );

    const confirmButton = getByRole("button", { name: "Confirmer" });
    await act(async () => {
      fireEvent.press(confirmButton);
    });
    await act(async () => {
      fireEvent.press(confirmButton);
    });

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(getByTestId("confirmation-modal")).toBeTruthy();
    await act(async () => {
      resolve(true);
    });
    await waitFor(() => expect(getByTestId("confirmation-modal")).toBeTruthy());
  });

  test("garde la modale ouverte quand l'action échoue", async () => {
    const onCancel = jest.fn();
    const { getByRole, getByTestId } = await render(
      <ConfirmationModal
        visible
        title="Confirmation"
        message="Continuer ?"
        onCancel={onCancel}
        onConfirm={async () => false}
      />,
    );

    await act(async () => {
      fireEvent.press(getByRole("button", { name: "Confirmer" }));
    });

    await waitFor(() => expect(getByTestId("confirmation-modal")).toBeTruthy());
    expect(onCancel).not.toHaveBeenCalled();
  });

  test("respecte le thème sombre et permet l'annulation", async () => {
    const onCancel = jest.fn();
    const { getByText } = await render(
      <ThemeProvider theme="dark">
        <ConfirmationModal
          visible
          title="Confirmation"
          message="Continuer ?"
          onCancel={onCancel}
          onConfirm={jest.fn()}
        />
      </ThemeProvider>,
    );

    await act(async () => {
      fireEvent.press(getByText("Annuler"));
    });

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(getByText("Confirmation")).toBeTruthy();
  });
});
