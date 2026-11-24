export function optimisticStageMove(deals, dealId, stage) {
  return deals.map((deal) => deal._id === dealId
    ? { ...deal, stage, status: stage.outcome === 'won' ? 'Won' : stage.outcome === 'lost' ? 'Lost' : 'Open', probability: stage.probability, version: (deal.version || 0) + 1 }
    : deal);
}

export function rollbackStageMove(deals, originalDeal) {
  if (!originalDeal) return deals;
  return deals.map((deal) => deal._id === originalDeal._id ? originalDeal : deal);
}
