import SwiftUI

/// Gerätelokale Einstellungen (nicht synchronisiert).
final class AppSettings: ObservableObject {
    /// Name des Benutzers auf diesem Gerät, wird bei jedem Eintrag mitprotokolliert.
    @AppStorage("userName") var userName: String = ""
    /// Zeitraum in Tagen für den gleitenden Verbrauchsdurchschnitt der Prognose.
    @AppStorage("forecastWindowDays") var forecastWindowDays: Int = 14
}
