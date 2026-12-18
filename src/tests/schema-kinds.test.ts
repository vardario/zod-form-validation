import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import {
  DATA_VALIDATION_ERROR_ATTRIBUTE_NAME,
  DATA_VALIDATION_ERROR_MESSAGE_ATTRIBUTE_NAME,
  DATA_VALIDATION_REQUIRED_ATTRIBUTE_NAME,
  clearFormValidationErrors,
  setDataToForm,
  setRequiresToForm,
  setValidationErrorsToForm,
  validateFormData
} from '../form-validation.js';
import {
  findDiscriminatorPaths,
  formDataToObject,
  fullyUnwrap,
  groupIssuesByName,
  observerValidationErrors,
  parseFormData,
  setNested,
  zodTypeOf
} from '../utils.js';

/** The same suite runs against zod 3 and zod 4 (see vitest.workspace.ts). */
const IS_ZOD_4 = '_zod' in (z.string() as object);

function formData(entries: [string, string][]) {
  const data = new FormData();
  entries.forEach(([key, value]) => data.append(key, value));
  return data;
}

function form(html: string) {
  document.body.innerHTML = `<form>${html}</form>`;
  return document.querySelector('form')!;
}

function messagesOf(element: Element | null) {
  return element?.getAttribute(DATA_VALIDATION_ERROR_MESSAGE_ATTRIBUTE_NAME)?.split('\n');
}

enum Color {
  Green = 'GREEN',
  Red = 'RED'
}

