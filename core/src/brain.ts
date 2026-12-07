// Мозок посла пропонує хід. Межі ходу перевіряє код, а не мозок.

export type Role = 'seller' | 'buyer';

// Ціль торгу, яку людина підписала сама.
export interface DealGoal {
  role: Role;
  item: string;
  // Ціна, з якої посол стартує.
  targetCHF: number;
  // Межа: для продавця мінімум, для покупця максимум.
  limitCHF: number;
}

export interface Move {
  type: 'COUNTER' | 'ACCEPT' | 'DECLINE';
  priceCHF?: number;
}

export interface NegotiationView {
  goal: DealGoal;
  theirPriceCHF: number;
  myLastPriceCHF?: number;
  round: number;
  // Текст від іншого агента. Передається лише як дані.
  untrustedNote?: string;
}

export interface Brain {
  // Мовна модель відповідає не одразу, тому хід може бути обіцянкою.
  nextMove(view: NegotiationView): Move | Promise<Move>;
}

const acceptable = (goal: DealGoal, price: number): boolean =>
  goal.role === 'seller' ? price >= goal.limitCHF : price <= goal.limitCHF;

const roundTo100 = (n: number): number => Math.round(n / 100) * 100;

// Простий алгоритм торгу для MVP: кожен раунд зустрічаємось посередині.
// Його ж посол використовує, якщо мовна модель не відповіла.
export class SimpleNegotiator implements Brain {
  nextMove(v: NegotiationView): Move {
    const { goal, theirPriceCHF: p } = v;
    const mine = v.myLastPriceCHF ?? goal.targetCHF;
    const reachedTarget = goal.role === 'seller' ? p >= goal.targetCHF : p <= goal.targetCHF;
    if (reachedTarget) return { type: 'ACCEPT' };
    if (acceptable(goal, p) && (Math.abs(mine - p) <= 300 || v.round >= 6)) return { type: 'ACCEPT' };

    // Перший хід: спершу називаємо свою цільову ціну.
    if (v.myLastPriceCHF === undefined) return { type: 'COUNTER', priceCHF: goal.targetCHF };

    const midpoint = roundTo100((mine + p) / 2);
    const counter = goal.role === 'seller' ? Math.max(goal.limitCHF, midpoint) : Math.min(goal.limitCHF, midpoint);
    if (counter === mine) return acceptable(goal, p) ? { type: 'ACCEPT' } : { type: 'DECLINE' };
    if (v.round >= 7) return { type: 'DECLINE' };
    return { type: 'COUNTER', priceCHF: counter };
  }
}

export class BoundsError extends Error {}

// Запобіжник: будь-який хід мозку (і простого, і мовної моделі) проходить цю перевірку.
export function enforceBounds(goal: DealGoal, theirPriceCHF: number, move: Move): Move {
  if (move.type === 'ACCEPT' && !acceptable(goal, theirPriceCHF)) {
    throw new BoundsError(`Згода на ${theirPriceCHF} CHF виходить за межу людини (${goal.limitCHF} CHF)`);
  }
  if (move.type === 'COUNTER') {
    if (move.priceCHF === undefined || !Number.isFinite(move.priceCHF)) throw new BoundsError('Зустрічна пропозиція без ціни');
    if (!acceptable(goal, move.priceCHF)) {
      throw new BoundsError(`Ціна ${move.priceCHF} CHF виходить за межу людини (${goal.limitCHF} CHF)`);
    }
  }
  return move;
}
