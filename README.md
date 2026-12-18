# @vardario/zod-form-validation

Validates HTML forms with a [zod](https://zod.dev) schema: reads a form's `FormData` into an object shaped by the
schema (numbers, booleans, bigints, dates, arrays, nested objects through dotted names such as `address.city`,
discriminated unions), validates it and writes the errors and the required fields back to the form's controls.

```sh
npm install @vardario/zod-form-validation zod lodash
```

## Supported zod versions

The package works with **zod 3 and zod 4** (peer dependency `zod: 3.x || 4.x`). It imports nothing from zod at run
time and uses the zod your application has installed, so you can update this package first and zod afterwards. Use
zod 4's classic API (`import { z } from 'zod'`); zod mini (`zod/mini`) is not supported, since the package calls
`schema.safeParse()`.

Its TypeScript types refer to the `zod` package: they compile with zod 3 (3.22 and later) and with zod 4 (which needs
TypeScript 5.5 or later).

## Usage

```ts
import { z } from 'zod';
import { parseFormData, setRequiresToForm, setValidationErrorsToForm } from '@vardario/zod-form-validation';

const schema = z.object({
  name: z.string().min(1),
  age: z.number().int().optional(),
  address: z.object({ city: z.string() })
});

const form = document.querySelector('form')!;
setRequiresToForm(form, schema); // sets data-validation-required="true" on name and address.city

form.addEventListener('submit', event => {
  event.preventDefault();
  const result = parseFormData(new FormData(form), schema);
  if (result.success) {
    console.log(result.data); // { name: 'Ann', age: 30, address: { city: 'Rome' } }
  } else {
    setValidationErrorsToForm(form, result.error); // data-validation-error and the messages on each control
  }
});
```

Main functions:

| Function                                                                     | What it does                                                                                                      |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `formDataToObject(formData, schema)`                                         | Builds the object: converts each field by its schema kind, empty fields become `undefined`.                       |
| `parseFormData(formData, schema)`                                            | `formDataToObject` without empty objects, then `schema.safeParse()`.                                              |
| `validateFormData(formData, schema)`                                         | `formDataToObject`, then `schema.safeParse()`.                                                                    |
| `setValidationErrorsToForm(form, error)` / `clearFormValidationErrors(form)` | Writes the issue messages to the controls (`setCustomValidity`, `data-validation-error(-message)`) / clears them. |
| `setRequiresToForm(form, schema)`                                            | Marks the controls whose value the schema requires with `data-validation-required="true"`.                        |
| `setDataToForm(form, data)` / `setFormDataToForm(form, formData)`            | Fills the controls from an object / from `FormData`.                                                              |
| `observerValidationErrors(input, callback)`                                  | Calls back with a control's error messages whenever they change.                                                  |

`parseFormData` and `validateFormData` return `SafeParseResult<z.infer<typeof schema>>`
(`{ success: true, data } | { success: false, error }`), the result of `safeParse` on both zod versions.

## Differences between zod 3 and zod 4

The package hands the work to zod, so what zod 4 changed reaches its results. None of it is changed back by this
package:

- **Error messages and issue codes.** zod 4 has new default messages, for example a missing field reads
  `Invalid input: expected string, received undefined` instead of `Required`, and an invalid enum value has the code
  `invalid_value` instead of `invalid_enum_value`. `setValidationErrorsToForm` writes zod's messages as they are; set
  your own messages in the schema or through zod's error customisation if you show them to users.
- **String length counts code points.** `z.string().max(2)` accepts `'😀😀'` with zod 4 (two code points) and refuses
  it with zod 3 (four UTF-16 code units).
- **Integers are safe integers.** `z.number().int()` refuses numbers beyond `Number.MAX_SAFE_INTEGER` (2^53 - 1) with
  zod 4.
- **Required literals.** `setRequiresToForm` marks an empty field of a `z.literal()` (outside the discriminator of a
  discriminated union) as required with zod 4; zod 3 reported a missing literal in a way the package did not
  recognise as missing.
- **Kind names.** `zodTypeOf(schema)` returns zod 3's type names (`ZodString`, `ZodOptional`, `ZodEffects`, …) on both
  versions; with zod 4 a `.transform()` or `z.preprocess()` is `ZodEffects`, a `.pipe()` is `ZodPipeline`, and zod 4
  kinds have their own names (`ZodPrefault`, `ZodNonOptional`, …). A `.brand()` is no wrapper in zod 4: `fullyUnwrap`
  returns the branded schema itself.

## License

MIT
