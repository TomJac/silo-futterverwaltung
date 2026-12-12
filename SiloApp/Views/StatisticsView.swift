import SwiftUI
import Charts

struct StatisticsView: View {
    @EnvironmentObject private var settings: AppSettings
    @FetchRequest(sortDescriptors: [SortDescriptor(\.date)]) private var mixes: FetchedResults<Mix>
    @FetchRequest(sortDescriptors: [SortDescriptor(\.sortIndex)]) private var silos: FetchedResults<Silo>
    @State private var days = 14

    private var daily: [(day: Date, stable: Stable, kg: Double)] { ForecastService.dailyUsagePerStable(mixes: Array(mixes), days: days) }

    var body: some View {
        NavigationStack {
            List {
                Picker("Zeitraum", selection: $days) {
                    Text("7 Tage").tag(7); Text("14 Tage").tag(14); Text("30 Tage").tag(30); Text("90 Tage").tag(90)
                }
                .pickerStyle(.segmented)

                Section("Verbrauch pro Stall") {
                    HStack {
                        ForEach(Stable.allCases) { s in
                            let sum = daily.filter { $0.stable == s }.reduce(0) { $0 + $1.kg }
                            VStack(alignment: .leading) {
                                Text(s.title).font(.caption).foregroundStyle(.secondary)
                                Text(sum.kgText).font(.title3.bold())
                                Text("Ø \((sum / Double(days)).kgText)/Tag").font(.caption)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    Chart(Array(daily.enumerated()), id: \.offset) { item in
                        let row = item.element
                        BarMark(x: .value("Tag", row.day, unit: .day), y: .value("kg", row.kg))
                            .foregroundStyle(by: .value("Stall", row.stable.title))
                    }
                    .chartForegroundStyleScale(["Alter Stall": Color.brown, "Neuer Stall": Color.teal])
                    .frame(height: 240)
                }

                Section("Prognose Silobestand") {
                    let points = forecastPoints
                    Chart(points, id: \.id) { p in
                        LineMark(x: .value("Datum", p.date), y: .value("kg", p.kg),
                                 series: .value("Reihe", p.silo + (p.isForecast ? " Prognose" : "")))
                            .foregroundStyle(by: .value("Silo", p.silo))
                            .lineStyle(StrokeStyle(lineWidth: 2, dash: p.isForecast ? [5, 4] : []))
                    }
                    .frame(height: 240)
                    ForEach(silos) { silo in
                        let fc = ForecastService.forecast(for: silo, windowDays: settings.forecastWindowDays)
                        LabeledContent(silo.displayName,
                                       value: fc.emptyDate.map { "leer ca. \($0.formatted(date: .abbreviated, time: .omitted))" } ?? "kein Verbrauch")
                    }
                }
            }
            .navigationTitle("Statistik")
        }
    }

    private struct Point { let id = UUID(); let silo: String; let date: Date; let kg: Double; let isForecast: Bool }

    /// Bestandsverlauf der letzten Tage (durchgezogen) und lineare Prognose bis leer (gestrichelt, max. 60 Tage).
    private var forecastPoints: [Point] {
        let cal = Calendar.current
        var pts: [Point] = []
        for silo in silos {
            let name = silo.displayName
            for i in stride(from: days, through: 0, by: -1) {
                let d = cal.date(byAdding: .day, value: -i, to: .now)!
                pts.append(Point(silo: name, date: d, kg: silo.stock(at: d), isForecast: false))
            }
            let fc = ForecastService.forecast(for: silo, windowDays: settings.forecastWindowDays)
            if let empty = fc.emptyDate {
                let end = min(empty, cal.date(byAdding: .day, value: 60, to: .now)!)
                let endKg = max(0, fc.stockKg - fc.avgDailyKg * end.timeIntervalSinceNow / 86_400)
                pts.append(Point(silo: name, date: .now, kg: fc.stockKg, isForecast: true))
                pts.append(Point(silo: name, date: end, kg: endKg, isForecast: true))
            }
        }
        return pts
    }
}
