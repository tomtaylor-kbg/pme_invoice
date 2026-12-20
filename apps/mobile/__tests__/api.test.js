import { getUserFacingError } from "../src/api";

describe("getUserFacingError", () => {
  test("masque les détails d'une erreur 403", () => {
    expect(getUserFacingError({ status: 403, message: "API 403 sur /api/test" })).toBe(
      "Vous n'avez pas accès à cette fonctionnalité.",
    );
  });

  test("traduit l'absence de session de caisse", () => {
    expect(
      getUserFacingError({
        status: 409,
        apiMessage: "Ouvrez une session de caisse avant de valider cet état de besoins.",
        message: "API 409 sur /api/need-requests/id/validate",
      }),
    ).toBe(
      "Aucune session de caisse ouverte. Ouvrez une session de caisse pour valider et décaisser cet état de besoins.",
    );
  });

  test("traduit une erreur réseau", () => {
    expect(getUserFacingError({ kind: "network", message: "Réseau : URL technique" })).toBe(
      "Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.",
    );
  });

  test("utilise le message générique pour une erreur inconnue", () => {
    expect(getUserFacingError({ status: 500, message: "détail interne" })).toBe(
      "Une erreur est survenue. Veuillez réessayer.",
    );
  });
});
