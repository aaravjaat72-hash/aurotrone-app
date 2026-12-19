import { createJsonSchemaValidatorProvider } from "aurotrone/plugin-sdk/json-schema-validator";

type SchemaProvider = ReturnType<typeof createJsonSchemaValidatorProvider>;
type JsonSchema = Parameters<SchemaProvider["getValidator"]>[0];

type AurotroneSchemaError = {
  instancePath: string;
  message: string;
};

type AurotroneSchemaValidator = {
  (value: unknown): boolean;
  errors: AurotroneSchemaError[] | null;
};

export type AurotroneSchemaCompiler = (
  schema: JsonSchema,
  options: { scope: object; allErrors: boolean; addUsedSchema: boolean },
) => AurotroneSchemaValidator;

const providers = new WeakMap<object, SchemaProvider>();
const createProvider = () =>
  createJsonSchemaValidatorProvider({
    dialect: "draft7",
    formats: new Map(),
    validateSchema: true,
    duplicateIds: "reject",
  });
export const compileAurotroneSchema: AurotroneSchemaCompiler = (schema, options) => {
  let provider = options.addUsedSchema ? providers.get(options.scope) : undefined;
  if (!provider) {
    provider = createProvider();
    if (options.addUsedSchema) {
      providers.set(options.scope, provider);
    }
  }
  const prepared = provider.getValidator(schema);
  const validate: AurotroneSchemaValidator = Object.assign(
    (value: unknown) => {
      if (prepared.check(value)) {
        validate.errors = null;
        return true;
      }
      const errors = prepared.errors(value);
      validate.errors = (options.allErrors ? errors : errors.slice(0, 1)).map((error) => ({
        instancePath: error.instancePath ?? "",
        message: error.message ?? "schema validation failed",
      }));
      return false;
    },
    { errors: null },
  );
  return validate;
};
