import { describe, expect, test } from 'vitest';
// Schema kinds that only zod 4 has; imported from the zod 4 package directly, so they run in both projects.
import { z } from 'zod-v4';
import { DATA_VALIDATION_REQUIRED_ATTRIBUTE_NAME, setRequiresToForm, validateFormData } from '../form-validation.js';
import { fullyUnwrap, parseFormData, zodTypeOf } from '../utils.js';

function formData(entries: [string, string][]) {
  const data = new FormData();
  entries.forEach(([key, value]) => data.append(key, value));
  return data;
}

describe('zod 4 only schema kinds', () => {
  test('top-level formats, prefault and stringbool', () => {
    const schema = z.object({
      count: z.int(),
      mail: z.email(),
      id: z.uuid(),
      prefaulted: z.number().prefault(4),
      flag: z.stringbool()
    });

    expect(
      parseFormData(
        formData([
          ['count', '3'],
          ['mail', 'a@example.com'],
          ['id', '9b2f3c4e-1a2b-4c3d-8e9f-0a1b2c3d4e5f'],
          ['prefaulted', ''],
          ['flag', 'true']
        ]),
        schema
      )
    ).toStrictEqual({
      success: true,
      data: { count: 3, mail: 'a@example.com', id: '9b2f3c4e-1a2b-4c3d-8e9f-0a1b2c3d4e5f', prefaulted: 4, flag: true }
    });
  });

  test('a nested discriminated union, a readonly object and a non-optional field', () => {
    const schema = z
      .object({
        rule: z.discriminatedUnion('kind', [
          z.object({ kind: z.literal('a'), value: z.number() }),
          z.object({ kind: z.literal('b'), value: z.string() })
        ]),
        must: z.number().optional().nonoptional()
      })
      .readonly();

    expect(zodTypeOf(fullyUnwrap(schema))).toBe('ZodObject');
    expect(
      validateFormData(
        formData([
          ['rule.kind', 'a'],
          ['rule.value', '1'],
          ['must', '2']
        ]),
        schema
      )
    ).toStrictEqual({ success: true, data: { rule: { kind: 'a', value: 1 }, must: 2 } });

    document.body.innerHTML =
      '<form><input name="rule.kind" value="b" /><input name="rule.value" /><input name="must" /></form>';
    setRequiresToForm(document.querySelector('form')!, schema);
    const required = [...document.querySelectorAll(`[${DATA_VALIDATION_REQUIRED_ATTRIBUTE_NAME}=true]`)].map(
      item => (item as HTMLInputElement).name
    );
    expect(required).toStrictEqual(['rule.value', 'must']);
  });
});
