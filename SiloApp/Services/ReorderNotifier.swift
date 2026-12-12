import UserNotifications

/// Lokale Erinnerung "Futter bestellen" pro Silo. Wird nach jeder Änderung neu geplant,
/// daher erhält jedes Gerät (jeder Mitarbeiter) die Erinnerung passend zum synchronisierten Bestand.
enum ReorderNotifier {
    static func requestAuthorization() async {
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])
    }

    static func reschedule(silos: [Silo], windowDays: Int) {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: silos.compactMap { $0.id?.uuidString })
        for silo in silos {
            guard let id = silo.id?.uuidString else { continue }
            let fc = ForecastService.forecast(for: silo, windowDays: windowDays)
            guard let orderBy = fc.orderByDate else { continue }

            let content = UNMutableNotificationContent()
            content.title = "Futter bestellen: \(silo.displayName)"
            if let empty = fc.emptyDate {
                content.body = "Bestand \(fc.stockKg.kgText). Voraussichtlich leer am \(empty.formatted(date: .abbreviated, time: .omitted))."
            } else {
                content.body = "Bestand \(fc.stockKg.kgText) liegt unter dem Meldebestand."
            }
            content.sound = .default

            // Erinnerung um 8 Uhr am Bestelltag, bzw. in 1 Minute, wenn der Tag schon erreicht ist.
            let trigger: UNNotificationTrigger
            if orderBy <= .now {
                trigger = UNTimeIntervalNotificationTrigger(timeInterval: 60, repeats: false)
            } else {
                var comps = Calendar.current.dateComponents([.year, .month, .day], from: orderBy)
                comps.hour = 8
                trigger = UNCalendarNotificationTrigger(dateMatching: comps, repeats: false)
            }
            center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
        }
    }
}
