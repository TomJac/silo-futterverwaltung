import SwiftUI
import CoreData

struct MixRow: View {
    @ObservedObject var mix: Mix
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack {
                Text(mix.date?.formatted(date: .abbreviated, time: .shortened) ?? "").font(.headline)
                Spacer()
                Text(mix.totalKg.kgText).bold()
            }
            Text(mix.componentList.map { "\($0.silo?.displayName ?? "?"): \($0.amountKg.kgText)" }.joined(separator: " + "))
                .font(.subheadline)
            Text(Stable.allCases.filter { mix.fedKg($0) > 0 }.map { "\($0.title): \(mix.fedKg($0).kgText)" }.joined(separator: " · ")
                 + (mix.additiveList.isEmpty ? "" : " · +\(mix.additiveList.count) Zusatzstoff(e)"))
                .font(.caption).foregroundStyle(.secondary)
        }
    }
}

struct MixListView: View {
    @Environment(\.managedObjectContext) private var ctx
    @FetchRequest(sortDescriptors: [SortDescriptor(\.date, order: .reverse)]) private var mixes: FetchedResults<Mix>
    @State private var showNew = false

    var body: some View {
        NavigationStack {
            List {
                ForEach(mixes) { mix in
                    NavigationLink { MixDetailView(mix: mix) } label: { MixRow(mix: mix) }
                }
                .onDelete { idx in idx.map { mixes[$0] }.forEach(ctx.delete); try? ctx.save() }
            }
            .overlay { if mixes.isEmpty { ContentUnavailableView("Keine Mischungen", systemImage: "arrow.triangle.merge") } }
            .navigationTitle("Mischprotokoll")
            .toolbar { Button { showNew = true } label: { Label("Neue Mischung", systemImage: "plus") } }
            .sheet(isPresented: $showNew) { MixFormView() }
        }
    }
}

struct MixDetailView: View {
    @ObservedObject var mix: Mix
    var body: some View {
        Form {
            Section {
                LabeledContent("Datum", value: mix.date?.formatted(date: .long, time: .shortened) ?? "–")
                LabeledContent("Erfasst von", value: mix.createdBy ?? "–")
                LabeledContent("Gesamt", value: mix.totalKg.kgText)
            }
            Section("Aus Silos") { ForEach(mix.componentList) { LabeledContent($0.silo?.displayName ?? "?", value: $0.amountKg.kgText) } }
            if !mix.additiveList.isEmpty {
                Section("Zusatzstoffe") {
                    ForEach(mix.additiveList) { a in
                        LabeledContent(a.name ?? "", value: "\(a.amount.formatted()) \(a.unit ?? "")" + ((a.batch ?? "").isEmpty ? "" : " · Charge \(a.batch!)"))
                    }
                }
            }
            Section("Fütterung") { ForEach(mix.feedingList) { LabeledContent($0.stableValue.title, value: $0.amountKg.kgText) } }
            if let note = mix.note, !note.isEmpty { Section("Notiz") { Text(note) } }
        }
        .navigationTitle("Mischung")
    }
}

/// Erfassung einer Mischung: Entnahme aus einem oder beiden Silos (Waage am Mischer),
/// optionale Zusatzstoffe, Aufteilung auf Alter/Neuer Stall.
struct MixFormView: View {
    @Environment(\.managedObjectContext) private var ctx
    @Environment(\.dismiss) private var dismiss
    @EnvironmentObject private var settings: AppSettings
    @FetchRequest(sortDescriptors: [SortDescriptor(\.sortIndex)]) private var silos: FetchedResults<Silo>

    struct AdditiveDraft: Identifiable { let id = UUID(); var name = ""; var amount: Double?; var unit = "kg"; var batch = "" }

    @State private var date = Date.now
    @State private var amounts: [NSManagedObjectID: Double] = [:]
    @State private var additives: [AdditiveDraft] = []
    @State private var feedAlt: Double?
    @State private var feedNeu: Double?
    @State private var note = ""

    private var total: Double { amounts.values.reduce(0, +) }
    private var fedTotal: Double { (feedAlt ?? 0) + (feedNeu ?? 0) }

