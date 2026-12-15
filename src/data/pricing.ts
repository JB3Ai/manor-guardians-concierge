export const PRICING_RATES = {
  vipDailyRateZar: 945,
  dailyDropInRateZar: 455,
  peakFestiveSurchargeRate: 0.25,
  airportTransferTripZar: 450,
  dayTripPerTrip: 840,
  conciergeDrivingHourlyZar: 175,
  conciergeDrivingPerKmZar: 5.60,
  welcomeHomeResetFlatZar: 420,
  preArrivalMaintenanceFlatZar: 595,
  depositPercentage: 0.5,
} as const;

export function formatZarRate(amount: number): string {
  return `R${new Intl.NumberFormat('en-ZA', {
    useGrouping: false,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount)}`;
}
