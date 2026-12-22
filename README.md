# Stallbuch – Ferkelaufzucht (Web-App)

Früher „Silo – Futterverwaltung“. Futter, Tiere, Durchgänge, Protokoll und Auswertung für die Ferkelaufzucht.

Web-App für iPhone, iPad und PC zur Verwaltung von zwei Futtersilos (Außensilo 30 t, Innensilo 3,5 t), dem Mischer mit Waage und der Fütterung in Altem und Neuem Stall. Sie lässt sich auf dem Home-Bildschirm installieren und verhält sich dann wie eine App.

## Funktionen

- **Übersicht:** Füllstand je Silo, Bedarf pro Tag, voraussichtliches Leer-Datum, „Bestellen bis“, Hinweis bei Bestellbedarf, aktueller Durchgang je Stall
- **Mischplan:** Vorlagen M1–M14 aus dem Futterplan Ferkel (Lento Start/Finish, OC12, Vitamine). Die App schlägt je Stall den nächsten Schritt des laufenden Durchgangs vor; der Plan ist unter Einstellungen änderbar.
- **Ferkelbestand:** Einstallung (Anzahl, Gewicht, Lieferant), Verkäufe (Anzahl, Gewicht, Abnehmer) und Verluste (Gewicht, Größe groß/mittel/klein, Ursache) je Stall; Tiere im Stall, Verlustrate, Ø Verkaufsgewicht, Futterverwertung. Die Prognose rechnet mit dem aktuellen Tierbestand.
- **Tenne und Umstallen:** Restferkel in die Tenne (oder zwischen den Ställen) umstallen. Ein Stall kann gleichzeitig die neuen Ferkel und Restferkel des vorherigen Durchgangs haben; Abgänge zählen zuerst bei den Restferkeln, die Gruppe lässt sich aber wählen.
- **Durchgänge und Abteile:** Beim Einstallen werden die belegten Abteile gewählt (z. B. 1–3, Restferkel in Abteil 4). Verluste mit Abteil gehen automatisch an den Durchgang dieses Abteils. Beim Fördern kann auch nur ein Teil der Mischung entnommen werden: Der Rest bleibt als offene Mischung im Mischer und wird später gefördert. Stehen zwei Durchgänge in einem Stall, wählt man beim Fördern den Durchgang; die Menge wird direkt auf ihn gebucht, und das Fütterungssilo wird im Schema zweigeteilt mit dem Inhalt je Durchgang gezeigt.
- **Korrigieren:** Lieferungen, Mischungen (auch Förderziel und Abteile), Verkäufe, Verluste, Umstallungen, Durchgänge, Inventuren und Leer-Meldungen lassen sich nachträglich bearbeiten. Geänderte Einträge tragen den Vermerk „bearbeitet von … am …“. Notizen kann nur ihr Verfasser ändern.
- **Auswertung je Durchgang:** im Stall unter „Durchgänge“ und in der Statistik: Tiere, Verkäufe, Verluste (nach Größe und Abteil), gebuchtes Futter je Silo und Zusatzstoff, Soll/Ist je Woche, Tageszunahme, Futterverwertung, Behandlungen. Druckbar.
- **Stallplan und Bestandstagebuch:** Schema je Stall (4 Abteile mit je 4 Buchten, Ferkel je Bucht); Notizen je Stall, optional einem Abteil und einer Bucht zugeordnet und dort markiert
- **Aufgaben:** TODO-Liste z. B. für Reparaturen, mit Bereich, Priorität, Fälligkeit und Zuständigem; dringende und fällige Aufgaben werden im Menü gezählt
- **Rundgang morgens und abends:** Karte auf der Übersicht zeigt, ob der Morgen- und Abendrundgang erledigt ist (wer, wann). Im Rundgang pro Stall „In Ordnung“ oder „Auffällig“, Verluste per Plus/Minus mit Größenklasse, kurze Notiz, danach Füllstände der Fütterungen, Fördern und Mischung erfassen. Speichert Tagebucheinträge (Kategorie Rundgang) und Verluste. Verluste werden einzeln mit Abteil und Bucht oder Krankenbucht gemeldet (Migration 013).
- **Menü:** Übersicht, Futter, Neuer Stall, Alter Stall, Tenne, Aufgaben, Statistik, Einstellungen (Abschnitte aufklappbar). Am Handy fünf Reiter: Start, Futter, Ställe (Neuer Stall, Alter Stall, Tenne), Aufgaben, Mehr (Statistik, Einstellungen).
- **Gestaltung:** `web/src/design.css` liegt über `styles.css`. Grün = Hausfarbe, Gelb = jetzt fällig, Orange = Achtung, Ocker = Futter. Schrift Sofia Sans Semi Condensed (OFL) liegt in `web/src/fonts`.
- **Menüpunkt Futter:** Schema der Anlage mit Füllständen, darunter umschaltbar Mischprotokoll und Lieferungen. Die Übersicht zeigt eine kurze Futter-Zusammenfassung.
- **Mischungen:** Entnahme laut Mischerwaage aus einem oder beiden Silos, optionale Zusatzstoffe (Menge, Einheit, Charge), Aufteilung auf Alten Stall, Neuen Stall und Tenne, Protokoll mit Zeitpunkt und Benutzer, CSV-Export
- **Fördern und Fütterungssilos:** Nach dem Mischen wird das Futter in eine Fütterung gefördert (sofort oder später, Mischung bleibt bis dahin „im Mischer“). Der Inhalt der Fütterungssilos wird aus den Förderungen minus dem berechneten Verbrauch der Tiere geschätzt, mit Zeitpunkt, wann sie leer sind.
- **Lieferungen:** Silo, Futtersorte, Menge, Lieferdatum. Optional den Lieferschein fotografieren, die Texterkennung trägt Menge (Netto), Datum, Sorte, Nummer und Lieferant vor. Das Foto wird gespeichert.
- **Statistik:** Fütterung pro Stall und Tag (7/14/30/90 Tage), Bestandsverlauf mit Prognose
- **Bestell-Erinnerung:** Mitteilung jeden Morgen um 7 Uhr per Web-Push, solange bestellt werden muss, zusätzlich beim Öffnen der App
- **Mehrbenutzer:** Anmeldung mit E-Mail und Passwort, Mitarbeiter treten mit einem Einladungscode bei, Änderungen erscheinen sofort auf allen Geräten
- **Benutzer wechseln:** Auf einem gemeinsam genutzten Gerät wählt jeder seinen Namen auf dem Anmeldebildschirm. Nach 30 Minuten ohne Bedienung (einstellbar) erscheint der Bildschirm wieder.
- **Demo-Modus:** Ohne Server-Konfiguration läuft die App mit Beispieldaten im Browser