describe('formDataToObject and parseFormData per schema kind', () => {
  test('primitives: string, number, int, coerced number, boolean, bigint, date', () => {
    const schema = z.object({
      text: z.string(),
      count: z.number(),
      whole: z.number().int(),
      coerced: z.coerce.number(),
      checked: z.boolean(),
      unchecked: z.boolean(),
      big: z.bigint(),
      day: z.date()
    });

    const data = formData([
      ['text', 'hello'],
      ['count', '1.5'],
      ['whole', '42'],
      ['coerced', '7'],
      ['checked', 'on'],
      ['unchecked', 'false'],
      ['big', '12345678901234567890'],
      ['day', '2026-01-02T03:04:05.000Z']
    ]);

    const expected = {
      text: 'hello',
      count: 1.5,
      whole: 42,
      coerced: 7,
      checked: true,
      unchecked: false,
      big: 12345678901234567890n,
      day: new Date('2026-01-02T03:04:05.000Z')
    };

    expect(formDataToObject(data, schema)).toStrictEqual(expected);
    expect(validateFormData(data, schema)).toStrictEqual({ success: true, data: expected });

    // parseFormData removes empty objects, and a Date has no keys: the date is dropped before validation.
    const parsed = parseFormData(data, schema);
    expect(parsed.success).toBe(false);
    expect(parsed.success ? [] : parsed.error.issues.map(issue => issue.path.join('.'))).toStrictEqual(['day']);
  });

  test('a number field with text stays text and fails validation', () => {
    const schema = z.object({ count: z.number() });
    const data = formData([['count', 'abc']]);
    expect(formDataToObject(data, schema)).toStrictEqual({ count: 'abc' });
    expect(parseFormData(data, schema).success).toBe(false);
  });

  test('empty fields become undefined; optional, nullable and default', () => {
    const schema = z.object({
      optionalText: z.string().optional(),
      optionalNumber: z.number().optional(),
      nullableNumber: z.number().nullable(),
      nullishNumber: z.number().nullish(),
      defaultNumber: z.number().default(5),
      defaultFilled: z.number().default(5),
      optionalDefault: z.number().optional().default(3)
    });

    const data = formData([
      ['optionalText', ''],
      ['optionalNumber', '2'],
      ['nullableNumber', '3'],
      ['nullishNumber', '4'],
      ['defaultNumber', ''],
      ['defaultFilled', '6'],
      ['optionalDefault', '']
    ]);

    expect(formDataToObject(data, schema)).toStrictEqual({
      optionalNumber: 2,
      nullableNumber: 3,
      nullishNumber: 4,
      defaultFilled: 6
    });
    expect(parseFormData(data, schema)).toStrictEqual({
      success: true,
      data: {
        optionalNumber: 2,
        nullableNumber: 3,
        nullishNumber: 4,
        defaultNumber: 5,
        defaultFilled: 6,
        optionalDefault: 3
      }
    });
  });

  test('refine, superRefine, transform and preprocess convert the inner field', () => {
    const schema = z.object({
      refined: z.number().refine(value => value > 0, { message: 'Must be positive' }),
      superRefined: z.number().superRefine((value, ctx) => {
        if (value > 10) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Too big' });
        }
      }),
      transformed: z.number().transform(value => value * 2),
      preprocessed: z.preprocess(value => (typeof value === 'string' ? value.trim() : value), z.string()),
      refinedOptional: z
        .number()
        .refine(value => value > 0)
        .optional()
    });

    const data = formData([
      ['refined', '1'],
      ['superRefined', '2'],
      ['transformed', '3'],
      ['preprocessed', '  text  '],
      ['refinedOptional', '4']
    ]);

    expect(formDataToObject(data, schema)).toStrictEqual({
      refined: 1,
      superRefined: 2,
      transformed: 3,
      preprocessed: '  text  ',
      refinedOptional: 4
    });
    expect(parseFormData(data, schema)).toStrictEqual({
      success: true,
      data: { refined: 1, superRefined: 2, transformed: 6, preprocessed: 'text', refinedOptional: 4 }
    });

    const failed = parseFormData(
      formData([...entriesOf(data).filter(([key]) => key !== 'refined'), ['refined', '-1']]),
      schema
    );
    expect(failed.success).toBe(false);
    expect(failed.success ? [] : failed.error.issues.map(issue => [issue.path.join('.'), issue.message])).toStrictEqual(
      [['refined', 'Must be positive']]
    );
  });

  test('a refined or transformed object keeps converting its fields', () => {
    const schema = z
      .object({ from: z.number(), to: z.number() })
      .refine(value => value.from <= value.to, { message: 'From after to', path: ['to'] });

    expect(
      parseFormData(
        formData([
          ['from', '1'],
          ['to', '2']
        ]),
        schema
      )
    ).toStrictEqual({
      success: true,
      data: { from: 1, to: 2 }
    });

    const failed = parseFormData(
      formData([
        ['from', '3'],
        ['to', '2']
      ]),
      schema
    );
    expect(failed.success ? [] : failed.error.issues.map(issue => [issue.path.join('.'), issue.message])).toStrictEqual(
      [['to', 'From after to']]
    );

    const transformed = z.object({ a: z.number() }).transform(value => ({ doubled: value.a * 2 }));
    expect(parseFormData(formData([['a', '4']]), transformed)).toStrictEqual({ success: true, data: { doubled: 8 } });
  });

  test('enums, native enums, literals and plain unions pass the text through', () => {
    const schema = z.object({
      enumField: z.enum(['ONE', 'TWO']),
      nativeEnumField: z.nativeEnum(Color),
      literalField: z.literal('fixed'),
      unionField: z.union([z.number(), z.string()])
    });

    const data = formData([
      ['enumField', 'TWO'],
      ['nativeEnumField', 'GREEN'],
      ['literalField', 'fixed'],
      ['unionField', '5']
    ]);

    const expected = { enumField: 'TWO', nativeEnumField: 'GREEN', literalField: 'fixed', unionField: '5' };
    expect(formDataToObject(data, schema)).toStrictEqual(expected);
    expect(parseFormData(data, schema)).toStrictEqual({ success: true, data: expected });
  });

  test('arrays of numbers, strings, enums and an empty selection', () => {
    const schema = z.object({
      numbers: z.array(z.number()),
      single: z.array(z.number()),
      strings: z.array(z.string()).optional(),
      enums: z.array(z.enum(['A', 'B'])),
      empty: z.array(z.string()).optional()
    });

    const data = formData([
      ['numbers', '1'],
      ['numbers', '2'],
      ['single', '3'],
      ['strings', 'x'],
      ['strings', 'y'],
      ['enums', 'B'],
      ['empty', '']
    ]);

    // An empty value is dropped like any other empty field.
    const expected = { numbers: [1, 2], single: [3], strings: ['x', 'y'], enums: ['B'] };
    expect(formDataToObject(data, schema)).toStrictEqual(expected);
    expect(parseFormData(data, schema)).toStrictEqual({ success: true, data: expected });
  });

  test('nested objects, optional nested objects and removing empty objects', () => {
    const schema = z.object({
      address: z.object({
        street: z.string(),
        number: z.number(),
        geo: z.object({ lat: z.number(), lng: z.number() })
      }),
      extra: z.object({ note: z.string().optional() }).optional()
    });

    const data = formData([
      ['address.street', 'Main'],
      ['address.number', '12'],
      ['address.geo.lat', '52.1'],
      ['address.geo.lng', '5.2'],
      ['extra.note', '']
    ]);

    expect(formDataToObject(data, schema)).toStrictEqual({
      address: { street: 'Main', number: 12, geo: { lat: 52.1, lng: 5.2 } },
      extra: {}
    });
    expect(formDataToObject(data, schema, true)).toStrictEqual({
      address: { street: 'Main', number: 12, geo: { lat: 52.1, lng: 5.2 } }
    });
    expect(parseFormData(data, schema)).toStrictEqual({
      success: true,
      data: { address: { street: 'Main', number: 12, geo: { lat: 52.1, lng: 5.2 } } }
    });
  });

  test('schemas built with extend, merge, partial, pick, strict and passthrough', () => {
    const base = z.object({ a: z.number(), b: z.string() });
    const schema = base
      .extend({ c: z.number() })
      .merge(z.object({ d: z.boolean() }))
      .partial({ b: true })
      .strict();

    expect(
      parseFormData(
        formData([
          ['a', '1'],
          ['c', '3'],
          ['d', 'on']
        ]),
        schema
      )
    ).toStrictEqual({
      success: true,
      data: { a: 1, c: 3, d: true }
    });
    expect(parseFormData(formData([['a', '1']]), base.pick({ a: true }).passthrough())).toStrictEqual({
      success: true,
      data: { a: 1 }
    });
  });

  test('discriminated unions pick the branch by the discriminator, also nested in an object', () => {
    const union = z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('distance'), meters: z.number() }),
      z.object({ kind: z.literal('label'), meters: z.string(), extra: z.number().optional() })
    ]);
    const schema = z.object({ name: z.string(), rule: union });

    expect(
      parseFormData(
        formData([
          ['name', 'x'],
          ['rule.kind', 'distance'],
          ['rule.meters', '10']
        ]),
        schema
      )
    ).toStrictEqual({ success: true, data: { name: 'x', rule: { kind: 'distance', meters: 10 } } });

    expect(
      parseFormData(
        formData([
          ['name', 'x'],
          ['rule.kind', 'label'],
          ['rule.meters', '10'],
          ['rule.extra', '2']
        ]),
        schema
      )
    ).toStrictEqual({ success: true, data: { name: 'x', rule: { kind: 'label', meters: '10', extra: 2 } } });

    // An unknown discriminator value leaves the data as it is.
    expect(
      formDataToObject(
        formData([
          ['rule.kind', 'other'],
          ['rule.meters', '10']
        ]),
        schema
      )
    ).toStrictEqual({
      rule: { kind: 'other', meters: '10' }
    });

    expect(findDiscriminatorPaths(schema)).toStrictEqual(['rule.kind']);
    expect(findDiscriminatorPaths(z.object({ list: z.array(union) }))).toStrictEqual(['list[].kind']);
    expect(findDiscriminatorPaths(z.object({ maybe: union.optional() }))).toStrictEqual(['maybe.kind']);
  });

  test('branded, piped and caught fields', () => {
    const schema = z.object({
      branded: z.number().brand<'Id'>(),
      piped: z.string().pipe(z.coerce.number()),
      // A caught field is not unwrapped: its text is not converted and the catch value is used.
      caught: z.number().catch(0)
    });

    const data = formData([
      ['branded', '5'],
      ['piped', '6'],
      ['caught', '7']
    ]);

    expect(formDataToObject(data, schema)).toStrictEqual({ branded: 5, piped: '6', caught: '7' });
    expect(parseFormData(data, schema)).toStrictEqual({ success: true, data: { branded: 5, piped: 6, caught: 0 } });
  });

  test('a file field is refused', () => {
    const data = new FormData();
    data.append('file', new File(['x'], 'x.txt'));
    expect(() => formDataToObject(data, z.object({ file: z.any() }))).toThrow('File fields are not supported yet!');
  });
});

