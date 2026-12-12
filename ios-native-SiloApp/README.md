# Silo – Futterverwaltung für iPhone und iPad

SwiftUI-App (iOS/iPadOS 17+) zur Erfassung von Futterlieferungen, Mischungen und Fütterung, mit Verbrauchsstatistik, Leer-Prognose und Bestell-Erinnerung. Mehrere Benutzer arbeiten über **iCloud-Freigabe** auf denselben Daten, jeder mit seiner eigenen Apple-ID.

## Funktionen

| Bereich | Was die App macht |
|---|---|
| **Übersicht** | Füllstand je Silo, Verbrauch/Tag, voraussichtliches Leer-Datum, „Bestellen bis“, Warnhinweis |
| **Lieferungen** | Silo, Futtersorte, Menge (kg), Lieferdatum, optional Lieferant und Lieferschein-Nr. Optional: Lieferschein mit der Dokumentenkamera scannen, Texterkennung auf dem Gerät trägt Menge, Datum, Sorte und Nummer vor (Benutzer prüft vor dem Speichern). Scan wird als Bild gespeichert |
| **Mischungen** | Entnahme laut Mischerwaage aus Silo 1, Silo 2 oder beiden; optionale Zusatzstoffe (Name, Menge, Einheit, Charge); Aufteilung auf Alter/Neuer Stall; Notiz. Jede Mischung wird mit Zeitpunkt und Benutzer protokolliert |
| **Statistik** | Verbrauch pro Stall (7/14/30/90 Tage, Tagesbalken, Ø pro Tag), Bestandsverlauf je Silo mit gestrichelter Prognose |
| **Erinnerung** | Lokale Mitteilung um 8 Uhr am Bestelltag, auf jedem Gerät, wird nach jeder Änderung neu berechnet |
| **Einstellungen** | Benutzername, Silo-Stammdaten (Kapazität, Meldebestand, Lieferzeit), Inventur/Anfangsbestand, Mitarbeiter einladen |

## Berechnungen

- **Bestand** = letzte Inventur + Lieferungen danach − Entnahmen in den Mischer danach.
- **Verbrauch/Tag** = Entnahmen der letzten N Tage (Standard 14, einstellbar) ÷ Tage.
- **Leer am** = Bestand ÷ Verbrauch/Tag.
- **Bestellen bis** = das frühere von: Meldebestand erreicht, oder Leer-Datum minus Lieferzeit.

## Datenmodell (Core Data, mit CloudKit synchronisiert)

- `Silo` – Name, Kapazität, Meldebestand, Lieferzeit, aktuelle Futtersorte
- `Delivery` – Silo, Sorte, Menge, Datum, Lieferant, LS-Nr., Scan-Bild, erfasst von
- `Mix` – Zeitpunkt, erfasst von, Notiz
  - `MixComponent` – Silo + kg (eine oder zwei pro Mischung)
  - `Additive` – Name, Menge, Einheit, Charge
  - `Feeding` – Stall (alt/neu) + kg
- `StockCorrection` – gemessener Bestand (Inventur), Datum, erfasst von

## Mehrbenutzer

Der Betriebsleiter richtet den Betrieb ein (Übersicht → „Betrieb mit 2 Silos einrichten“) und lädt unter **Einstellungen → Mitarbeiter einladen** per Nachricht/Mail ein. Mitarbeiter öffnen den Link, danach erscheinen alle Daten und alles, was sie erfassen, ist für alle sichtbar. Offline-Erfassung im Stall funktioniert, synchronisiert wird bei Verbindung.

## Projekt öffnen und auf dem Gerät starten (Mac nötig)

1. Xcode 15 oder neuer installieren, außerdem XcodeGen: `brew install xcodegen`
2. Im Ordner `silo-app` ausführen: `xcodegen` → öffnet sich als `SiloApp.xcodeproj`
3. In Xcode unter *Signing & Capabilities* das eigene Team wählen und ggf. Bundle-ID/iCloud-Container (`iCloud.de.betrieb.siloapp`) anpassen. Für iCloud-Sync ist ein **Apple-Developer-Account (99 €/Jahr)** nötig; zum reinen Testen ohne Sync reicht ein kostenloser Account.
4. Auf iPhone/iPad starten. Vor der Verteilung über TestFlight im CloudKit-Dashboard das Schema auf *Production* deployen.

> Stand: erster Entwurf, noch nicht in Xcode kompiliert (in dieser Umgebung gibt es keinen Mac). Kleine Compiler-Korrekturen sind beim ersten Build zu erwarten.

## Offene Punkte / nächste Schritte

- Eingetragen: Außensilo 30 t, Innensilo 3,5 t, Lieferzeit 2 Tage. Offen: Meldebestand (vorläufig 25 % der Kapazität)
- Lieferschein-Erkennung mit echten Lieferscheinen der Lieferanten testen und Parser anpassen
- Export (CSV/PDF) für Dokumentationspflichten, z. B. Zusatzstoffe
- Optional: Mischungsrezepte als Vorlage (z. B. 60 % Silo 1 / 40 % Silo 2)
- Optional: Bearbeiten bestehender Einträge (bisher nur Anlegen und Löschen)
