// Обмеження частоти: «відро з токенами» на кожну IP-адресу, окремо для реєстрацій.
export interface RateRule {
  // Скільки запитів можна зробити поспіль.
  burst: number;
  // Скільки запитів відновлюється за хвилину.
  perMinute: number;
}

export class RateLimiter {
  private buckets = new Map<string, { tokens: number; at: number }>();
  rule: RateRule;
  clock: () => number;

  constructor(rule: RateRule, clock: () => number = Date.now) {
    this.rule = rule;
    this.clock = clock;
  }

  // true — можна, false — зачекай.
  take(key: string): boolean {
    const now = this.clock();
    const b = this.buckets.get(key) ?? { tokens: this.rule.burst, at: now };
    b.tokens = Math.min(this.rule.burst, b.tokens + ((now - b.at) / 60_000) * this.rule.perMinute);
    b.at = now;
    if (this.buckets.size > 50_000) this.sweep(now);
    if (b.tokens < 1) {
      this.buckets.set(key, b);
      return false;
    }
    b.tokens -= 1;
    this.buckets.set(key, b);
    return true;
  }

  // Повні відра нічого не важать, їх можна забути.
  private sweep(now: number) {
    for (const [k, b] of this.buckets) {
      if (b.tokens + ((now - b.at) / 60_000) * this.rule.perMinute >= this.rule.burst) this.buckets.delete(k);
    }
  }
}