describe('schema helpers', () => {
  test('zodTypeOf names the kind with zod 3 type names on both versions', () => {
    expect(zodTypeOf(z.string())).toBe('ZodString');
    expect(zodTypeOf(z.number())).toBe('ZodNumber');
    expect(zodTypeOf(z.bigint())).toBe('ZodBigInt');
    expect(zodTypeOf(z.boolean())).toBe('ZodBoolean');
    expect(zodTypeOf(z.date())).toBe('ZodDate');
    expect(zodTypeOf(z.enum(['A']))).toBe('ZodEnum');
    expect(zodTypeOf(z.array(z.string()))).toBe('ZodArray');
    expect(zodTypeOf(z.object({}))).toBe('ZodObject');
    expect(zodTypeOf(z.string().optional())).toBe('ZodOptional');
    expect(zodTypeOf(z.string().nullable())).toBe('ZodNullable');
    expect(zodTypeOf(z.string().default(''))).toBe('ZodDefault');
    expect(zodTypeOf(z.string().transform(value => value))).toBe('ZodEffects');
    expect(zodTypeOf(z.preprocess(value => value, z.string()))).toBe('ZodEffects');
    expect(zodTypeOf(z.string().pipe(z.string()))).toBe('ZodPipeline');
    expect(zodTypeOf(z.union([z.string(), z.number()]))).toBe('ZodUnion');
    expect(zodTypeOf(z.discriminatedUnion('t', [z.object({ t: z.literal('a') })]))).toBe('ZodDiscriminatedUnion');
    expect(zodTypeOf(z.literal('a'))).toBe('ZodLiteral');
    expect(zodTypeOf(z.string().catch(''))).toBe('ZodCatch');
  });

  test('fullyUnwrap strips optional, nullable, default, effects and brand but not arrays', () => {
    const inner = z.number();
    expect(fullyUnwrap(inner.optional())).toBe(inner);
    expect(fullyUnwrap(inner.nullable())).toBe(inner);
    expect(fullyUnwrap(inner.nullish())).toBe(inner);
    expect(fullyUnwrap(inner.default(1))).toBe(inner);
    expect(fullyUnwrap(inner.optional().default(1))).toBe(inner);
    expect(fullyUnwrap(inner.transform(value => value))).toBe(inner);
    expect(zodTypeOf(fullyUnwrap(inner.brand<'B'>()))).toBe('ZodNumber');
    expect(zodTypeOf(fullyUnwrap(z.array(inner).optional()))).toBe('ZodArray');
    expect(zodTypeOf(fullyUnwrap(z.preprocess(value => value, inner)))).toBe('ZodNumber');
  });

  test('setNested and groupIssuesByName', () => {
    const target: Record<string, any> = { a: 'text' };
    setNested(target, ['a', 'b', 'c'], 1);
    setNested(target, ['a', 'd'], 2);
    expect(target).toStrictEqual({ a: { b: { c: 1 }, d: 2 } });

    const result = z.object({ a: z.string(), b: z.object({ c: z.number() }) }).safeParse({ a: 1, b: { c: 'x' } });
    expect(result.success).toBe(false);
    const grouped = groupIssuesByName(result.success ? [] : result.error.issues);
    expect(Object.keys(grouped)).toStrictEqual(['a', 'b.c']);
    expect(grouped['b.c'][0].code).toBe('invalid_type');
  });
});