## Prognose nach Ferkelwachstum

Jeder Stall wird in Durchgängen belegt (840 Ferkel, ca. 7 kg, 7,5 Wochen Haltung, alle 8 Wochen neu, Ställe versetzt). Eine Futterkurve gibt je Haltungswoche die Aufnahme in kg pro Tier und Tag an (Standard 0,20 → 1,20 kg, rund 36 kg pro Tier und Durchgang). Die App

1. berechnet für jeden kommenden Tag den Bedarf beider Ställe aus Tierzahl und Alter,
2. gleicht die Kurve mit dem tatsächlich gefütterten Verbrauch der letzten 7 Tage ab (Faktor 0,6–1,6),
3. verteilt den Bedarf nach dem bisherigen Entnahmeanteil auf die Silos,
4. simuliert den Bestand Tag für Tag, einschließlich Leerstand zwischen den Durchgängen.

Die Kurve ist **selbstlernend**: Aus allen vergangenen Stall-Tagen mit Fütterungsdaten lernt die App je Haltungstag einen Faktor gegenüber der Lieferantenkurve (Mischungsmengen werden bis zur nächsten Mischung verteilt, wenige Daten zur Lieferantenkurve hin gewichtet).

Daraus ergeben sich Leer-Datum und „Bestellen bis“ (Meldebestand erreicht oder Leer-Datum minus Lieferzeit, das frühere). Ohne Durchgänge rechnet die App mit dem Durchschnitt der letzten Tage. Kurve, Haltungsdauer und Rhythmus sind unter **Einstellungen** änderbar.

## Lokal betreiben (eigener Server, z. B. neben Home Assistant)

Ohne Cloud und ohne Konten: Die App und ihre Daten laufen in einem Docker-Container im Hof-Netz.

```bash
git clone https://github.com/TomJac/silo-futterverwaltung.git
cd silo-futterverwaltung
docker compose up -d --build
```

Danach auf jedem Gerät im WLAN `http://<IP-des-Servers>:8099` öffnen. Auf iPhone/iPad in Safari über Teilen → „Zum Home-Bildschirm“ als App ablegen. Benutzer werden unter Einstellungen → „Benutzer am Gerät“ angelegt.

