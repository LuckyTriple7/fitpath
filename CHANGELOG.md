# Changelog

Alle nennenswerten Änderungen an FitPath. Format nach [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionsnummern nach [Semantic Versioning](https://semver.org/lang/de/): Hauptversion bei Änderungen, die beim Update Handarbeit brauchen, Nebenversion bei Änderungen und neuen Funktionen, Patch nur bei kleinen Fehlerbehebungen. Solange die Version mit 0 beginnt, ist FitPath noch in schneller Entwicklung.

Neue Einträge kommen unter „Unveröffentlicht“. `python tools/release.py X.Y.Z` macht daraus eine Version. Versionen vor 0.4.0 entstanden im früheren Sammel-Repo und haben hier keinen Git-Tag.

## [Unveröffentlicht]

## [0.44.0] – 2026-12-31

### Hinzugefügt
- „Nichts gefunden“ bietet die nächsten Wege als Knöpfe an: Barcode scannen, mit KI erfassen, Gericht oder eigenes Lebensmittel anlegen.
- Fällt die KI aus, bleibt die Meldung im Blatt stehen, mit „Stattdessen suchen“.

### Geändert
- Lesbarkeit: dunkleres Orange in „Lebendig“ hell, kräftigeres Grün, Gelb, Rot und Grau in den hellen Farben, sichtbare Ränder an Eingabefeldern, kleine Schrift mindestens 12 px. Ein Test prüft die Kontraste in beiden Stilen, hell und dunkel.
- Knöpfe, Chips und Reiter sind mindestens 44 px hoch.
- Suchblatt aufgeräumt: ein Knopf „✨ KI“ für Text und Foto, ein eigenes Zeichen für den Barcode, Reiter in einer Zeile. „Gericht anlegen“ und „Eigenes Lebensmittel“ stehen im Reiter „Eigene“ und unter den Suchtreffern.
- Listen ohne Farbpunkte, sie widersprachen oft den Punkten. Die Energiedichte steht weiter mit Erklärung bei der Menge.
- Listen zeigen die Punkte der üblichen Portion statt für 100 g (Butter: 1 TL).
- Eigene Treffer erscheinen sofort, Markenprodukte kommen nach.
- „1,5 Stück“ statt „1,5× 1 Stück“, die Punkte-Formel ist hinter „Warum 4 P?“ eingeklappt, „Kopieren“ heißt „Als Kopie“, − ist bei einer halben Portion gesperrt.
- Heute: „verbraucht“ im Ring ist größer, im Stil „Sachlich“ steht es neben dem Ring statt winzig darin.

### Behoben
- Heißhunger-SOS meldete „+15 XP“ auch dann, wenn ohne Verbindung nichts gespeichert wurde. Jetzt steht der Grund da, und bei „Geschafft“ bleibt das Blatt für einen neuen Versuch offen.
- Lange Meldungen wurden auf dem Handy abgeschnitten, jetzt brechen sie um.

## [0.43.0] – 2026-12-31

### Hinzugefügt
- „Erfassen und weiter“: speichert und geht zurück zur Suche, gleiche Mahlzeit, leeres Suchfeld. Oben steht, was schon erfasst ist und was übrig bleibt, dazu „Fertig“.
- Beim Erfassen und Bearbeiten steht unter den Punkten, was danach bleibt: „danach noch 12 P übrig“, „… aus der Wochenreserve“ oder „… über dem Budget“ (in der kcal-Anzeige in kcal).
- „Rückgängig“ auch nach dem Erfassen über die Suche und nach KI-Vorschlägen.
- Ist auf Heute ein früherer Tag offen, nennen Suche, Menge und Meldung diesen Tag. Vorher landete der Eintrag dort, ohne dass man es sah.

### Geändert
- Das Suchblatt öffnet immer mit „Zuletzt“, nicht mehr mit dem Reiter vom letzten Mal, und die Tastatur geht nur noch auf, wenn dort nichts steht.
- „Erfassen“ und „Speichern“ bleiben beim Scrollen und über der Tastatur sichtbar. Enter im Mengenfeld speichert, Enter im Suchfeld klappt die Tastatur zu.

## [0.42.0] – 2026-12-31

### Hinzugefügt
- „‹ Zurück zur Suche“ nach dem Antippen eines Lebensmittels, auch mit der Zurück-Taste: Suchwort, Treffer und Position bleiben. Ebenso zurück zu „Eigene Sachen“ und zum Einkauf.
- Jedes Blatt hat oben ein ✕ und schließt mit Escape.
- Rückfrage „Eingaben verwerfen?“, wenn ein geändertes Formular oder KI-Vorschläge durch Danebentippen, ✕ oder Zurück verloren gingen.
- Hinweis „Menge zwischen 1 und 5000 g eingeben“, wenn „Erfassen“ gesperrt ist, und am 0-Punkte-Schalter „Gilt ab jetzt immer für dieses Lebensmittel“.

### Geändert
- Bedienung mit Tastatur und Vorlesen (TalkBack): Zeilen in Listen sind echte Knöpfe, die Seite hinter einem offenen Blatt ist gesperrt, nach dem Schließen geht es an der alten Stelle weiter. Suchfeld, Menge, −/+, Stern und gewählte Chips sind beschriftet, Meldungen werden vorgelesen.

### Behoben
- Ein neues Blatt begann manchmal mittendrin statt oben.
- Nach dem Übernehmen eines Rezepts per Link reagierte das alte Blatt im Hintergrund weiter auf Eingaben.

## [0.41.0] – 2026-12-31

### Hinzugefügt
- Einträge, die noch nicht beim Server sind, stehen auf Heute mit „wartet“ und zählen in Ring, Woche und Tagesrückblick mit. Eine Karte zeigt, wie viele warten, mit „Jetzt übertragen“ oder „Anmelden“.
- „Zuletzt“, „Favoriten“, „Mahlzeiten“, „Eigene“ und „Auswärts“ gehen auch ohne Verbindung, mit dem Stand vom letzten Mal. Gespeicherte Mahlzeiten lassen sich offline erfassen, wartende Einträge ändern und löschen.

### Geändert
- Kein Netz, Fehler auf dem Server und abgelaufene Anmeldung haben eigene Meldungen, dazu „Erneut versuchen“ oder „Anmelden“. Vorher hieß alles „Offline“ oder „Failed to fetch“.
- Bei schlechtem Netz wartet FitPath beim Erfassen höchstens 8 Sekunden, dann kommt der Eintrag in die Warteschlange. Das gilt auch, wenn der Server gerade neu startet.

### Behoben
- Abgelaufene Anmeldung: „Erfassen“ tat nichts, ohne Meldung. Jetzt wartet der Eintrag bis zur Anmeldung.
- Offline auf einen anderen Tag getippt: Angezeigt wurde weiter Heute, neue Einträge landeten aber auf dem anderen Tag.
- Morgens offline geöffnet: Einträge landeten auf gestern. Jetzt beginnt um Mitternacht auch ohne Server ein neuer Tag.
- Ein Eintrag, der während der Übertragung dazukam, konnte verloren gehen. Offline erfasste Einträge behalten jetzt ihre Uhrzeit (wichtig fürs Fasten).

## [0.40.0] – 2026-12-31

### Behoben
- Suche mit mehreren Wörtern: „ei gekocht“ fand Nudeln statt Eier, „gekochtes Ei“, „Brokkoli gekocht“ und „fettarme Milch“ fanden nichts. Synonyme und Grundformen gelten jetzt für jedes einzelne Wort.
- Eine Menge vor dem Namen stört die Suche nicht mehr („2 Eier“, „200 g Quark“, „3 Scheiben Brot“).
- Gouda, Emmentaler, Camembert und alle anderen Käsesorten haben jetzt „1 Scheibe“, Joghurt immer „1 Becher“ (manche Sorten hatten keine Portion oder „1 Glas“).

## [0.39.0] – 2026-12-31

### Behoben
- „Zuletzt“ zeigte die Punkte je 100 g neben der zuletzt gegessenen Menge (Lachs 150 g: 4 statt 6 P). Jetzt gehören Punkte und Menge zusammen.
- Zwei schnelle Tipps auf „Erfassen“ legten den Eintrag doppelt an. Das gilt auch für „Nochmal“, „Passt noch“, „Übernehmen“, gespeicherte Mahlzeiten, Training und Wiegen.
- Nährwerte oder Gericht aus einem Eintrag heraus bearbeiten: Der Eintrag bleibt derselbe, Menge, Mahlzeit und Tag bleiben erhalten. Vorher entstand beim Weitertippen ein zweiter.
- „Portion merken“ setzt die Menge nicht mehr zurück und wählt die neue Portion gleich aus.
- „1.500“ wird als 1500 gelesen, nicht als 1,5. Eingaben wie „1/2“ oder „12abc“ gelten nicht mehr als Zahl.
- Eigelb und Eiklar haben eigene Portionen (17 g und 38 g), vorher zählte ein Eigelb wie ein ganzes Ei.
- Mit kcal-Anzeige stand bei 0-Punkte-Lebensmitteln „0 P“ und bei anderen in der Liste gar kein Wert. Jetzt stehen überall kcal.

## [0.38.1] – 2026-12-22

### Behoben
- Die Update-Marke erschien nicht, solange die App durchgehend offen war oder beim Zurückwechseln noch ein Fenster offen stand. FitPath sieht jetzt auch dann alle 5 Minuten nach.

## [0.38.0] – 2026-12-22

### Hinzugefügt
- Markenprodukte auch bei Gerichten: in der Zutatensuche, beim Rezept-Import und dort über 🔎.
- Markenprodukte bei den KI-Vorschlägen (Text und Foto): Ein genanntes oder auf dem Bild erkennbares Markenprodukt steht zuerst. Kennt die Datenbank ein Lebensmittel nicht, kommen die Werte von einem echten Produkt. Erst wenn auch das fehlt, schätzt die KI die Nährwerte.

### Geändert
- Update-Karte unter „Mehr“: Hinweis zum Aktualisieren auf dem Server entfernt.

## [0.37.2] – 2026-12-22

### Behoben
- Nach einem Update lief auf dem Handy der alte App-Code weiter, bis man die App ganz beendete (neue Funktionen fehlten, z. B. die Markenprodukte). FitPath lädt sich jetzt selbst neu, sobald man nach einem Update zur App zurückkehrt.

### Geändert
- Markenprodukte: FitPath lädt sie direkt nach dem Start statt nach 45 Sekunden und versucht es bei einem Fehler nach 5 Minuten erneut (bisher nach einer Stunde). Fehlt die Liste noch, sagt die Suche das, statt einfach nichts zu finden.

## [0.37.1] – 2026-12-22

### Behoben
- Update-Anzeige: Eine neue Version erscheint jetzt nach spätestens 15 Minuten. Bisher fragte der Server nur einmal am Tag, die Marke kam deshalb bis zu 24 Stunden zu spät.

## [0.37.0] – 2026-12-22

### Hinzugefügt
- Markenprodukte in der Suche: Unter den eigenen und BLS-Treffern stehen passende Produkte aus Open Food Facts (deutscher Markt, Werte auf Plausibilität geprüft). FitPath lädt dafür einen Auszug (17 MB, wöchentlich neu) auf den Server, die Suchbegriffe bleiben dort. Erst beim Antippen kommt ein Produkt in die eigene Datenbank.
- Barcode: Produkte aus diesem Auszug erkennt FitPath ohne Abfrage bei Open Food Facts.
- KI-Kosten: Unter Mehr → KI stehen die Kosten für heute, diesen Monat und gesamt, dazu die Zahl der Anfragen. Gezählt wird ab dieser Version, wenn der KI-Dienst die Kosten mitschickt (LiteLLM).

## [0.36.0] – 2026-12-22

### Hinzugefügt
- Update-Anzeige: Gibt es eine neue Version, steht oben neben der Versionsnummer „Update“, und am Reiter „Mehr“ erscheint ein Punkt. Oben auf „Mehr“ zeigt eine Karte die neue Version und was sich geändert hat. Der Server fragt dafür einmal am Tag die Releases auf GitHub ab und schickt keine Daten aus FitPath mit.

## [0.35.0] – 2026-12-22

### Geändert
- Oberfläche aufgeräumt: kleinere Schrift, einheitliche Abstände, kompaktere Knöpfe und Listen. Je Karte steht höchstens ein kurzer Hinweis, Ausführliches klappt über „Mehr dazu“ auf. Gesundheitshinweise bleiben immer sichtbar.
- Essen vom Foto: kurze Info statt langer Beschreibung, die genaue Anleitung öffnet der Knopf **?** neben der Überschrift.
- Gewicht: Die Liste zeigt die letzten 7 Einträge, ältere lassen sich aufklappen.
- Der Ring auf Heute hat feine Teilstriche wie eine Küchenwaage.

### Behoben
- Abgeschnittener Text: Lange Lebensmittelnamen laufen über zwei Zeilen, alle Mahlzeiten und Reiter beim Erfassen sind ohne Wischen sichtbar, Wenn-Dann-Pläne stehen vollständig da.
- Tagesrückblick: „Alkohol 0 g = 1 kcal“ erscheint nicht mehr, Spuren unter 1 g zählen nicht als Alkohol.

## [0.34.0] – 2026-12-22

### Behoben
- Essen und Packung fotografieren brach auf manchen Android-Handys mit „zu wenig Arbeitsspeicher“ ab, weil Android den Browser beendet, während die Kamera-App offen ist. FitPath nimmt das Foto jetzt mit der Kamera direkt in der Seite auf. Ohne Kamera-Erlaubnis geht es weiter über die Kamera-App.

### Hinzugefügt
- Packung fotografieren: „Bild auswählen“ für ein schon vorhandenes Foto.
- Erfassen per Foto und Text: Findet die Suche ein Lebensmittel nicht (z. B. Dino-Nuggets), schätzt die KI die Nährwerte. Der Eintrag ist als „KI-Schätzung“ markiert und wird beim Erfassen als eigenes Lebensmittel gespeichert.
- Suche: „Soße“ findet auch „Sauce“ und umgekehrt.

## [0.33.0] – 2026-12-22

### Hinzugefügt
- Essen vom Foto schätzen: Teller fotografieren, die KI schlägt Lebensmittel und Mengen vor, die Nährwerte kommen wie sonst aus der Datenbank. Standard aus, einschalten unter Mehr → KI. Gegen den Größenfehler (kleiner Teller nah wirkt wie ein großer weit weg) gibt man den Teller-Durchmesser an, das Gerät merkt ihn sich; sonst dient Besteck im Bild als Maßstab. FitPath zeigt eine kcal-Spanne, je nach Maßstab enger oder breiter, und „Alles kleiner/größer“ korrigiert alle Mengen auf einmal.

### Geändert
- Erfassen per Text: Findet der Suchbegriff der KI nichts, sucht FitPath mit der Bezeichnung weiter („Brokkoli“ statt „Brokkoli gekocht“). Die KI kennt mehr BLS-Namen für Soßen, Dressings und Gemüse.

## [0.32.5] – 2026-12-20

### Sicherheit
- Image: Pakete des Basis-Images werden beim Bauen aktualisiert (u. a. OpenSSL, libc, zlib), und pip wird nach der Installation entfernt, weil es veraltete Kopien von urllib3, msgpack und setuptools mitbringt (Funde aus dem Trivy-Scan).

## [0.32.4] – 2026-12-13

### Behoben
- Nach Handywechsel, Neuinstallation von Life Dashboard oder Umstieg aufs iPhone kamen keine Schritte mehr an: Der Zähler `sequence` beginnt dann wieder bei 1. Tagessummen richten sich jetzt nach dem Zeitpunkt der Lieferung, doppelte Lieferungen werden an ihrem Inhalt erkannt.
- Abgelehnte Webhook-Anfragen werden je Absender gezählt. Bisher konnte ein Fremder mit 20 falschen Anfragen pro Minute auch das eigene Handy aussperren.
- Offline gespeicherte Einträge: Ein ungültiger Eintrag blockierte die ganze Warteschlange, ab dem 201. Eintrag gingen Einträge verloren.
- Der Export enthält jetzt auch die eigenen Gerichte.
- Derselbe unbekannte Barcode zweimal kurz nacheinander gescannt ergab einen Fehler.

## [0.32.3] – 2026-12-06

### Hinzugefügt
- Test gegen die offiziellen Testfälle des Life Dashboard Protocol 1.3.0 (MUST-Stufe), läuft in der CI mit.
- README: Daten vom iPhone über die iOS-App von Life Dashboard (Apple Health).

### Behoben
- Webhook nahm eine Signatur in Großbuchstaben an. Das Protokoll verlangt dafür 401, die Apps schreiben immer Kleinbuchstaben.

## [0.32.2] – 2026-12-04

### Behoben
- Image-Build für 0.32.1 schlug fehl: opentelemetry-api 1.46.0 (von fastapi mitgezogen) passt nicht zu fastapi 0.165.0. Die Version ist jetzt auf 1.45.3 festgelegt.

## [0.32.1] – 2026-12-04

### Geändert
- Ruhigere Optik in beiden Stilen: kein Farbschleier hinter dem Ring und kein Leuchten am Erfassen-Knopf (Stil „Lebendig“), Schrift höchstens halbfett, Abstände einheitlich, die Feier-Karte blendet ruhig ein statt zu federn. Motivations- und Benachrichtigungstexte ohne Ausrufezeichen.

## [0.32.0] – 2026-12-01

### Neu
- **Broteinheiten / Kohlenhydrateinheiten** (Mehr → Anzeige, Standard aus): Kohlenhydrate zusätzlich als BE (12 g) oder KE (10 g), auf halbe Einheiten gerundet. Sie stehen bei jedem Eintrag, in der Summe jeder Mahlzeit, im Tagesrückblick (Tagessumme und je Mahlzeit), in der Vorschau beim Erfassen, auf der Refeed-Karte und in der Statistik (Ø pro Tag). Unter „Mehr zu diesem Lebensmittel“ steht, wie viel Gramm eine Einheit sind. Gespeichert wird die Einstellung für alle Geräte.

## [0.31.1] – 2026-11-28

### Behoben
- Ring auf Heute (vor allem im Stil „Sachlich“): Bei großer Systemschrift ragten „übrig“ und „verbraucht“ in den Kreis. Die Schrift passt sich jetzt der Ringgröße an.

## [0.31.0] – 2026-11-26

### Neu
- **⏳ Intervallfasten** (Mehr → Intervallfasten, Standard aus): 14:10, 16:8 oder 18:6 mit frei wählbarem Beginn des Essensfensters. FitPath misst die Fastenzeit aus den Uhrzeiten der Einträge, von der letzten Mahlzeit bis zur ersten am nächsten Tag. Kaffee und Tee unter 10 kcal zählen nicht. Auf Heute zeigt eine Karte, wie lange schon gefastet wird und wann das Ziel erreicht ist, im Fenster die Restzeit, dazu die heutige Fastenzeit und die Serie. Ist die letzte Mahlzeit nicht erfasst, startet „Fasten jetzt starten“ von Hand. Einträge haben dann ein Feld „Uhrzeit“, um nachgetragene Mahlzeiten richtig einzuordnen. Erinnerungen kommen, wenn das Fenster öffnet und 30 Minuten bevor es schließt. In der Fastenzeit fällt die Snack-Erinnerung weg, „Nichts erfasst“ kommt erst 2 Stunden nach Fensterbeginn. Die Statistik zeigt geschaffte Tage, Ø Fastenzeit, Serie und die letzten 14 Tage. Punkte und Budget bleiben unverändert.

## [0.30.0] – 2026-11-26

### Neu
- **↺ Übernehmen von jedem Tag**: Das Fenster hinter ↺ bietet neben gestern auch Vorgestern, denselben Wochentag der Vorwoche und einen beliebigen früheren Tag. Die Quelle kann eine andere Mahlzeit sein (Reste vom Abend zum Mittag) oder der ganze Tag, dann kommt jeder Eintrag in seine Mahlzeit. Der Knopf erscheint jetzt bei jeder leeren Mahlzeit, nicht nur wenn gestern etwas da war.
- **Einträge verschieben und kopieren**: Im Fenster eines Eintrags gibt es ein Feld „Tag“. Mahlzeit oder Tag ändern und speichern verschiebt den Eintrag, „Kopieren“ trägt ihn zusätzlich dort ein. Tage in der Zukunft gehen nicht.

## [0.29.1] – 2026-11-26

### Geändert
- Training antippen erklärt, warum eine Einheit „über Schritte“ zeigt: Ihre Schritte zählen schon im Schrittbonus, deshalb bleibt für das Training selbst nichts oder weniger übrig. Solange man heute unter der Grundlinie liegt, kündigt der Hinweis an, dass die Punkte später in den Schrittbonus wandern können.

## [0.29.0] – 2026-11-26

### Neu
- **🗓 Wochenrückblick**: Montags bis mittwochs zeigt Heute eine Karte zur letzten Woche (Tage im Budget, Bilanz, Trend), bis man sie öffnet oder wegklickt; das gilt auf allen Geräten. Der Rückblick zeigt Tage im Budget, die Bilanz der Woche, Trendgewicht vorher und nachher, den Wochenstreifen (Tipp öffnet den Tag), den besten Tag, Ø Punkte im Vergleich zur Vorwoche, Ø Makros mit Richtwerten und Tipps sowie Schritte und Training. Mit ‹ › geht es zu früheren Wochen, jederzeit erreichbar über die Statistik. Urlaubstage zählen nicht mit.

## [0.28.0] – 2026-11-26

### Neu
- **Stil „Sachlich“** (Mehr → Anzeige → Stil, je Gerät): einfarbige Linien-Icons statt bunter Emojis, kühle Grautöne mit Blau als Akzent, kleinere Ecken ohne Schatten und Verläufe, Auswahl als Segment-Schalter, Schrift Inter. Auf Heute steht neben einem kleineren Ring die Zahlenliste Budget, Aktivität und Reserve. Hell und Dunkel gibt es in beiden Stilen; der bisherige Stil heißt jetzt „Lebendig“ und bleibt Standard. Icons (Lucide) und Schrift werden mitgeliefert und sind offline verfügbar.

## [0.27.1] – 2026-11-26

### Geändert
- Doppelt gemeldete Trainingseinheiten (zwei Apps schreiben dieselbe Einheit nach Health Connect) erscheinen in der Karte „Schritte“ nicht mehr, sie zählten ohnehin nicht.
- Auswahl-Chips (Wochentage bei Refeed und Wiegen, Intensität, Anzeige, Tempo usw.) bleiben auf schmalen Handys in einer Zeile: Rand und Schrift werden kleiner statt umzubrechen. Nur lange Listen wie die Sportarten brechen weiter um.

### Behoben
- Der Knopf „+ Training“ zeigte in manchen Browsern ein Kästchen statt des Pluszeichens.

## [0.27.0] – 2026-11-25

### Neu
- **📊 Tagesrückblick** auf Heute (unter den Mahlzeiten, einklappbar): Ring mit dem Energie-Anteil von Eiweiß, Fett, Kohlenhydraten und Alkohol (Gramm und %), Balken je Mahlzeit nach Makros, Richtwerte für Eiweiß (1 g/kg), Ballaststoffe (30 g), Zucker (max. 50 g), gesättigtes Fett (max. 10 % des Budgets) und Salz (max. 6 g) sowie „💡 Was fehlt?“ mit konkreten Tipps. Funktioniert auch für vergangene Tage.

## [0.26.0] – 2026-11-25

### Neu
- **🍝 Refeed-Tage** (Mehr): bis zu 2 feste Wochentage, z. B. Sa/So, auf Erhaltung statt mit Defizit. Die übrigen Tage werden dafür etwas knapper, das Wochendefizit bleibt gleich. Auf Heute zeigt der Refeed-Tag sein Budget mit dem Tipp, das Mehr aus Kohlenhydraten zu holen; „Nur diese Woche anders“ tauscht einmalig (z. B. Freitag statt Samstag). Die Untergrenze bleibt geschützt.
- **🌴 Urlaub** (Mehr → Pausen): Zeitraum ohne Erfassen. Keine Erinnerungen, die Serie reißt nicht ab, Wochenreserve, Tage im Budget und Statistik lassen die Tage weg. Der Echte Bedarf rechnet erst ab dem 4. Tag nach dem Urlaub wieder, damit das Urlaubswasser die Schätzung nicht verfälscht. Auch nachträglich eintragbar.
- **⏸ Diätpause** (Mehr → Pausen): 1–2 Wochen mit Budget auf Erhaltung, weiter erfassen, danach automatisch zurück.
- Budget je Tag überall: Ring, Wochenreserve, Wochenstreifen (🍝/🌴/⏸), Statistik, Tage im Budget, Wochen-Challenge.

## [0.25.1] – 2026-11-25

### Behoben
- Gewichte aus Health Connect standen teilweise doppelt oder dreifach in der Liste, wenn mehrere Apps dieselbe Messung dorthin schreiben (z. B. Samsung Health und Health Sync aus Google Fit). Gleicher Wert (±0,05) innerhalb von 10 Minuten zählt jetzt als eine Messung, vorhandene Doppel werden beim Start entfernt. Trend und Prognose waren nicht betroffen.

## [0.25.0] – 2026-11-22

### Geändert
- **„Zuletzt“ passend zur Mahlzeit**: Beim Erfassen zeigt „Zuletzt“ nur, was du bei der gewählten Mahlzeit gegessen hast (Ei beim Frühstück, nicht beim Abendessen), mit der dort zuletzt genommenen Menge. Wechselt man oben die Mahlzeit, wechselt die Liste mit. Gibt es für eine Mahlzeit noch nichts, erscheint wie bisher alles Zuletzt-Gegessene mit Hinweis.

## [0.24.0] – 2026-11-21

### Neu
- **Eigene Sachen verwalten**: Mehr → Eigene Sachen → Verwalten zeigt alle eigenen Gerichte, gemerkten Mahlzeiten und eigenen Lebensmittel. Antippen zum Bearbeiten, 🗑 zum Löschen, neu anlegen geht dort auch. Schon erfasste Einträge bleiben.
- **Koppeln per QR-Code in der App**: Mehr → Geräte → QR scannen. Die Kamera-App des Handys öffnete den Link oft im Browser statt in FitPath, dort war man nicht angemeldet.
- Gemerkte Mahlzeiten lassen sich auch im Bearbeiten-Dialog löschen.

### Behoben
- Barcode-Scanner blieb nach längerer Zeit im Hintergrund stumm (Kamera an, aber keine Erkennung) bis zum Neustart der App. Die Erkennung wird jetzt nach dem Hintergrund und bei Hängern neu gestartet.

## [0.23.0] – 2026-11-20

### Neu
- **Design wählbar**: Mehr → Anzeige → System / Hell / Dunkel. Gilt pro Gerät (im Browser gespeichert), „System“ folgt wie bisher der Einstellung des Handys. Die Farbe der Statusleiste wechselt mit.

## [0.22.2] – 2026-11-20

### Behoben
- Suche auf dem iPhone: Schickt die Tastatur „ö“, „ä“, „ü“ als zwei Zeichen (Buchstabe + Trema), fand die Suche nichts. Das wird jetzt vereinheitlicht.
- Synonyme greifen schon beim Tippen (ab 6 Zeichen, z. B. „Pizzabröt“), mit Bindestrich („Pizza-Brötchen“) und mit ae/oe/ue („Pizzabroetchen“, „Kaese“). Vorher nur beim vollständigen Wort.

## [0.22.1] – 2026-11-20

### Behoben
- „Pizzabrötchen“ (auch „Pizza Brötchen“, „Pizzasemmel“) findet jetzt die Pizzabaguettes aus dem BLS (mit Tomaten und Käse, mit Kochschinken, mit Gemüse und Schafskäse).
- Pizzabaguette bot „1 Pizza“ (350 g) als Portion an. Jetzt: „1 Pizzabrötchen (Hälfte)“ mit 75 g und „½ Pizzabaguette“ mit 125 g.

## [0.22.0] – 2026-11-20

### Neu
- **💡 Passt noch** auf Heute (ab 15 Uhr, ab 2 übrigen Punkten bzw. 70 kcal): Vorschläge aus deinen Favoriten, zuletzt Gegessenem und gespeicherten Mahlzeiten in der üblichen Menge, die in die übrigen Punkte passen. Satt machendes zuerst (grüne Ampel, viel Eiweiß), dazu ein 0-Punkte-Lebensmittel (sonst ein Apfel). Ein Tipp erfasst, mit „Rückgängig“.

## [0.21.0] – 2026-11-20

### Neu
- **Gespeicherte Mahlzeiten**: Bei einer Mahlzeit mit Einträgen auf ☆ tippen und als „Mein Frühstück“ o. Ä. merken. Ist die Mahlzeit leer, steht sie dort als Chip bereit, ein Tipp erfasst alles (mit „Rückgängig“). Im Erfassen-Fenster unter „⭐ Mahlzeiten“ lässt sich vorher einzelnes weglassen und die Mahlzeit bearbeiten oder löschen. Gleicher Name ersetzt die alte, so lässt sie sich ergänzen. Die Nährwerte kommen beim Erfassen immer frisch aus der Datenbank.
- **Prognose fürs Zielgewicht**: Gewicht-Seite und Gewichtskarte auf Heute zeigen, wann das Ziel beim aktuellen Tempo ungefähr erreicht ist („etwa Mitte März“). Grundlage ist der Trend der letzten drei Wochen, vorher das geplante Tempo. Schneller als 1 % pro Woche wird nicht gerechnet, und bei einem Plateau gibt es keine Prognose.

## [0.20.0] – 2026-11-20

### Neu
- **Einkaufsmodus** (im Scan-Fenster oder über `#einkauf`): Die Kamera bleibt an, jedes gescannte Produkt landet mit Punkten je 100 g, je Portion und je Packung in einer Liste. Antippen öffnet das Erfassen, „Zurück zum Einkauf“ führt mit der Liste zurück. Der Bildschirm bleibt dabei an, wo der Browser es unterstützt.
- Mehr als 10 neue Produkte pro Minute: Hinweis „Bitte kurz warten“ mit Countdown, die Produkte werden danach automatisch nachgeladen (Limit von Open Food Facts). Schon bekannte Produkte gehen sofort.
- Packungsgröße aus Open Food Facts wird gespeichert (für neu gescannte Produkte).

### Geändert
- Gescannte Produkte erscheinen unter Erfassen → „Eigene“ erst, wenn sie einmal erfasst, als Favorit markiert oder mit eigener Portion versehen wurden. Nur angeschaute Produkte bleiben gespeichert (der nächste Scan geht sofort) und sind über die Suche zu finden.

## [0.19.0] – 2026-11-20

### Neu
- Statistik zeigt das Training: Trainingstage, Trainingszeit, gutgeschriebene Punkte (oder kcal), Minuten pro Tag als Balken (grün ab 20 Minuten) und eine Liste je Sportart.
- „So rechnet FitPath“ (Mehr → Anzeige) erklärt die Trainingspunkte.

## [0.18.1] – 2026-11-20

### Neu
- Im Ring auf Heute steht unter „übrig“ jetzt auch, wie viel heute schon verbraucht ist (Punkte oder kcal).

## [0.18.0] – 2026-11-20

### Neu
- Barcode-Scanner auf dem iPhone (Safari, auch als installierte App) und in Firefox: Ohne eingebaute Erkennung lädt FitPath beim ersten Scannen die Erkennung ZXing als WebAssembly vom eigenen Server (rund 1 MB, danach im Cache). Android nutzt weiter die eingebaute.
- **📸 Foto vom Barcode**: öffnet die Kamera-App, der Barcode wird aus dem Foto gelesen. Hilft, wenn der Live-Scan nicht scharf stellt oder die Kamera im Browser nicht erlaubt ist.

### Behoben
- Bei Lebensmitteln ohne Portionen (z. B. Weintraube) stand ein Zähler mit „1“ da, Plus und Minus taten nichts. Ausgeblendete Elemente bleiben jetzt wirklich unsichtbar.
- Weintrauben haben Portionen: 1 Handvoll (80 g) und 1 Schale (150 g).

### Sicherheit
- Die CSP erlaubt zusätzlich `'wasm-unsafe-eval'` (nur WebAssembly übersetzen, kein `eval()` für JavaScript).

## [0.17.0] – 2026-11-20

### Neu
- Training bringt Aktivitätspunkte. In der Karte „Schritte“ gibt es **＋ Training**: Sportart (15 zur Wahl, darunter Schwimmen, Radfahren, Laufen, Krafttraining, Yoga, Aquafitness), Dauer und Intensität, mit Vorschau der Punkte. Gezählt wird nur der Verbrauch über Ruhe, davon die Hälfte, höchstens 15 Punkte am Tag.
- Einheiten von der Uhr kommen automatisch über Health Connect. Dafür in Life Dashboard den Zugriff auf „Exercise“ erlauben. Sportart und Intensität lassen sich in FitPath ändern, Löschen blendet eine Einheit dauerhaft aus.
- Keine Doppelzählung: Spazieren zählt über die Schritte, bei Laufen und Wandern werden die schon gezählten Schritte abgezogen. Haben zwei Apps dieselbe Einheit geschrieben, zählt sie einmal („doppelt“).
- Trainingstage geben 10 XP (ab 20 Minuten, Spazieren zählt nicht), dazu die Abzeichen „Erstes Training“, „10 Trainingstage“ und „5× schwimmen“.

## [0.16.0] – 2026-11-20

### Geändert
- „Wie gestern“ auf der Startseite ist jetzt ein kleiner ↺-Knopf neben dem +, überall gleich groß. Ein Tipp öffnet ein Fenster mit den Einträgen von gestern. Was du nicht nochmal willst, nimmst du mit ✕ raus, der Rest wird übernommen. Gestern bleibt dabei unverändert.
- Portionen gehen in halben Schritten (0,5 · 1 · 1,5 …): beim Erfassen mit dem Portions-Zähler und bei eigenen Gerichten (anlegen und per Link übernehmen).

## [0.15.1] – 2026-11-19

### Behoben
- Knöpfe nebeneinander (z. B. „Gericht anlegen“ und „Eigenes Lebensmittel“) waren auf dem Handy unterschiedlich hoch, weil langer Text umbrach. Jetzt bleiben sie einzeilig und gleich hoch, die Schrift wird bei Bedarf kleiner (bis 75 %). Reicht das nicht, bricht der Text um, und die Knöpfe in der Zeile bleiben trotzdem gleich hoch.

## [0.15.0] – 2026-11-19

### Hinzugefügt
- **Auswärts essen:** Neuer Tab **🍽️ Auswärts** beim Erfassen mit 38 fertigen Tellern in typischen Restaurant-Größen, von Döner und Currywurst über Gyros, Schnitzel und Pizza bis Bami Goreng und Sushi. Größe klein, normal oder groß. Die Teller sind aus BLS-Bausteinen zusammengesetzt, Pfannengerichte bekommen einen Fettzuschlag. Die Zusammensetzung ist einsehbar, die Teller finden sich auch über die Suche.

## [0.14.0] – 2026-11-19

### Hinzugefügt
- **Echter Bedarf** in der Statistik: Aus den Einträgen und dem Gewichtsverlauf der letzten 28 Tage schätzt FitPath, wie viel du wirklich verbrauchst (mit ± kcal und Sicherheitsgrad), und vergleicht das mit der Formel. Bei mindestens 100 kcal Abweichung gibt es den Knopf **Budget anpassen**. Er setzt eine Korrektur des Bedarfs (höchstens ± 500 kcal), die sich jederzeit zurücksetzen lässt. Braucht 14 Tage mit Einträgen und 6 Wiegewerten.

## [0.13.0] – 2026-11-19

### Geändert
- Python 3.15 statt 3.13 im Image (Basisimage `python:3.15-slim`, per Digest gepinnt).
- HTTP-Client `httpx` durch `httpx2` ersetzt. Das ist die von Pydantic gepflegte Fortführung, `httpx` bekam seit Dezember 2024 kein stabiles Release mehr. Die API ist gleich, Starlette empfiehlt `httpx2` bereits.
- CI testet mit der Python-Version aus dem Dockerfile. Ein Dependabot-PR für ein neues Basisimage wird damit auch mit der neuen Version getestet. Test-Werkzeuge stehen in `requirements-dev.txt` und werden ebenfalls von Dependabot aktualisiert.

## [0.12.2] – 2026-11-19

### Sicherheit
- Abhängigkeiten aktualisiert: FastAPI 0.165.0 (bringt Starlette 1.10.0), Uvicorn 0.54.0, pywebpush 2.5.0, tzdata 2026.6. Starlette 0.46.2 hatte bekannte Lücken, für FitPath relevant vor allem CVE-2025-62727: Ein präparierter `Range`-Header konnte die Auslieferung der App-Dateien ohne Anmeldung ausbremsen (Audit N8).
- CI: Actions per Commit-SHA und Basisimage per Digest gepinnt, `pip-audit` prüft bei jedem Lauf und wöchentlich auf bekannte Lücken, Dependabot schlägt Updates vor (Audit N8).
- `/healthz` verrät die Version nicht mehr, der Webhook antwortet bei Ablehnung nur „nicht autorisiert“ (der Grund steht weiter unter **Mehr → Health Connect**) (Audit N6).
- KI-Fehler landen ohne Antworttext im Log, der die Eingabe wiederholen konnte (Audit N9).

### Geändert
- Die Version neben dem Logo erscheint erst nach der Anmeldung.
- README: neuer Abschnitt „Sicherheit“ (eine Instanz pro Person, HTTPS über den Proxy, Daten auf Server und Gerät) (Audit N7).

## [0.12.1] – 2026-11-19

### Behoben
- Heute: Die Gewichtskarte zeigte nur das Trendgewicht. Das bewegt sich bewusst langsam (geglättet), deshalb sah ein neuer Wiegewert so aus, als wäre er nicht angekommen. Jetzt steht darunter auch der letzte Wert der Waage mit Datum („Waage heute: 93,8 kg“).

## [0.12.0] – 2026-11-19

### Hinzugefügt
- **Mehr → Geräte:** „Abmelden“ jetzt auch für das Gerät, an dem du gerade sitzt. Löscht Session und Push-Abo und entfernt die zwischengespeicherten Daten aus dem Browser.

### Sicherheit
- Geräte, die 180 Tage nicht benutzt wurden, werden automatisch abgemeldet. Ein kopiertes Cookie gilt damit nicht mehr unbegrenzt. Änderbar mit `SESSION_IDLE_DAYS` (Audit N3).

## [0.11.2] – 2026-11-19

### Sicherheit
- Rezept-Import verbindet sich direkt mit der geprüften öffentlichen IP (Host-Header und TLS-Zertifikat bleiben beim Namen). Ein DNS-Rebinding kann den Abruf nicht mehr ins Heimnetz umlenken (Audit M4).
- Kopplung neuer Geräte: Limits gelten jetzt je IP (5 Anfragen pro Minute, 3 offene), ein Angreifer kann die Kopplung nicht mehr für alle sperren. Hinter einem Reverse Proxy (z. B. NPMPlus) zählt die Adresse aus `X-Forwarded-For`/`X-Real-IP`, aber nur, wenn die Verbindung aus einem privaten Netz kommt (Audit N1).
- Beim Zulassen zeigt FitPath, ob das neue Gerät im selben Netz ist, sonst dessen Adresse mit Warnung vor weitergegebenen Codes (Audit N1).
- Zwei gleichzeitige Abfragen einer freigegebenen Kopplung ergeben nur noch eine Session.

## [0.11.1] – 2026-11-19

### Sicherheit
- Health-Connect-Webhook: Der Body wird jetzt mit hartem Limit gelesen, auch ohne `Content-Length` (chunked). Nach 20 abgelehnten Anfragen pro Minute antwortet FitPath mit 429, ohne den Body zu lesen, höchstens 2 Uploads laufen gleichzeitig. Abgelehnte Anfragen landen nur noch einmal pro Minute im Protokoll (Audit M1).
- Alle JSON-Endpunkte lesen den Body mit Limit (2 MB, Foto 8 MB) und antworten bei kaputtem JSON, falschem Typ oder ungültigen Feldern mit 400 statt 500 (Audit N4, N5).
- Anmeldelink wird in einem Schritt gelesen und gelöscht, zwei gleichzeitige Klicks ergeben nicht mehr zwei Sessions (Audit N2).
- Rezept-Import lässt nur noch öffentliche Adressen zu (`is_global`, sperrt damit auch CGNAT 100.64.0.0/10) (Audit M4, teilweise).

## [0.11.0] – 2026-11-19

### Hinzugefügt
- Heute: Tipp auf den Ring schaltet die Anzeige zwischen Punkten und kcal um. Die Einstellung unter **Mehr → Anzeige** bleibt.

## [0.10.0] – 2026-11-18

### Hinzugefügt
- Nährwerte vom Foto: Kennt der Barcode-Scan ein Produkt nicht, liest die KI die Nährwerttabelle vom Foto ab und füllt das Formular „Eigenes Lebensmittel“ vor (je 100 g, mit Name, Marke und Portion, wenn lesbar). Plausibilitätsprüfung mit Hinweis „bitte prüfen“. Nur mit eingerichteter KI und einem Modell, das Bilder versteht.

## [0.9.0] – 2026-11-18

### Hinzugefügt
- Neues Gerät per QR-Code oder Code verbinden (wie WhatsApp Web): Das neue Gerät zeigt beim Öffnen einen QR-Code und eine 6-stellige Zahl. Auf einem verbundenen Gerät scannen oder unter **Mehr → Geräte → Code eingeben** eintippen, dann **Zulassen** – fertig, ohne Link abzutippen. Der Anmeldelink bleibt als Rückfall.

### Behoben
- Die Tab-Leiste war auf der Anmelde- und Einrichtungsseite sichtbar, obwohl sie ausgeblendet sein sollte.

## [0.8.0] – 2026-11-18

### Hinzugefügt
- Heißhunger-SOS mit Lieber-Tausch: „Worauf hast du Lust?“ (Schokolade, Chips, Eis, Gummibärchen, Kekse, Cola/Limo) zeigt günstigere Alternativen mit Punkten aus dem BLS. Antippen erfasst den Tausch als Snack und zählt den Heißhunger als überstanden; oft gewählte Tausche rutschen nach oben.
- „Bewusst genießen“: kleine Menge des Originals mit Hinweis, ob sie heute noch ins Budget passt.
- „Doch gegessen“ öffnet das Erfassen gleich mit passender Suche (z. B. Schokolade).
- Statistik: Heißhunger je Gelüst, wie oft getauscht und welcher Tausch am liebsten.

## [0.7.1] – 2026-11-18

### Behoben

- Erfolge, Erfahrungspunkte und Tage in Folge zählen erst ab dem Einrichtungstag. Nachgeladene ältere Daten (z. B. ein Jahr Schritte und Gewicht über „Verlauf senden“ im Life Dashboard) schalteten bisher massenhaft Abzeichen frei. Beim ersten Start nach dem Update werden die Abzeichen einmalig neu berechnet.

## [0.7.0] – 2026-11-18

### Hinzugefügt
- Rezept-Import per Link (Cookidoo, Chefkoch und andere Seiten mit schema.org-Rezeptdaten): Zutaten werden in Gramm umgerechnet und Lebensmitteln zugeordnet (mit KI genauer), Prüfliste mit kcal-Vergleich, Rückfall auf die Werte der Seite.
- Such-Synonyme für Rezept-Zutaten (Mehl, Zucker, Salz, Sahne, Rapsöl, Brühe, Knoblauchzehen …).

## [0.6.1] – 2026-11-18

### Hinzugefügt
- Heißhunger-SOS: Knopf „Abbrechen“, schließt ohne zu speichern.

## [0.6.0] – 2026-11-18

### Hinzugefügt
- Level und Erfahrungspunkte, 16 Abzeichen, Wochen-Challenge mit automatischer Zählung, Konfetti; Übersicht **Erfolge**.
- Heißhunger-SOS (Knopf oben): Auslöser, eigener Wenn-Dann-Plan, 10-Minuten-Timer, Ergebnis wird gespeichert; Pläne unter **Mehr → Wenn-Dann-Pläne**.
- Push etwa 15 Minuten vor typischen Snack-Uhrzeiten (abschaltbar).
- BMI mit WHO-Skala, Verlauf und BMI beim Zielgewicht im Tab **Gewicht**.
- Heißhunger-Auswertung in der Statistik.
- Versionsnummer oben neben dem Logo.

## [0.5.1] – 2026-11-18

### Hinzugefügt
- Anleitung „Einrichten mit Dockge“ im README, Variante mit benanntem Volume in `compose.yml`.
- Klare Meldung beim Start, wenn der Datenordner nicht beschreibbar ist (statt „unable to open database file“), mit der Lösung.

### Geändert
- Repo und Image sind öffentlich (MIT-Lizenz); `docker login` ist nicht mehr nötig.

## [0.5.0] – 2026-11-18

### Geändert
- KI-Anbindung an jeden OpenAI-kompatiblen Endpunkt (LiteLLM, OpenRouter, OpenAI, Ollama …): neue Variablen `FITPATH_AI_URL`, `FITPATH_AI_KEY`, `FITPATH_AI_MODEL`, `FITPATH_AI_HEADERS`; Adresse mit oder ohne `/v1`. Die alten `FITPATH_LITELLM_…`-Namen gelten weiter.

## [0.4.0] – 2026-11-18

### Hinzugefügt
- Eigenes Repo; GitHub Actions testet und baut Images für `linux/amd64` und `linux/arm64` nach `ghcr.io/luckytriple7/fitpath`. Update per `docker compose pull` oder Dockge.
- Versionsnummer unter **Mehr → Quellen** und in `/healthz`, dieses Changelog, Releases auf GitHub.
- Suche kennt rund 40 Alltagsbegriffe, die der BLS anders nennt: „brezel“ → Laugengebäck mit Hagelsalz, „hüttenkäse“ → Körniger Frischkäse, „gummibärchen“ → Fruchtgummi, „eis“ → Vanilleeis, „weizen“ → Hefeweizen u. a.
- Portion „1 Laugenstange/-brötchen“.

### Geändert
- Nudeln, Reis und Kartoffeln: in der Suche steht die gekochte Variante vorn.
- Ein exakter Namenstreffer steht vor längeren Namen („Hamburger“ vor „Hamburger Rauchfleisch“).
- `compose.yml` nutzt das fertige Image; Port, KI-Adresse und Zeitzone per `.env`, eigene Docker-Netze per `compose.override.yml`.

## [0.3.0] – 2026-11-18

### Hinzugefügt
- **↺ Wie gestern**: übernimmt eine Mahlzeit vom Vortag, mit Rückgängig.
- Gerichte aus Zutaten mit Portionen und optionalem Gewicht nach dem Kochen; 0-Punkte-Zutaten bleiben 0 Punkte.
- Erfassen per Text über einen KI-Proxy (z. B. LiteLLM): die KI zerlegt die Beschreibung, die eigene Suche schlägt Treffer vor, erfasst wird erst nach Bestätigung.
- Synonyme für Hackfleisch, Zwiebel, Kidneybohnen.

## [0.2.0] – 2026-11-18

### Hinzugefügt
- Koppeln mit Life Dashboard Companion per QR-Code oder Knopf „In Life Dashboard öffnen“.
- Diagnose je Health-Connect-Datentyp und Grund bei abgelehnten Lieferungen.
- Geräte umbenennen (Mehr → Geräte, `app.cli rename`).

### Geändert
- Anmeldelink öffnet zuerst eine Bestätigungsseite; Link-Vorschauen von Messengern haben ihn sonst verbraucht.
- Uhrzeiten (24 Stunden), Datum und Kommazahlen unabhängig von der Browsersprache.

## [0.1.0] – 2026-11-18

### Hinzugefügt
- Abnehm-PWA mit eigenem Punktesystem (umschaltbar auf kcal mit Energiedichte-Ampel), Tagesbudget nach Mifflin-St Jeor mit Untergrenzen, Wochenreserve, Aktivitätspunkte aus Schritten.
- Lebensmittel aus dem Bundeslebensmittelschlüssel 4.0 (7.140 Einträge, CC BY 4.0), Suche mit Kompositum-Logik, Portionen, Favoriten, eigene Lebensmittel.
- Barcode per Kamera mit Open-Food-Facts-Abfrage.
- Trendgewicht mit Meilensteinen, Statistik.
- Health-Connect-Webhook für Life Dashboard Companion (HMAC-Signatur, Tagessummen, Gewicht, Körperfett, Löschungen).
- Einmal-Link-Anmeldung, Push-Erinnerungen, Offline-Warteschlange, tägliche Sicherung, JSON-Export.
