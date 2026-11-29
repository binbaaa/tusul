export const assets = [
  ["SPY", "SPDR S&P 500 ETF", "etf", "NYSE Arca"],
  ["NVDA", "NVIDIA", "stock", "NASDAQ"],
  ["AAPL", "Apple", "stock", "NASDAQ"],
  ["MSFT", "Microsoft", "stock", "NASDAQ"],
  ["GOOGL", "Alphabet", "stock", "NASDAQ"],
  ["AMZN", "Amazon", "stock", "NASDAQ"],
  ["META", "Meta Platforms", "stock", "NASDAQ"],
  ["BTC", "Bitcoin", "coin", "Coinbase"],
  ["ETH", "Ethereum", "coin", "Coinbase"],
  ["SOL", "Solana", "coin", "Coinbase"],
  ["XRP", "XRP", "coin", "Coinbase"],
  ["DOGE", "Dogecoin", "coin", "Coinbase"],
  ["USD", "АНУ-ын доллар", "fx", "Frankfurter"],
  ["EUR", "Евро", "fx", "Frankfurter"],
  ["CNY", "Хятадын юань", "fx", "Frankfurter"],
  ["JPY", "Японы иен", "fx", "Frankfurter"],
  ["KRW", "БНСУ-ын вон", "fx", "Frankfurter"],
  ["AUD", "Австрали доллар", "fx", "Frankfurter"]
].map(([id, name, kind, venue]) => ({id, name, kind, venue, unit: kind === "fx" ? "MNT" : "USD"}));
export const currencies = assets.filter(a => a.kind === "fx");
export const dateISO = t => new Date(t).toISOString().slice(0, 10);
