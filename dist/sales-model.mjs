export const salesLimits = Object.freeze({orders: 120_000, ticket: 10_000, cost: 10_000, fee: 100, rent: 10_000_000});

const inRange = (value, max) => Number.isFinite(value) && value >= 0 && value <= max;
const pair = (value, valid) => Array.isArray(value) && value.length === 2 && valid(value[0]) && valid(value[1]);
const hundredths = value => Math.round(value * 100);
const basisPointsPerUnit = 10_000;
const microdollarsPerDollar = 1_000_000;
const dollarsRoundedToCents = amount => Math.round(amount / basisPointsPerUnit) / 100;

function roundOutcome(amounts) {
  const monthly = amounts.map(amount => Math.sign(amount) * Math.round(Math.abs(amount) / microdollarsPerDollar) || 0);
  const [left, right] = monthly;
  const winner = left === right ? null : Number(right > left);
  return {monthly, winner};
}

const contribution = ({revenue, variableCosts, fees}) => revenue - variableCosts - fees;
const afterRent = (amounts, rents) => roundOutcome(amounts.map((amount, index) => amount - rents[index]));

function costBreakdown(sites, rents) {
  return sites.map(({orders, revenue, variableCosts, fees}, index) => ({
    orders,
    revenue: dollarsRoundedToCents(revenue),
    variableCosts: dollarsRoundedToCents(variableCosts),
    fees: dollarsRoundedToCents(fees),
    rent: dollarsRoundedToCents(rents[index]),
  }));
}

/**
 * Compare monthly contribution, each channel on its own after rent, and the
 * combined case after one rent. Amounts use cents and fees use basis points.
 * The breakdown shows rounded cents. The comparison uses unrounded monthly sums.
 */
export function compareSalesMix(inputs) {
  const {channels, rents} = inputs ?? {};
  if (!Array.isArray(channels) || channels.length !== 3 || !pair(rents, rent => inRange(rent, salesLimits.rent))) return null;

  const results = [];
  const contributions = [];
  const channelBreakdowns = [];
  const monthlyRents = rents.map(rent => Math.round(rent * microdollarsPerDollar));
  const totals = monthlyRents.map(() => ({orders: 0, revenue: 0, variableCosts: 0, fees: 0}));
  for (const channel of channels) {
    const {orders, ticket, cost, fee} = channel ?? {};
    if (!pair(orders, order => Number.isInteger(order) && inRange(order, salesLimits.orders)) ||
        !inRange(ticket, salesLimits.ticket) || !inRange(cost, salesLimits.cost) || !inRange(fee, salesLimits.fee)) return null;

    // One cent times one basis point is one microdollar.
    const ticketCents = hundredths(ticket);
    const costCents = hundredths(cost);
    const feeBasisPoints = hundredths(fee);
    const channelCosts = orders.map((count, index) => {
      const revenue = count * ticketCents * basisPointsPerUnit;
      const variableCosts = count * costCents * basisPointsPerUnit;
      const fees = count * ticketCents * feeBasisPoints;
      totals[index].orders += count;
      totals[index].revenue += revenue;
      totals[index].variableCosts += variableCosts;
      totals[index].fees += fees;
      return {orders: count, revenue, variableCosts, fees};
    });
    const earned = channelCosts.map(contribution);
    contributions.push(roundOutcome(earned));
    results.push(afterRent(earned, monthlyRents));
    channelBreakdowns.push(costBreakdown(channelCosts, monthlyRents));
  }
  return {
    channels: results,
    contributions,
    total: afterRent(totals.map(contribution), monthlyRents),
    breakdown: costBreakdown(totals, monthlyRents),
    channelBreakdowns,
  };
}
