import Foundation

struct SiloForecast {
    let stockKg: Double
    let avgDailyKg: Double
    /// Datum, an dem das Silo voraussichtlich leer ist (nil = kein Verbrauch).
    let emptyDate: Date?
    /// Spätestes Bestelldatum: Meldebestand erreicht bzw. Leer-Datum minus Lieferzeit.
    let orderByDate: Date?
    var daysLeft: Double? { avgDailyKg > 0 ? stockKg / avgDailyKg : nil }
    var needsOrderNow: Bool { orderByDate.map { $0 <= .now } ?? false }
}

enum ForecastService {
    /// Durchschnittlicher Tagesverbrauch aus den Entnahmen der letzten `windowDays` Tage.
    static func averageDailyUsage(of silo: Silo, windowDays: Int, now: Date = .now) -> Double {
        let from = Calendar.current.date(byAdding: .day, value: -windowDays, to: now)!
        let used = silo.componentList
            .filter { ($0.mix?.date ?? .distantPast) >= from }
            .reduce(0) { $0 + $1.amountKg }
        // Bei jungen Daten nur den tatsächlich vorhandenen Zeitraum ansetzen.
        let firstUse = silo.componentList.compactMap { $0.mix?.date }.filter { $0 >= from }.min()
        guard let firstUse else { return 0 }
        let days = max(1, now.timeIntervalSince(min(firstUse, now)) / 86_400)
        return used / max(days, 1)
    }

    static func forecast(for silo: Silo, windowDays: Int, now: Date = .now) -> SiloForecast {
        let stock = silo.currentStockKg
        let avg = averageDailyUsage(of: silo, windowDays: windowDays, now: now)
        guard avg > 0 else {
            return SiloForecast(stockKg: stock, avgDailyKg: 0, emptyDate: nil,
                                orderByDate: stock <= silo.reorderThresholdKg ? now : nil)
        }
        let emptyDate = now.addingTimeInterval(stock / avg * 86_400)
        let thresholdDate = now.addingTimeInterval(max(0, stock - silo.reorderThresholdKg) / avg * 86_400)
        let leadDate = emptyDate.addingTimeInterval(-Double(silo.leadTimeDays) * 86_400)
        return SiloForecast(stockKg: stock, avgDailyKg: avg, emptyDate: emptyDate,
                            orderByDate: min(thresholdDate, leadDate))
    }

    /// Tagesverbrauch pro Stall für die Statistik.
    static func dailyUsagePerStable(mixes: [Mix], days: Int, now: Date = .now) -> [(day: Date, stable: Stable, kg: Double)] {
        let cal = Calendar.current
        let from = cal.startOfDay(for: cal.date(byAdding: .day, value: -(days - 1), to: now)!)
        var buckets: [Date: [Stable: Double]] = [:]
        for mix in mixes {
            guard let d = mix.date, d >= from else { continue }
            let day = cal.startOfDay(for: d)
            for f in mix.feedingList { buckets[day, default: [:]][f.stableValue, default: 0] += f.amountKg }
        }
        var result: [(Date, Stable, Double)] = []
        for i in 0..<days {
            let day = cal.date(byAdding: .day, value: i, to: from)!
            for s in Stable.allCases { result.append((day, s, buckets[day]?[s] ?? 0)) }
        }
        return result
    }
}
