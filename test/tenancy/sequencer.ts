import { BaseSequencer, type TestSpecification } from "vitest/node";

/** Read-only checks first; the action fuzz changes the signed-in school's data, so it runs last. */
const ORDER = ["controls", "db-guard", "read-surfaces", "pages", "write-actions"];
const rank = (spec: TestSpecification) => {
  const i = ORDER.findIndex((name) => spec.moduleId.replace(/\\/g, "/").endsWith(`/${name}.test.ts`));
  return i < 0 ? ORDER.length : i;
};

export default class TenancySequencer extends BaseSequencer {
  async sort(files: TestSpecification[]) {
    return [...files].sort((a, b) => rank(a) - rank(b));
  }
}
