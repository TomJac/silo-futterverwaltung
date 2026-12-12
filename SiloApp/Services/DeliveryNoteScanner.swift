import SwiftUI
import VisionKit
import Vision

/// Ergebnis der Lieferschein-Erkennung; alle Felder optional, der Benutzer prüft vor dem Speichern.
struct ScannedDelivery {
    var image: UIImage?
    var rawText: String = ""
    var amountKg: Double?
    var date: Date?
    var feedType: String?
    var noteNumber: String?
    var supplier: String?
}

/// Dokumentenkamera (VisionKit) als SwiftUI-View.
struct DocumentScannerView: UIViewControllerRepresentable {
    var onFinish: (UIImage?) -> Void

    func makeUIViewController(context: Context) -> VNDocumentCameraViewController {
        let vc = VNDocumentCameraViewController()
        vc.delegate = context.coordinator
        return vc
    }
    func updateUIViewController(_ vc: VNDocumentCameraViewController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(onFinish: onFinish) }

    final class Coordinator: NSObject, VNDocumentCameraViewControllerDelegate {
        let onFinish: (UIImage?) -> Void
        init(onFinish: @escaping (UIImage?) -> Void) { self.onFinish = onFinish }
        func documentCameraViewController(_ c: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
            onFinish(scan.pageCount > 0 ? scan.imageOfPage(at: 0) : nil)
        }
        func documentCameraViewControllerDidCancel(_ c: VNDocumentCameraViewController) { onFinish(nil) }
        func documentCameraViewController(_ c: VNDocumentCameraViewController, didFailWithError error: Error) { onFinish(nil) }
    }
}

enum DeliveryNoteParser {
    /// Texterkennung (offline, auf dem Gerät) und anschließendes Auslesen der Felder.
    static func recognize(_ image: UIImage) async -> ScannedDelivery {
        guard let cg = image.cgImage else { return ScannedDelivery(image: image) }
        let lines: [String] = await withCheckedContinuation { cont in
            let req = VNRecognizeTextRequest { req, _ in
                let obs = req.results as? [VNRecognizedTextObservation] ?? []
                cont.resume(returning: obs.compactMap { $0.topCandidates(1).first?.string })
            }
            req.recognitionLevel = .accurate
            req.recognitionLanguages = ["de-DE"]
            req.usesLanguageCorrection = true
            do { try VNImageRequestHandler(cgImage: cg).perform([req]) } catch { cont.resume(returning: []) }
        }
        var result = parse(lines: lines)
        result.image = image
        return result
    }

    static func parse(lines: [String]) -> ScannedDelivery {
        var r = ScannedDelivery(rawText: lines.joined(separator: "\n"))
        let text = r.rawText

        // Menge: "Nettogewicht 12.340 kg", "Menge: 12,34 t", "12 340 kg"
        let amountPattern = #"(\d{1,3}(?:[.\s]\d{3})*(?:,\d+)?|\d+(?:,\d+)?)\s*(kg|t|to)\b"#
        if let re = try? NSRegularExpression(pattern: amountPattern, options: [.caseInsensitive]) {
            let ns = text as NSString
            let matches = re.matches(in: text, range: NSRange(location: 0, length: ns.length))
            // Größte gefundene Menge nehmen (meist Netto-/Gesamtgewicht).
            let values: [Double] = matches.compactMap { m in
                let num = ns.substring(with: m.range(at: 1))
                    .replacingOccurrences(of: " ", with: "")
                    .replacingOccurrences(of: ".", with: "")
                    .replacingOccurrences(of: ",", with: ".")
                guard let v = Double(num) else { return nil }
                let unit = ns.substring(with: m.range(at: 2)).lowercased()
                return unit == "kg" ? v : v * 1000
            }
            r.amountKg = values.max()
        }

        // Datum: 12.12.2026 oder 12.12.26
        if let re = try? NSRegularExpression(pattern: #"\b(\d{1,2})\.(\d{1,2})\.(\d{2,4})\b"#),
           let m = re.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) {
            let ns = text as NSString
            var y = Int(ns.substring(with: m.range(at: 3))) ?? 0
            if y < 100 { y += 2000 }
            r.date = Calendar.current.date(from: DateComponents(year: y,
                                                                month: Int(ns.substring(with: m.range(at: 2))),
                                                                day: Int(ns.substring(with: m.range(at: 1)))))
        }

        // Lieferscheinnummer
        if let line = lines.first(where: { $0.range(of: #"(lieferschein|ls)[\s-]*(nr|nummer)"#, options: [.regularExpression, .caseInsensitive]) != nil }),
           let num = line.range(of: #"\d[\d\-/]{3,}"#, options: .regularExpression) {
            r.noteNumber = String(line[num])
        }

        // Futtersorte: Zeile mit typischen Begriffen
        let feedWords = ["futter", "mast", "ferkel", "sauen", "mehl", "pellet", "korn", "mineral", "aufzucht", "vormast", "endmast"]
        r.feedType = lines.first { l in feedWords.contains { l.lowercased().contains($0) } && l.count < 60 }

        // Lieferant: meist erste Zeile des Kopfes
        r.supplier = lines.first { $0.count > 3 && $0.rangeOfCharacter(from: .letters) != nil }
        return r
    }
}
