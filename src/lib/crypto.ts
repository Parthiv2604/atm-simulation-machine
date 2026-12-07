export async function sha256Salted(pin: string, salt: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(`${salt}:${pin}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateSalt(length = 12): string {
  const chars = 'abcdef0123456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

export function computeDispenseBreakdown(
  amount: number,
  cassettes: Record<100 | 50 | 20 | 10, number>
): Record<100 | 50 | 20 | 10, number> | null {
  if (amount <= 0 || amount % 10 !== 0) return null;
  let remaining = amount;
  const denoms: (100 | 50 | 20 | 10)[] = [100, 50, 20, 10];
  const used: Record<100 | 50 | 20 | 10, number> = { 100: 0, 50: 0, 20: 0, 10: 0 };

  for (const d of denoms) {
    const maxNeeded = Math.floor(remaining / d);
    const take = Math.min(maxNeeded, cassettes[d]);
    used[d] = take;
    remaining -= take * d;
  }

  return remaining === 0 ? used : null;
}
