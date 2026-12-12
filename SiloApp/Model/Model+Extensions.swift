import CoreData

enum Stable: String, CaseIterable, Identifiable {
    case alt = "alt", neu = "neu"
    var id: String { rawValue }
    var title: String { self == .alt ? "Alter Stall" : "Neuer Stall" }
}

extension Silo {
    var displayName: String { name ?? "Silo" }
    var deliveryList: [Delivery] { (deliveries as? Set<Delivery> ?? []).sorted { ($0.date ?? .distantPast) > ($1.date ?? .distantPast) } }
    var componentList: [MixComponent] { Array(components as? Set<MixComponent> ?? []) }
    var correctionList: [StockCorrection] { (corrections as? Set<StockCorrection> ?? []).sorted { ($0.date ?? .distantPast) < ($1.date ?? .distantPast) } }

    /// Bestand = letzte Inventur (falls vorhanden) + Lieferungen danach − Entnahmen in den Mischer danach.
    var currentStockKg: Double { stock(at: .now) }

    func stock(at date: Date) -> Double {
        let lastCorrection = correctionList.last { ($0.date ?? .distantPast) <= date }
        let start = lastCorrection?.date ?? .distantPast
        let base = lastCorrection?.measuredKg ?? 0
        let delivered = deliveryList
            .filter { let d = $0.date ?? .distantPast; return d > start && d <= date }
            .reduce(0) { $0 + $1.amountKg }
        let used = componentList
            .filter { let d = $0.mix?.date ?? .distantPast; return d > start && d <= date }
            .reduce(0) { $0 + $1.amountKg }
        return max(0, base + delivered - used)
    }

    var fillRatio: Double { capacityKg > 0 ? min(1, currentStockKg / capacityKg) : 0 }
}

extension Mix {
    var componentList: [MixComponent] { (components as? Set<MixComponent> ?? []).sorted { ($0.silo?.sortIndex ?? 0) < ($1.silo?.sortIndex ?? 0) } }
    var additiveList: [Additive] { (additives as? Set<Additive> ?? []).sorted { ($0.name ?? "") < ($1.name ?? "") } }
    var feedingList: [Feeding] { (feedings as? Set<Feeding> ?? []).sorted { ($0.stable ?? "") < ($1.stable ?? "") } }
    var totalKg: Double { componentList.reduce(0) { $0 + $1.amountKg } }
    func fedKg(_ stable: Stable) -> Double { feedingList.filter { $0.stable == stable.rawValue }.reduce(0) { $0 + $1.amountKg } }
}

extension Feeding {
    var stableValue: Stable { Stable(rawValue: stable ?? "") ?? .alt }
}

extension Double {
    /// 12.345 kg -> "12,3 t", 850 kg -> "850 kg"
    var kgText: String {
        if abs(self) >= 1000 { return (self / 1000).formatted(.number.precision(.fractionLength(1))) + " t" }
        return self.formatted(.number.precision(.fractionLength(0))) + " kg"
    }
}
