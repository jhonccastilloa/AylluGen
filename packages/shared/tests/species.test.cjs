const { test } = require("node:test");
const assert = require("node:assert/strict");
const { speciesFieldsSchema } = require("@ayllugen/shared/contracts/species");

test("stored fields retain their text during synchronization", () => {
  const record = { name: " Alpaca ", description: "" };
  assert.deepEqual(speciesFieldsSchema.parse(record), record);
});

test("stored fields enforce name and description limits", () => {
  const valid = { name: "Alpaca", description: null };
  for (const change of [
    { name: " A " },
    { name: "A".repeat(81) },
    { description: "A".repeat(201) },
    { description: 42 },
  ]) {
    assert.equal(
      speciesFieldsSchema.safeParse({ ...valid, ...change }).success,
      false,
    );
  }
  assert.equal(speciesFieldsSchema.safeParse(valid).success, true);
  assert.equal(
    speciesFieldsSchema.safeParse({
      name: "A".repeat(80),
      description: "B".repeat(200),
    }).success,
    true,
  );
});
