import SwiftUI
import VisionKit

struct DeliveryListView: View {
    @Environment(\.managedObjectContext) private var ctx
    @FetchRequest(sortDescriptors: [SortDescriptor(\.date, order: .reverse)]) private var deliveries: FetchedResults<Delivery>
    @State private var showNew = false

    var body: some View {
        NavigationStack {
            List {
                ForEach(deliveries) { d in
                    NavigationLink { DeliveryDetailView(delivery: d) } label: {
                        VStack(alignment: .leading) {
                            HStack {
                                Text(d.feedType ?? "Futter").font(.headline)
                                Spacer()
                                Text(d.amountKg.kgText).bold()
                            }
                            Text("\(d.silo?.displayName ?? "–") · \(d.date?.formatted(date: .abbreviated, time: .omitted) ?? "") · \(d.createdBy ?? "")")
                                .font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                }
                .onDelete { idx in idx.map { deliveries[$0] }.forEach(ctx.delete); try? ctx.save() }
            }
            .overlay { if deliveries.isEmpty { ContentUnavailableView("Keine Lieferungen", systemImage: "shippingbox") } }
            .navigationTitle("Lieferungen")
            .toolbar { Button { showNew = true } label: { Label("Neue Lieferung", systemImage: "plus") } }
            .sheet(isPresented: $showNew) { DeliveryFormView() }
        }
    }
}

struct DeliveryDetailView: View {
    @ObservedObject var delivery: Delivery
    var body: some View {
        Form {
            LabeledContent("Silo", value: delivery.silo?.displayName ?? "–")
            LabeledContent("Futtersorte", value: delivery.feedType ?? "–")
            LabeledContent("Menge", value: delivery.amountKg.kgText)
            LabeledContent("Lieferdatum", value: delivery.date?.formatted(date: .long, time: .omitted) ?? "–")
            LabeledContent("Lieferant", value: delivery.supplier ?? "–")
            LabeledContent("Lieferschein-Nr.", value: delivery.noteNumber ?? "–")
            LabeledContent("Erfasst von", value: delivery.createdBy ?? "–")
            if let data = delivery.scanImage, let img = UIImage(data: data) {
                Section("Lieferschein") { Image(uiImage: img).resizable().scaledToFit() }
            }
        }
        .navigationTitle("Lieferung")
    }
}

struct DeliveryFormView: View {
    @Environment(\.managedObjectContext) private var ctx
    @Environment(\.dismiss) private var dismiss
    @EnvironmentObject private var settings: AppSettings
    @FetchRequest(sortDescriptors: [SortDescriptor(\.sortIndex)]) private var silos: FetchedResults<Silo>

    @State private var silo: Silo?
    @State private var feedType = ""
    @State private var amountKg: Double?
    @State private var date = Date.now
    @State private var supplier = ""
    @State private var noteNumber = ""
    @State private var scanImage: UIImage?
    @State private var showScanner = false
    @State private var recognizing = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Button { showScanner = true } label: {
                        Label(scanImage == nil ? "Lieferschein scannen" : "Erneut scannen", systemImage: "doc.viewfinder")
                    }
                    .disabled(!VNDocumentCameraViewControllerSupported)
                    if recognizing { ProgressView("Lieferschein wird gelesen …") }
                    if let scanImage { Image(uiImage: scanImage).resizable().scaledToFit().frame(maxHeight: 200) }
                } footer: { Text("Optional. Erkannte Werte werden unten eingetragen, bitte prüfen.") }

                Section("Lieferung") {
                    Picker("Silo", selection: $silo) {
                        Text("Bitte wählen").tag(Silo?.none)
                        ForEach(silos) { Text($0.displayName).tag(Optional($0)) }
                    }
                    TextField("Futtersorte", text: $feedType)
                    HStack {
                        TextField("Menge", value: $amountKg, format: .number).keyboardType(.decimalPad)
                        Text("kg").foregroundStyle(.secondary)
                    }
                    DatePicker("Lieferdatum", selection: $date, displayedComponents: .date)
                }
                Section("Optional") {
                    TextField("Lieferant", text: $supplier)
                    TextField("Lieferschein-Nr.", text: $noteNumber)
                }
            }
            .navigationTitle("Neue Lieferung")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Abbrechen") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Speichern", action: save).disabled(silo == nil || (amountKg ?? 0) <= 0) }
            }
            .fullScreenCover(isPresented: $showScanner) {
                DocumentScannerView { image in
                    showScanner = false
                    guard let image else { return }
                    scanImage = image
                    recognizing = true
                    Task {
                        let r = await DeliveryNoteParser.recognize(image)
                        if let v = r.amountKg { amountKg = v }
                        if let v = r.date { date = v }
                        if let v = r.feedType { feedType = v }
                        if let v = r.noteNumber { noteNumber = v }
                        if let v = r.supplier, supplier.isEmpty { supplier = v }
                        // Silo anhand der Futtersorte vorschlagen
                        if silo == nil { silo = silos.first { ($0.feedType ?? "").localizedCaseInsensitiveContains(feedType) && !feedType.isEmpty } }
                        recognizing = false
                    }
                }
                .ignoresSafeArea()
            }
            .onAppear { if silo == nil { silo = silos.first } }
            .onChange(of: silo) { _, s in if feedType.isEmpty { feedType = s?.feedType ?? "" } }
        }
    }

    private func save() {
        guard let silo, let amountKg else { return }
        let d = PersistenceController.shared.insert(Delivery.self, in: ctx)
        d.id = UUID()
        d.silo = silo
        d.feedType = feedType
        d.amountKg = amountKg
        d.date = date
        d.supplier = supplier.isEmpty ? nil : supplier
        d.noteNumber = noteNumber.isEmpty ? nil : noteNumber
        d.scanImage = scanImage?.jpegData(compressionQuality: 0.6)
        d.createdBy = settings.userName
        d.createdAt = .now
        if !feedType.isEmpty { silo.feedType = feedType }
        try? ctx.save()
        dismiss()
    }
}

private var VNDocumentCameraViewControllerSupported: Bool { VNDocumentCameraViewController.isSupported }
