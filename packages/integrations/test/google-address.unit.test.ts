import assert from "node:assert/strict";
import { it } from "node:test";
import { googleAddress } from "../src/address-search/google.js";

void it("keeps only editable Brazilian address fields and formats the postal code", () => {
  const value = googleAddress({
    postalAddress: {
      regionCode: "BR",
      locality: "Cidade",
      administrativeArea: "SE",
      postalCode: "49000000",
    },
    addressComponents: [
      { componentType: "route", componentName: { text: "Rua Exemplo" } },
      { componentType: "street_number", componentName: { text: "123" } },
      { componentType: "sublocality_level_1", componentName: { text: "Centro" } },
    ],
  });
  assert.deepEqual(value, {
    street: "Rua Exemplo",
    number: "123",
    complement: "",
    neighborhood: "Centro",
    city: "Cidade",
    state: "SE",
    postalCode: "49000-000",
  });
});

void it("preserves manual completion and rejects a non-Brazilian response", () => {
  const partial = googleAddress({ postalAddress: { regionCode: "BR", postalCode: "49000-000" } });
  assert.equal(partial.street, "");
  assert.equal(partial.number, "");
  assert.throws(() => googleAddress({ postalAddress: { regionCode: "AR" } }), /unavailable/);
});
