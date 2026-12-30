import { Effect, Schema } from 'effect';

/** Reads `value` by `schema`: gives 'read', or the message it was refused with. */
export const readsAs = ({ schema, value }: { readonly schema: Schema.Codec<unknown>; readonly value: unknown }): string =>
	Effect.runSync(
		Schema.decodeUnknownEffect(schema)(value, { onExcessProperty: 'error' }).pipe(
			Effect.match({ onSuccess: () => 'read', onFailure: ({ message }) => message }),
		),
	);