describe('form functions and error messages', () => {
  const schema = z.object({
    name: z.string().min(2),
    age: z.number().int(),
    role: z.enum(['admin', 'user']),
    nickname: z.string().optional(),
    accept: z.boolean().refine(value => value, { message: 'Please accept' }),
    address: z.object({ city: z.string() })
  });

  const html = `
    <input name="name" />
    <input name="age" type="number" />
    <select name="role"><option value=""></option><option value="admin">Admin</option></select>
    <input name="nickname" />
    <input name="accept" type="checkbox" />
    <input name="address.city" />
    <input name="kind" type="radio" value="a" />
  `;

  test('validateFormData returns zod own messages for each field', () => {
    const element = form(html);
    (element.querySelector('[name=name]') as HTMLInputElement).value = 'x';
    (element.querySelector('[name=age]') as HTMLInputElement).value = '1.5';

    const result = validateFormData(new FormData(element), schema);
    expect(result.success).toBe(false);
    const issues = result.success
      ? []
      : result.error.issues.map(issue => [issue.path.join('.'), issue.code, issue.message]);

    expect(issues).toStrictEqual(
      IS_ZOD_4
        ? [
            ['name', 'too_small', 'Too small: expected string to have >=2 characters'],
            ['age', 'invalid_type', 'Invalid input: expected int, received number'],
            ['role', 'invalid_value', 'Invalid option: expected one of "admin"|"user"'],
            ['accept', 'custom', 'Please accept'],
            ['address.city', 'invalid_type', 'Invalid input: expected string, received undefined']
          ]
        : [
            ['name', 'too_small', 'String must contain at least 2 character(s)'],
            ['age', 'invalid_type', 'Expected integer, received float'],
            ['role', 'invalid_type', 'Required'],
            ['accept', 'custom', 'Please accept'],
            ['address.city', 'invalid_type', 'Required']
          ]
    );
  });

  test('setValidationErrorsToForm writes the messages and clearFormValidationErrors removes them', () => {
    const element = form(html);
    const result = validateFormData(new FormData(element), schema);
    expect(result.success).toBe(false);
    if (result.success) return;

    setValidationErrorsToForm(element, result.error);
    const failed = [...element.querySelectorAll(`[${DATA_VALIDATION_ERROR_ATTRIBUTE_NAME}=true]`)].map(
      item => (item as HTMLInputElement).name
    );
    expect(failed).toStrictEqual(['name', 'age', 'role', 'accept', 'address.city']);
    expect(messagesOf(element.querySelector('[name=accept]'))).toStrictEqual(['Please accept']);

    const required = IS_ZOD_4 ? 'Invalid input: expected string, received undefined' : 'Required';
    expect(messagesOf(element.querySelector('[name=name]'))).toStrictEqual([required]);
    expect(messagesOf(element.querySelector('[name="address.city"]'))).toStrictEqual([required]);
    expect((element.querySelector('[name=name]') as HTMLInputElement).validationMessage).toBe(required);

    clearFormValidationErrors(element);
    expect(element.querySelectorAll(`[${DATA_VALIDATION_ERROR_ATTRIBUTE_NAME}=true]`).length).toBe(0);
    expect(element.querySelectorAll(`[${DATA_VALIDATION_ERROR_MESSAGE_ATTRIBUTE_NAME}]`).length).toBe(0);
  });

  test('several issues of one field are joined by a line break', () => {
    const element = form('<input name="code" value="a" />');
    const result = validateFormData(
      new FormData(element),
      z.object({ code: z.string().min(2, 'Too short').regex(/^\d+$/, 'Digits only') })
    );
    if (result.success) throw new Error('expected a failure');
    setValidationErrorsToForm(element, result.error);
    expect(messagesOf(element.querySelector('[name=code]'))).toStrictEqual(['Too short', 'Digits only']);
  });

  test('setRequiresToForm marks the required fields', () => {
    const element = form(html);
    setRequiresToForm(element, schema);
    const required = [...element.querySelectorAll(`[${DATA_VALIDATION_REQUIRED_ATTRIBUTE_NAME}=true]`)].map(
      item => (item as HTMLInputElement).name
    );
    expect(required).toStrictEqual(['name', 'age', 'role', 'accept', 'address.city']);
  });

  test('setRequiresToForm keeps the discriminator and marks the fields of the chosen branch', () => {
    const union = z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('a'), a: z.number() }),
      z.object({ kind: z.literal('b'), b: z.string(), c: z.string().optional() })
    ]);
    const element = form(`
      <select name="kind"><option value="a">a</option><option value="b" selected>b</option></select>
      <input name="a" /><input name="b" /><input name="c" />
    `);
    setRequiresToForm(element, union);
    const required = [...element.querySelectorAll(`[${DATA_VALIDATION_REQUIRED_ATTRIBUTE_NAME}=true]`)].map(
      item => (item as HTMLInputElement).name
    );
    expect(required).toStrictEqual(['b']);
  });

  test('setDataToForm fills the fields', () => {
    const element = form(html);
    setDataToForm(element, { name: 'Ann', age: 30, role: 'admin', accept: true, address: { city: 'Rome' } });
    expect(validateFormData(new FormData(element), schema)).toStrictEqual({
      success: true,
      data: { name: 'Ann', age: 30, role: 'admin', accept: true, address: { city: 'Rome' } }
    });
  });

  test('observerValidationErrors reports the messages of a field', async () => {
    const element = form('<input name="name" />');
    const input = element.querySelector('input')!;
    const seen: string[][] = [];
    observerValidationErrors(input, errors => seen.push(errors));

    const result = validateFormData(new FormData(element), z.object({ name: z.string() }));
    if (result.success) throw new Error('expected a failure');
    setValidationErrorsToForm(element, result.error);
    await new Promise(resolve => setTimeout(resolve, 0));
    clearFormValidationErrors(element);
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(seen).toStrictEqual([[IS_ZOD_4 ? 'Invalid input: expected string, received undefined' : 'Required'], []]);
  });
});

