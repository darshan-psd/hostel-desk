import { ApiError } from '../utils/ApiError.js';

/** Convert Zod issues to `{ fieldPath: firstMessage }`. */
export function formatZodIssues(issues) {
  const fields = {};
  for (const issue of issues) {
    const key = issue.path.length ? issue.path.join('.') : '_root';
    fields[key] ??= issue.message;
  }
  return fields;
}

/**
 * Validate request parts with Zod schemas.
 * Parsed (trimmed / coerced) values are exposed on `req.validated.{params,query,body}`
 * and `req.body` is replaced with the parsed body. (Express 5 makes `req.query`
 * read-only, hence `req.validated`.)
 *
 * @param {{ params?: import('zod').ZodType, query?: import('zod').ZodType, body?: import('zod').ZodType }} schemas
 */
export function validate(schemas) {
  return (req, _res, next) => {
    req.validated ??= {};
    for (const part of ['params', 'query', 'body']) {
      const schema = schemas[part];
      if (!schema) continue;
      const result = schema.safeParse(req[part] ?? {});
      if (!result.success) {
        throw ApiError.validation('Please correct the highlighted fields.', formatZodIssues(result.error.issues));
      }
      req.validated[part] = result.data;
      if (part === 'body') req.body = result.data;
    }
    next();
  };
}
