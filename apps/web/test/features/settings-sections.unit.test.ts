import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  openSettingsSection,
  settingsGroupsFor,
  settingsRoleSwitch,
  settingsSectionsFor,
  settingsSwitchHref,
} from "../../src/features/settings/sections.js";

const APPEARANCE = "aparencia";
const LOCATION = "localizacao";
const FINANCE = "financeiro";
const SCHOOL = [APPEARANCE, LOCATION];

/** The owner's table of 17/12/2026, written out by hand. */
const EXPECTED = {
  SYSTEM_ADMIN: [APPEARANCE, LOCATION, FINANCE, "lapis"],
  ADMIN: SCHOOL,
  SECRETARY: SCHOOL,
  COORDINATOR: SCHOOL,
  TEACHER: [APPEARANCE],
} as const;

void describe("settings sections", () => {
  for (const [role, sections] of Object.entries(EXPECTED))
    void it(`gives ${role} its sections and no other, whatever the address asks`, () => {
      const allowed = settingsSectionsFor(role as keyof typeof EXPECTED);
      assert.deepEqual(allowed, sections);
      for (const asked of EXPECTED.SYSTEM_ADMIN)
        assert.equal(
          openSettingsSection(asked, allowed),
          allowed.includes(asked) ? asked : APPEARANCE,
        );
    });

  void it("keeps the former addresses and falls back to the section everyone has", () => {
    const all = settingsSectionsFor("SYSTEM_ADMIN");
    assert.equal(openSettingsSection(LOCATION, all), LOCATION);
    assert.equal(openSettingsSection(FINANCE, all), FINANCE);
    for (const unknown of [null, undefined, "", "constructor"])
      assert.equal(openSettingsSection(unknown, all), APPEARANCE);
  });

  void it("groups the menu and leaves out a group with nothing to open", () => {
    assert.deepEqual(settingsGroupsFor(settingsSectionsFor("SYSTEM_ADMIN")), [
      { label: "Minha conta", sections: [APPEARANCE] },
      { label: "Escola", sections: [LOCATION, FINANCE] },
      { label: "Assistente", sections: ["lapis"] },
    ]);
    assert.deepEqual(settingsGroupsFor(settingsSectionsFor("TEACHER")), [
      { label: "Minha conta", sections: [APPEARANCE] },
    ]);
  });

  void it("switches a teacher only to an administrative profile they hold", () => {
    const both = { role: "TEACHER", roles: ["ADMIN", "TEACHER"] } as const;
    assert.equal(settingsRoleSwitch(LOCATION, both), "ADMIN");
    assert.equal(settingsRoleSwitch(FINANCE, both), null);
    assert.equal(settingsRoleSwitch(APPEARANCE, both), null);
    assert.equal(settingsRoleSwitch(null, both), null);
    for (const section of EXPECTED.SYSTEM_ADMIN)
      assert.equal(settingsRoleSwitch(section, { role: "TEACHER", roles: ["TEACHER"] }), null);
  });

  void it("returns to the same part of the section after switching profile", () => {
    const both = { role: "TEACHER", roles: ["SYSTEM_ADMIN", "TEACHER"] } as const;
    const destination = (asked: Parameters<typeof settingsSwitchHref>[0]): string | null =>
      new URL(settingsSwitchHref(asked, both) ?? "", "http://localhost").searchParams.get(
        "retorno",
      );
    assert.equal(
      destination({ secao: "lapis", parte: "consumo" }),
      "/ajustes?secao=lapis&parte=consumo",
    );
    assert.equal(destination({ secao: "lapis" }), "/ajustes?secao=lapis");
    assert.equal(settingsSwitchHref({ secao: APPEARANCE, parte: "consumo" }, both), null);
  });
});
