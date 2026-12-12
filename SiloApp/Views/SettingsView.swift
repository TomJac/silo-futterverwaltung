import SwiftUI
import CloudKit
import UIKit

struct SettingsView: View {
    @EnvironmentObject private var settings: AppSettings
    @FetchRequest(sortDescriptors: [SortDescriptor(\.sortIndex)]) private var silos: FetchedResults<Silo>
    @State private var sharing: (CKShare, CKContainer)?
    @State private var shareError: String?

    var body: some View {
        NavigationStack {
            Form {
                Section("Benutzer") {
                    TextField("Name auf diesem Gerät", text: $settings.userName)
                }
                Section("Silos") {
                    ForEach(silos) { silo in NavigationLink(silo.displayName) { SiloSettingsView(silo: silo) } }
                }
                Section {
                    Stepper("Durchschnitt über \(settings.forecastWindowDays) Tage", value: $settings.forecastWindowDays, in: 3...60)
                } header: { Text("Prognose") } footer: { Text("Grundlage für Leer-Datum und Bestell-Erinnerung.") }

                if !PersistenceController.shared.isParticipant {
                    Section {
                        Button {
                            Task {
                                do { sharing = try await PersistenceController.shared.shareForFarm() }
                                catch { shareError = error.localizedDescription }
                            }
                        } label: { Label("Mitarbeiter einladen / verwalten", systemImage: "person.2.badge.plus") }
                        if let shareError { Text(shareError).foregroundStyle(.red).font(.footnote) }
                    } header: { Text("Mehrbenutzer") } footer: {
                        Text("Eingeladene Personen sehen und erfassen alle Silos, Lieferungen und Mischungen mit ihrer eigenen Apple-ID.")
                    }
                }
            }
            .navigationTitle("Einstellungen")
            .sheet(isPresented: Binding(get: { sharing != nil }, set: { if !$0 { sharing = nil } })) {
                if let s = sharing { CloudSharingView(share: s.0, container: s.1) }
            }
        }
    }
}

struct SiloSettingsView: View {
    @Environment(\.managedObjectContext) private var ctx
    @EnvironmentObject private var settings: AppSettings
    @ObservedObject var silo: Silo
    @State private var measured: Double?

    var body: some View {
        Form {
            Section("Stammdaten") {
                TextField("Name", text: Binding($silo.name, replacingNilWith: ""))
                TextField("Aktuelle Futtersorte", text: Binding($silo.feedType, replacingNilWith: ""))
                kgField("Kapazität", value: $silo.capacityKg)
                kgField("Meldebestand", value: $silo.reorderThresholdKg)
                Stepper("Lieferzeit: \(silo.leadTimeDays) Tage", value: $silo.leadTimeDays, in: 0...21)
            }
            Section {
                LabeledContent("Berechneter Bestand", value: silo.currentStockKg.kgText)
                HStack {
                    TextField("Gemessener Bestand", value: $measured, format: .number).keyboardType(.decimalPad)
                    Text("kg").foregroundStyle(.secondary)
                }
                Button("Bestand übernehmen") {
                    guard let measured else { return }
                    let c = PersistenceController.shared.insert(StockCorrection.self, in: ctx)
                    c.id = UUID(); c.date = .now; c.measuredKg = measured; c.createdBy = settings.userName; c.silo = silo
                    try? ctx.save()
                    self.measured = nil
                }
                .disabled(measured == nil)
            } header: { Text("Inventur / Anfangsbestand") } footer: {
                Text("Setzt den Bestand auf den gemessenen Wert, z. B. beim Start oder wenn das Silo leer ist.")
            }
        }
        .navigationTitle(silo.displayName)
        .onDisappear { if ctx.hasChanges { try? ctx.save() } }
    }

    private func kgField(_ title: String, value: Binding<Double>) -> some View {
        HStack {
            Text(title)
            Spacer()
            TextField(title, value: value, format: .number).keyboardType(.decimalPad).multilineTextAlignment(.trailing).frame(width: 120)
            Text("kg").foregroundStyle(.secondary)
        }
    }
}

/// Apples Standard-Dialog zum Einladen und Verwalten von Teilnehmern.
struct CloudSharingView: UIViewControllerRepresentable {
    let share: CKShare
    let container: CKContainer
    func makeUIViewController(context: Context) -> UICloudSharingController {
        let c = UICloudSharingController(share: share, container: container)
        c.availablePermissions = [.allowReadWrite, .allowPrivate]
        return c
    }
    func updateUIViewController(_ uiViewController: UICloudSharingController, context: Context) {}
}

extension Binding where Value == String {
    init(_ source: Binding<String?>, replacingNilWith fallback: String) {
        self.init(get: { source.wrappedValue ?? fallback }, set: { source.wrappedValue = $0 })
    }
}
