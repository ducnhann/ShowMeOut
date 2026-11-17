// A model call that could not be made at all, told apart from a bug in the turn, so the shopper reads why the
// assistant is silent instead of a blank "could not finish" and still knows what does work.
export class ModelUnavailableError extends Error {
  constructor(readonly reason: 'quota' | 'busy', readonly retryAfter?: string) {
    super(`model_${reason}`);
  }

  // What the shopper sees. It names the limit, not the provider or the key, and always points at the paths that still work.
  get shopperMessage(): string {
    if (this.reason === 'quota') {
      return `The shopping assistant has used up its model quota for today${this.retryAfter ? `, which frees up in about ${this.retryAfter}` : ''}. Direct search and the Category button still work.`;
    }
    return 'The shopping assistant is busy right now. Send the same message again, or shop with direct search and the Category button.';
  }
}

// Google reports both an exhausted day and a one-minute burst against the same free-tier metric, so only the
// stated period tells them apart: a burst clears on its own and is worth retrying, a spent day is not.
export function dailyQuotaSpent(detail: string): boolean {
  return /per day|PerDay/i.test(detail);
}

export function retryAfter(detail: string): string | undefined {
  const match = detail.match(/Please retry in ((?:\d+h)?(?:\d+m)?)/);
  return match?.[1] || undefined;
}
