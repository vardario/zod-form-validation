/**
 * Reads the internals of a zod 3 or a zod 4 schema, so that the rest of the package works with both.
 *
 * zod 3 keeps a schema's definition in `schema._def` (kind in `_def.typeName`, e.g. `ZodString`); zod 4 keeps it in
 * `schema._zod.def` (kind in `def.type`, e.g. `string`). A schema is a zod 4 schema when it has `_zod`. This module
 * imports nothing from zod at run time: the package uses whichever zod the application has installed.
 *
 * Kinds are named with zod 3's type names on both versions (`ZodString`, `ZodEffects`, …).
 */

type AnySchema = any;

export function isZod4Schema(schema: AnySchema): boolean {
  return typeof schema === 'object' && schema !== null && '_zod' in schema;
}

function defOf(schema: AnySchema): Record<string, any> {
  return isZod4Schema(schema) ? schema._zod.def : schema._def;
}

function isZod4Transform(schema: AnySchema): boolean {
  return defOf(schema).type === 'transform';
}

const ZOD_4_KIND_NAMES: Record<string, string> = {
  bigint: 'ZodBigInt',
  nan: 'ZodNaN',
  nonoptional: 'ZodNonOptional',
  template_literal: 'ZodTemplateLiteral'
};

/** The kind of a schema with zod 3's type names, e.g. `ZodString`, `ZodOptional`, `ZodEffects`. */
export function kindOf(schema: AnySchema): string {
  const def = defOf(schema);
  if (!isZod4Schema(schema)) {
    return def['typeName'];
  }

  const type: string = def.type;
  if (type === 'union' && def.discriminator !== undefined) {
    return 'ZodDiscriminatedUnion';
  }
  if (type === 'pipe') {
    // zod 4 builds `.transform()` and `z.preprocess()` as a pipe with a transform at one end; zod 3 calls both effects.
    return isZod4Transform(def.out) || isZod4Transform(def.in) ? 'ZodEffects' : 'ZodPipeline';
  }
  return ZOD_4_KIND_NAMES[type] ?? `Zod${type.charAt(0).toUpperCase()}${type.slice(1)}`;
}

/** The schema inside an effects (refinement, transform, preprocess), optional, default or prefault schema. */
export function innerTypeOf(schema: AnySchema): AnySchema {
  const def = defOf(schema);
  if (!isZod4Schema(schema)) {
    return def['typeName'] === 'ZodEffects' ? def['schema'] : def['innerType'];
  }
  if (def.type === 'pipe') {
    return isZod4Transform(def.out) ? def.in : def.out;
  }
  return def.innerType;
}

/**
 * One step of unwrapping a wrapper schema, or `undefined` when the schema is not one.
 *
 * zod 3: every schema with an `unwrap()` method (optional, nullable, branded, promise and, from zod 3.23, readonly).
 * zod 4: the same kinds. zod 4 also has `unwrap()` on arrays, catch and others, which are not unwrapped, as in zod 3;
 * a brand is no wrapper in zod 4.
 */
export function unwrapOnce(schema: AnySchema): AnySchema | undefined {
  if (!isZod4Schema(schema)) {
    return typeof schema?.unwrap === 'function' ? schema.unwrap() : undefined;
  }
  const def = defOf(schema);
  return ['optional', 'nullable', 'nonoptional', 'promise', 'readonly'].includes(def.type) ? def.innerType : undefined;
}

export function objectShapeOf(schema: AnySchema): Record<string, AnySchema> {
  return isZod4Schema(schema) ? defOf(schema).shape : schema.shape;
}

export function arrayElementOf(schema: AnySchema): AnySchema {
  return isZod4Schema(schema) ? defOf(schema).element : schema.element;
}

export function discriminatorOf(schema: AnySchema): string {
  return defOf(schema).discriminator;
}

/** The option of a discriminated union whose discriminator matches `value`, or `undefined`. */
export function discriminatedOptionOf(schema: AnySchema, value: unknown): AnySchema | undefined {
  if (!isZod4Schema(schema)) {
    return schema.optionsMap.get(value);
  }
  const discriminator = discriminatorOf(schema);
  return defOf(schema).options.find((option: AnySchema) => option._zod.propValues?.[discriminator]?.has(value));
}

/**
 * Whether an issue says that a value is missing. zod 3 says so with `invalid_type` and `received: 'undefined'`; zod 4
 * no longer reports the received value, so the value at the issue's path in the parsed `input` is checked. zod 4 also
 * reports a missing enum or literal as `invalid_value` instead of `invalid_type`.
 */
export function isMissingValueIssue(schema: AnySchema, issue: Record<string, any>, input: unknown): boolean {
  if (!isZod4Schema(schema)) {
    return issue.code === 'invalid_type' && issue.received === 'undefined';
  }
  if (issue.code !== 'invalid_type' && issue.code !== 'invalid_value') {
    return false;
  }
  let value: any = input;
  for (const key of issue.path as PropertyKey[]) {
    if (value === undefined) {
      return true;
    }
    if (value === null || typeof value !== 'object') {
      return false;
    }
    value = value[key];
  }
  return value === undefined;
}
