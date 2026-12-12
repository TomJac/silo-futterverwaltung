import SwiftUI

struct DashboardView: View {
    @EnvironmentObject private var settings: AppSettings
    @FetchRequest(sortDescriptors: [SortDescriptor(\.sortIndex)]) private var silos: FetchedResults<Silo>
    @FetchRequest(sortDescriptors: [SortDescriptor(\.date, order: .reverse)]) private var mixes: FetchedResults<Mix>
    @State private var showNewMix = false
    @State private var showNewDelivery = false

    private let columns = [GridItem(.adaptive(minimum: 300), spacing: 16)]

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVGrid(columns: columns, spacing: 16) {
                    ForEach(silos) { silo in SiloCard(silo: silo, forecast: ForecastService.forecast(for: silo, windowDays: settings.forecastWindowDays), windowDays: settings.forecastWindowDays) }
                }
                .padding()

                VStack(alignment: .leading, spacing: 8) {
                    Text("Letzte Mischungen").font(.headline)
                    ForEach(mixes.prefix(5)) { MixRow(mix: $0) }
                    if mixes.isEmpty { Text("Noch keine Mischungen erfasst.").foregroundStyle(.secondary) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding()
            }
            .overlay {
                if silos.isEmpty {
                    ContentUnavailableView {
                        Label("Noch kein Betrieb eingerichtet", systemImage: "cylinder.split.1x2")
                    } description: {
                        Text("Betriebsleiter: Silos anlegen und danach unter Einstellungen Mitarbeiter einladen.\nMitarbeiter: den per Nachricht erhaltenen Einladungslink öffnen, die Daten erscheinen dann automatisch.")
                    } actions: {
                        Button("Betrieb mit 2 Silos einrichten") { PersistenceController.shared.ensureDefaultSilos() }
                            .buttonStyle(.borderedProminent)
                    }
                }
            }
            .navigationTitle("Übersicht")
            .toolbar {
                Button { showNewDelivery = true } label: { Label("Lieferung", systemImage: "shippingbox") }
                Button { showNewMix = true } label: { Label("Mischung", systemImage: "plus.circle.fill") }
            }
            .sheet(isPresented: $showNewMix) { MixFormView() }
            .sheet(isPresented: $showNewDelivery) { DeliveryFormView() }
        }
    }
}

struct SiloCard: View {
    @ObservedObject var silo: Silo
    let forecast: SiloForecast
    let windowDays: Int

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(silo.displayName).font(.title2.bold())
                Spacer()
                if forecast.needsOrderNow {
                    Label("Bestellen", systemImage: "exclamationmark.triangle.fill").foregroundStyle(.orange).font(.subheadline.bold())
                }
            }
            if let feed = silo.feedType, !feed.isEmpty { Text(feed).foregroundStyle(.secondary) }
            Gauge(value: silo.fillRatio) {
                Text("Füllstand")
            } currentValueLabel: {
                Text("\(forecast.stockKg.kgText) von \(silo.capacityKg.kgText)")
            }
            .tint(silo.fillRatio < 0.25 ? .red : silo.fillRatio < 0.5 ? .orange : .green)

            Grid(alignment: .leading, horizontalSpacing: 12, verticalSpacing: 4) {
                GridRow { Text("Verbrauch/Tag").foregroundStyle(.secondary); Text(forecast.avgDailyKg.kgText) }
                GridRow {
                    Text("Leer am").foregroundStyle(.secondary)
                    Text(forecast.emptyDate.map { "\($0.formatted(date: .abbreviated, time: .omitted)) (\(Int(forecast.daysLeft ?? 0)) Tage)" } ?? "–")
                }
                GridRow {
                    Text("Bestellen bis").foregroundStyle(.secondary)
                    Text(forecast.orderByDate?.formatted(date: .abbreviated, time: .omitted) ?? "–")
                        .foregroundStyle(forecast.needsOrderNow ? .orange : .primary)
                }
            }
            .font(.subheadline)
            Text("Prognose aus dem Ø-Verbrauch der letzten \(windowDays) Tage").font(.caption).foregroundStyle(.secondary)
        }
        .padding()
        .background(.background.secondary, in: RoundedRectangle(cornerRadius: 16))
    }
}
