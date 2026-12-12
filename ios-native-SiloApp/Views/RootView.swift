import SwiftUI
import CoreData

struct RootView: View {
    @EnvironmentObject private var settings: AppSettings
    @Environment(\.managedObjectContext) private var ctx
    @FetchRequest(sortDescriptors: [SortDescriptor(\.sortIndex)]) private var silos: FetchedResults<Silo>

    var body: some View {
        TabView {
            DashboardView().tabItem { Label("Übersicht", systemImage: "cylinder.split.1x2") }
            MixListView().tabItem { Label("Mischungen", systemImage: "arrow.triangle.merge") }
            DeliveryListView().tabItem { Label("Lieferungen", systemImage: "shippingbox") }
            StatisticsView().tabItem { Label("Statistik", systemImage: "chart.bar") }
            SettingsView().tabItem { Label("Einstellungen", systemImage: "gearshape") }
        }
        .sheet(isPresented: .constant(settings.userName.isEmpty)) { UserNameSheet() }
        // Bei jeder (auch per iCloud synchronisierten) Änderung Erinnerungen neu planen.
        .onReceive(NotificationCenter.default.publisher(for: .NSManagedObjectContextObjectsDidChange, object: ctx)) { _ in
            ReorderNotifier.reschedule(silos: Array(silos), windowDays: settings.forecastWindowDays)
        }
    }
}

private struct UserNameSheet: View {
    @EnvironmentObject private var settings: AppSettings
    @State private var name = ""
    var body: some View {
        NavigationStack {
            Form {
                Section("Wer benutzt dieses Gerät?") {
                    TextField("Name", text: $name).textContentType(.name)
                }
                Text("Der Name wird bei jeder Lieferung und Mischung protokolliert.").font(.footnote).foregroundStyle(.secondary)
            }
            .navigationTitle("Willkommen")
            .toolbar { Button("Weiter") { settings.userName = name.trimmingCharacters(in: .whitespaces) }.disabled(name.trimmingCharacters(in: .whitespaces).isEmpty) }
        }
        .interactiveDismissDisabled()
    }
}
