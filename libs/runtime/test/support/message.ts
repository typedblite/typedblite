/** A diagnostic's `message` is `string | MarkupContent` in the type; the runtime's are always strings. Specs read it as text. */
export const messageOf = (message: string | { readonly value: string }): string => (typeof message === 'string' ? message : message.value);
