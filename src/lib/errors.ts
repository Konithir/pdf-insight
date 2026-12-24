/** Błąd z komunikatem gotowym do pokazania użytkownikowi. */
export class UserError extends Error {
  override name = 'UserError';
}

export function toUserMessage(error: unknown): string {
  return error instanceof UserError
    ? error.message
    : 'Coś poszło nie tak po naszej stronie. Spróbuj ponownie.';
}
