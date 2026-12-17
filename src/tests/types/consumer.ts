/**
 * A consumer's code, type-checked against the built declarations (`lib/*.d.ts`) once with `zod` resolving to zod 3
 * and once to zod 4 (`pnpm test:types`).
 */
import {
  SafeParseResult,
  clearFormValidationErrors,
  findDiscriminatorPaths,
  formDataToObject,
  fullyUnwrap,
  groupIssuesByName,
  observerValidationErrors,
  parseFormData,
  setDataToForm,
  setRequiresToForm,
  setValidationErrorsToForm,
  validateFormData,
  zodTypeOf
} from '@vardario/zod-form-validation';
import { z } from 'zod';

const schema = z.object({
  name: z.string().min(1),
  age: z.number().int().optional(),
  role: z.enum(['admin', 'user']).default('user'),
  accept: z.boolean().refine(value => value),
  address: z.object({ city: z.string() }).nullable(),
  tags: z.array(z.string()),
  kind: z.discriminatedUnion('type', [
    z.object({ type: z.literal('a'), a: z.number() }),
    z.object({ type: z.literal('b'), b: z.string() })
  ])
});

declare const form: HTMLFormElement;

const parsed = parseFormData(new FormData(form), schema);
if (parsed.success) {
  const name: string = parsed.data.name;
  const age: number | undefined = parsed.data.age;
  const role: 'admin' | 'user' = parsed.data.role;
  const city: string | undefined = parsed.data.address?.city;
  void [name, age, role, city];
} else {
  setValidationErrorsToForm(form, parsed.error);
  const grouped: Record<string, z.ZodIssue[]> = groupIssuesByName(parsed.error.issues);
  void grouped;
}

// In generic code, as in a form component that takes any schema.
function submit<T extends z.ZodType>(schemaOfForm: T) {
  const result = validateFormData(new FormData(form), schemaOfForm);
  if (!result.success) {
    setValidationErrorsToForm(form, result.error);
    return undefined;
  }
  setRequiresToForm(form, schemaOfForm);
  clearFormValidationErrors(form);
  const data: z.infer<T> = result.data;
  return data;
}
submit(schema);

const result: SafeParseResult<z.infer<typeof schema>> = parseFormData(new FormData(form), schema);
void result;

const object = formDataToObject(new FormData(form), schema);
setDataToForm(form, object);
observerValidationErrors(form, (errors: string[]) => errors);
const paths: string[] = findDiscriminatorPaths(schema);
const unwrapped: typeof schema = fullyUnwrap(schema);
const kind = zodTypeOf(schema);
void [paths, unwrapped, kind];
