import { Schema } from 'effect';

/** Whether a text is written as `pattern` says. Told to the spec too, which Effect does not do by itself. */
export const isWrittenAs = ({ pattern, message }: { readonly pattern: RegExp; readonly message: string }) => Schema.isPattern(pattern, { message, toJsonSchema: () => ({ pattern: pattern.source }) });
