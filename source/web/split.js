export const shiftWeights = [31, 33, 36];

export function splitDailyQuantity(total, shifts) {
  if (!Number.isSafeInteger(total) || shifts.length === 0 || total < shifts.length) return [];
  const totalWeight = shifts.reduce((sum, shift) => sum + shiftWeights[shift], 0);
  const remainderShift = shifts.includes(1) ? 1 : shifts.at(-1);
  function distribute(multiple) {
    let remaining = total;
    let otherShifts = shifts.length - 1;
    const amounts = shifts.map(shift => {
      if (shift === remainderShift) return 0;
      const share = total * (shiftWeights[shift] / totalWeight);
      const rounded = Math.round(share / multiple) * multiple;
      const amount = multiple === 1 ? Math.min(Math.max(1, rounded), remaining - otherShifts) : rounded;
      remaining -= amount;
      otherShifts--;
      return amount;
    });
    amounts[shifts.indexOf(remainderShift)] = remaining;
    return amounts;
  }
  const rounded = distribute(5);
  return rounded.every(amount => amount >= 1) ? rounded : distribute(1);
}