- **Daten:** `./silo-data/silo.json` (alle Einträge), `./silo-data/scans/` (Lieferschein-Fotos), `./silo-data/backups/` (eine Sicherung pro Tag, die letzten 30 bleiben). Unter Einstellungen → Sicherungen lassen sich die Sicherungen herunterladen und wieder einspielen (vorher wird der aktuelle Stand als `vor-wiederherstellung-…json` gesichert).
- **Mehrere Geräte:** Änderungen erscheinen sofort auf allen offenen Geräten.
- **Server aus oder WLAN weg:** Die App ist auf dem Gerät gespeichert und läuft mit dem zuletzt geladenen Stand weiter. Neue Einträge werden im Gerät gepuffert (Hinweis oben: „… Einträge warten auf Übertragung“) und automatisch nachgereicht, sobald der Server wieder erreichbar ist. Jeder Eintrag hat eine eigene Kennung, der Server übernimmt ihn genau einmal.
- **Konflikte:** Fast alles sind neue Einträge (Mischung, Lieferung, Verlust, Notiz). Die kommen von allen Geräten vollständig an, nichts wird überschrieben. Nur bei Einstellungen (Silo, Futterkurve, Mischplan, Benutzer) gilt: Die zuletzt übertragene Änderung zählt. Fotos von Lieferscheinen werden nur online gespeichert; offline wird die Lieferung ohne Foto erfasst.
- **Fernzugriff:** nur über VPN ins Hof-Netz (z. B. WireGuard oder Tailscale), den Port 8099 nicht ins Internet freigeben.
- **Update:** `git pull && docker compose up -d --build`.
- **VEZG-Ferkelpreis:** Der Server liest den Ferkelpreis (25 kg, 200er Gruppe) beim Start und alle 6 Stunden von der öffentlichen Seite vezg.de/preisinfo-ferkel.html ab und zeigt ihn in der Übersicht. Von Hand Eingetragenes hat Vorrang. Abschalten mit der Umgebungsvariable `VEZG=off`. Die Preise sind urheberrechtlich geschützt: nur im eigenen Betrieb anzeigen, nicht weitergeben. In der Cloud-Version gibt es nur die Handeingabe.
- **8-kg-Basispreis (Einkauf):** Den VEZG-Babyferkelpreis (8 kg) liest der Server zusammen mit dem VEZG-Preis aus der RVV-Preistabelle (rvv-verbund.de/preisnotierungen/preistabelle-ferkel.html). Auch hier gilt: Handeingabe hat Vorrang, nur im eigenen Betrieb anzeigen.
- **Preise und Ergebnis je Durchgang:** Einkauf (8 kg Basis, Abzug je kg darunter, Qualitätszuschlag), Verkauf (VEZG 25 kg, Gewichtszuschläge 25–30 kg und darüber, Qualitäts- und Tierwohlzuschlag) und Futterkosten aus dem Lieferpreis (€/dt netto), jeweils mit MwSt. Zu- und Abschläge stehen unter Einstellungen › Preise. Dort wird auch festgelegt, wer Preise sieht. Cloud-Version: Migration `022_prices.sql` einspielen.
- **Netzwerk:** Der Container läuft wie Home Assistant im Netz des Servers (`network_mode: host`), Port 8099 muss auf dem Server frei sein. Kommt im WLAN „Adresse nicht erreichbar“, obwohl `curl localhost:8099` auf dem Server geht, liegt es meist an der Firewall des Servers oder an einem Docker-Netz, das sich mit dem Heimnetz überschneidet (`docker network inspect silo_default | grep Subnet`). Eine eigene `docker-compose.override.yml` mit `network_mode: host` und `ports: !reset []` passt weiterhin dazu.

## Einrichtung (Cloud mit Supabase)

### 1. Supabase (Datenbank, Anmeldung, Speicher)
1. Kostenloses Projekt auf [supabase.com](https://supabase.com) anlegen (Region Frankfurt).
2. Im SQL-Editor nacheinander `supabase/migrations/001_schema.sql`, `003_growth.sql`, `004_mix_plan.sql`, `005_animals.sql`, `006_tenne.sql`, `007_journal.sql`, `008_tasks.sql`, `009_event_batch.sql`, `010_people.sql`, `011_conveying.sql` und `012_journal_location.sql` ausführen.
3. Unter *Project Settings → API* die *Project URL* und den *anon key* notieren.

### 2. Web-App veröffentlichen (z. B. Vercel)
1. Auf [vercel.com](https://vercel.com) das GitHub-Repo importieren, *Root Directory* = `web`.
2. Umgebungsvariablen setzen: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_VAPID_PUBLIC_KEY`.
3. Deploy. Die Adresse auf iPhone/iPad in Safari öffnen → *Teilen* → *Zum Home-Bildschirm*.

### 3. Bestell-Erinnerung per Push
1. Schlüssel erzeugen: `npx web-push generate-vapid-keys`
2. Edge Function deployen: `supabase functions deploy reorder-check` und Secrets setzen: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (z. B. `mailto:…`).
3. Im Dashboard die Extensions `pg_cron` und `pg_net` aktivieren und `002_reminder_cron.sql` mit Projekt-Ref und Service-Role-Key ausführen.
4. In der App unter *Einstellungen → Mitteilungen aktivieren* tippen (auf dem iPhone erst nach dem Hinzufügen zum Home-Bildschirm möglich).

### 4. Erste Schritte in der App
1. Konto erstellen → *Neuen Betrieb einrichten* (legt Außen- und Innensilo an).
2. *Einstellungen:* Einstalldatum und Tierzahl beider Ställe eintragen, Anfangsbestand der Silos per Inventur setzen.
3. Einladungscode an die Mitarbeiter geben.

## Entwicklung

```bash
cd web
npm install
npm run dev     # Demo-Modus ohne .env
npm test        # Rechenlogik und Lieferschein-Parser
npm run build
```
Nach Änderungen an `web/src/domain.ts`: `npm run sync-shared`, damit die Push-Funktion gleich rechnet.

Der Ordner `ios-native-SiloApp` enthält den ersten Entwurf als native SwiftUI-App und wird nicht weiterentwickelt.