    var body: some View {
        NavigationStack {
            Form {
                DatePicker("Zeitpunkt", selection: $date)

                Section {
                    ForEach(silos) { silo in
                        HStack {
                            VStack(alignment: .leading) {
                                Text(silo.displayName)
                                Text("Bestand \(silo.currentStockKg.kgText)").font(.caption).foregroundStyle(.secondary)
                            }
                            Spacer()
                            TextField("0", value: binding(for: silo), format: .number)
                                .keyboardType(.decimalPad).multilineTextAlignment(.trailing).frame(width: 110)
                            Text("kg").foregroundStyle(.secondary)
                        }
                    }
                    LabeledContent("Gesamt", value: total.kgText).bold()
                } header: { Text("Entnahme in den Mischer") } footer: { Text("Gewicht laut Mischerwaage. Für Mischungen aus beiden Silos beide Werte eintragen.") }

                Section("Zusatzstoffe (optional)") {
                    ForEach($additives) { $a in
                        VStack {
                            TextField("Bezeichnung", text: $a.name)
                            HStack {
                                TextField("Menge", value: $a.amount, format: .number).keyboardType(.decimalPad)
                                Picker("", selection: $a.unit) { ForEach(["kg", "g", "l", "ml"], id: \.self) { Text($0) } }.labelsHidden().fixedSize()
                                TextField("Charge", text: $a.batch)
                            }
                        }
                    }
                    .onDelete { additives.remove(atOffsets: $0) }
                    Button { additives.append(AdditiveDraft()) } label: { Label("Zusatzstoff hinzufügen", systemImage: "plus") }
                }

                Section {
                    stableField(.alt, value: $feedAlt)
                    stableField(.neu, value: $feedNeu)
                    Button("Alles in Alten Stall") { feedAlt = total; feedNeu = nil }
                    Button("Alles in Neuen Stall") { feedNeu = total; feedAlt = nil }
                } header: { Text("Fütterung") } footer: {
                    if fedTotal > 0 && abs(fedTotal - total) > 1 {
                        Text("Gefüttert \(fedTotal.kgText), gemischt \(total.kgText).").foregroundStyle(.orange)
                    }
                }

                Section("Notiz") { TextField("optional", text: $note, axis: .vertical) }
            }
            .navigationTitle("Neue Mischung")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Abbrechen") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Speichern", action: save).disabled(total <= 0 || fedTotal <= 0) }
            }
        }
    }

    private func binding(for silo: Silo) -> Binding<Double?> {
        Binding(get: { amounts[silo.objectID] }, set: { amounts[silo.objectID] = $0 })
    }

    private func stableField(_ stable: Stable, value: Binding<Double?>) -> some View {
        HStack {
            Text(stable.title)
            Spacer()
            TextField("0", value: value, format: .number).keyboardType(.decimalPad).multilineTextAlignment(.trailing).frame(width: 110)
            Text("kg").foregroundStyle(.secondary)
        }
    }

    private func save() {
        let p = PersistenceController.shared
        let mix = p.insert(Mix.self, in: ctx)
        mix.id = UUID(); mix.date = date; mix.createdBy = settings.userName; mix.createdAt = .now
        mix.note = note.isEmpty ? nil : note
        for silo in silos {
            guard let kg = amounts[silo.objectID], kg > 0 else { continue }
            let c = p.insert(MixComponent.self, in: ctx)
            c.id = UUID(); c.amountKg = kg; c.silo = silo; c.mix = mix
        }
        for a in additives where !a.name.isEmpty {
            let add = p.insert(Additive.self, in: ctx)
            add.id = UUID(); add.name = a.name; add.amount = a.amount ?? 0; add.unit = a.unit
            add.batch = a.batch.isEmpty ? nil : a.batch; add.mix = mix
        }
        for (stable, kg) in [(Stable.alt, feedAlt), (Stable.neu, feedNeu)] {
            guard let kg, kg > 0 else { continue }
            let f = p.insert(Feeding.self, in: ctx)
            f.id = UUID(); f.stable = stable.rawValue; f.amountKg = kg; f.mix = mix
        }
        try? ctx.save()
        dismiss()
    }
}