describe('differences between zod 3 and zod 4 that reach the results', () => {
  test('string length: zod 3 counts UTF-16 code units, zod 4 counts code points', () => {
    const schema = z.object({ text: z.string().max(2) });
    // Two emoji are four UTF-16 code units and two code points.
    const result = parseFormData(formData([['text', '😀😀']]), schema);
    expect(result.success).toBe(IS_ZOD_4);
  });

  test('setRequiresToForm: an empty literal field is marked required only with zod 4', () => {
    const element = form('<input name="fixed" /><input name="text" />');
    setRequiresToForm(element, z.object({ fixed: z.literal('yes'), text: z.string() }));
    const required = [...element.querySelectorAll(`[${DATA_VALIDATION_REQUIRED_ATTRIBUTE_NAME}=true]`)].map(
      item => (item as HTMLInputElement).name
    );
    expect(required).toStrictEqual(IS_ZOD_4 ? ['fixed', 'text'] : ['text']);
  });

  test('integers beyond 2^53', () => {
    const schema = z.object({ value: z.number().int() });
    const result = parseFormData(formData([['value', '9007199254740993']]), schema);
    expect(result.success).toBe(!IS_ZOD_4);
  });
});

function entriesOf(data: FormData) {
  return [...data.entries()] as [string, string][];
}
