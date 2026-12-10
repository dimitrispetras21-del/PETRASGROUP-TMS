# Ωράριο αποθηκών από το Excel (Mappe1.xlsx) → `locations.opening_hours`

Owner 10/12/2026: το ωράριο κάθε αποθήκης να φαίνεται στις εντολές ανάθεσης (χαρτί + WhatsApp).
Το χαρτί το τυπώνει ήδη· στη βάση είχαν ωράριο μόνο 5 / 1.398 τοποθεσίες.

**Τίποτα δεν έχει γραφτεί ακόμη.** Η εγγραφή γίνεται μόνο με έγκριση του owner, μετά τις 15:00, και μόνο στις γραμμές ✅ (και όσες ⚠ εγκριθούν).
Το κείμενο γράφεται στη μορφή «Mon–Fri … · Sat … · Sun …»: από αυτήν η εντολή διαλέγει το ωράριο της ημέρας του σημείου (owner 10/12) και το γράφει ελληνικά στον οδηγό, αγγλικά στον συνεργάτη.

| # | Χώρα | Αποθήκη (Excel) | Πόλη | Τοποθεσία TMS (id) | Ωράριο που θα γραφτεί | Κατάσταση |
|---|---|---|---|---|---|---|
| 1 | AT | Lidl Österreich GmbH | Laarkichen | #177 (177) | Mon–Fri 06:00–13:00 · Sat 06:00–11:00 · Sun 06:00–12:00 | ✅ βρέθηκε |
| 2 | AT | Lidl Österreich GmbH | Großebersdorf | Lidl Großebersdorf (687) | Mon–Fri 06:00–12:00 · Sat 06:00–11:00 · Sun 06:00–12:00 | ✅ βρέθηκε |
| 3 | AT | Lidl Österreich GmbH | Wundschuh | Lidl Wundschuh (20) | Mon–Fri 06:00–13:00 · Sat 06:00–11:00 · Sun 06:00–12:00 | ✅ βρέθηκε |
| 4 | BG | Lidl Bulgaria Eood & Ko. Kd | Ravno pole | Lidl Sofia (1117), Logistics Park Sofia (404) | Mon–Fri 06:00–13:00 · Sat 06:00–12:00 · Sun 06:00–12:00 | ⚠ έλεγξε |
| 5 | BG | Lidl Bulgaria Eood & Ko. Kd | Kabile | Lidl Kabile (1086) | Mon–Fri 07:00–14:00 · Sat 08:00–13:00 · Sun 08:00–13:00 | ✅ βρέθηκε |
| 6 | CZ | Lidl Česká republika, v.o.s. | Brandýs nad Labem | Lidl Brandýs (832) | Mon–Sun 07:00–17:00 | ✅ βρέθηκε |
| 7 | CZ | Lidl Česká republika, v.o.s. | Cerhovice | Lidl Cerhovice (316) | Mon–Sun 07:00–17:00 | ✅ βρέθηκε |
| 8 | CZ | Lidl Česká republika, v.o.s. | Měřín | Lidl Merin (1027) | Mon–Sun 07:00–17:00 | ✅ βρέθηκε |
| 9 | CZ | Lidl Česká republika, v.o.s. | Bustehrad | Lidl Buštěhrad (33) | Mon–Sun 07:00–17:00 | ✅ βρέθηκε |
| 10 | CZ | Lidl Česká republika, v.o.s. | Olomouc | Lidl Olomouc (284) | Mon–Sun 07:00–17:00 | ✅ βρέθηκε |
| 11 | CZ | Lidl Česká republika, v.o.s. | Bravantice | Lidl Bravantice (589) | Mon–Sun 07:00–17:00 | ✅ βρέθηκε |
| 12 | DE | Denscheilmann & Wellein | Bamberg | Fruchthof Bamberg (978) | Mon–Fri 24h · Sat until 22:00 · Sun from 04:00 | ⚠ έλεγξε |
| 13 | DE | Fruchtexpress Gross Kreutz | Gross Kreutz | Fruit Express (491) | Mon–Fri 24h · Sat until 17:00 · Sun from 06:00 | ✅ βρέθηκε |
| 14 | DE | Früchte Vertrieb GmbH | Nossen | Fruit Vertrieb (665) | Mon–Fri 24h · Sat until 17:00 · Sun from 06:00 | ✅ βρέθηκε |
| 15 | DE | Fruchthof Kurt Nagel | Neu Ulm | #90 (90) | Mon–Fri 24h · Sat until 17:00 · Sun from 06:00 | ✅ βρέθηκε |
| 16 | DE | Fruchthof Kurt Nagel | Ilsfeld | Fruchthof Nagel Ilsfeld (897) | Mon–Fri 07:00–18:00 · Sat 07:00–15:30 · Sun from 05:30 | ✅ βρέθηκε |
| 17 | DE | Fruchthof Nagel Worms | Worms | Fruchthof Nagel Worms (264) | Mon–Fri 07:00–18:00 · Sat 08:00–15:00 · Sun 08:00–17:00 | ✅ βρέθηκε |
| 18 | DE | AZ Kempen GmbH | Kempen | Sales Kempen (614), Sales Center Kempen (617) | Tue–Sat 22:00–04:00 · Sun 04:30–07:00 · Mon 03:30–07:00 | ⚠ έλεγξε |
| 19 | DE | AZ Krefeld Pfalzmarkt | Mutterstadt | Pfalzmarkt (689) | Mon–Sun 04:00–06:00 | ✅ βρέθηκε |
| 20 | DE | Rosenbaum Fruchtimport & Log. GmbH | Köln | Rosenbaum Köln (1123), Rosenbaum Köln (1007), Rosenbaum Köln (151) | Mon–Fri 24h · Sat until 13:00 · Sun from 08:00 | ✅ βρέθηκε |
| 21 | DE | Rosenbaum Fruchtimport & Logistik GmbH | Emstek | Rosenbaum Emstek (225) | Mon–Fri 24h · Sat until 13:00 · Sun from 08:00 | ✅ βρέθηκε |
| 22 | DE | Kempowski Paul & Co | Lübeck | Kempowski Lübeck (136), Kempowski Lübeck (359) | Mon–Fri 07:00–18:00 · Sat 07:00–16:00 · Sun 07:00–18:00 | ✅ βρέθηκε |
| 23 | DE | Paul Kempowski Gmbh & Co KG; Niederlassung Butzbach | Langgöns (Butzbach) | Kempowski Langgöns (53) | Mon–Fri 24h · Sat until 14:00 · Sun from 07:00 | ✅ βρέθηκε |
| 24 | DE | Fruchthof Northeim | Hildesheim (ex Northeim) | Fruchthof Northeim (69) | Mon–Fri 06:00–04:00 next day · Sat 06:00–17:00 · Sun 06:00–18:00 | ✅ βρέθηκε |
| 25 | DE | EXA Fruchtimport | Unna | Exa-Fruchtimport (350) | Mon–Fri 06:00–18:00 · Sat 06:00–14:00 · Sun 06:00–17:00 | ✅ βρέθηκε |
| 26 | DE | Fa. Jenniges GmbH & Co. KG | Wuppertal | Jenniges (28) | Mon–Fri 06:00–18:00 · Sat 06:00–14:00 · Sun 06:00–18:00 | ✅ βρέθηκε |
| 27 | DE | Merkur Frucht Freiburg | Umkirch | Merkur Fruit (379) | Mon–Fri 24h · Sat until 16:00 · Sun from 05:00 | ✅ βρέθηκε |
| 28 | DE | Merkur Frucht Bayern | Bruckberg | Merkur Frucht (40) | Mon–Fri 24h · Sat until 18:00 · Sun from 05:00 | ✅ βρέθηκε |
| 29 | DK | Lidl Danmark K/S | Kolding | — | Mon–Sat 06:00–13:30 · Sun closed | — δεν υπάρχει |
| 30 | DK | Lidl Danmark K/S | Køge | — | Mon–Sat 06:00–13:30 · Sun closed | — δεν υπάρχει |
| 31 | HR | Lidl Hrvatska d.o.o. k.d. | Jastrebarsko | — | Mon–Fri 07:00–13:00 · Sat 08:00–12:00 · Sun 08:00–13:00 | — δεν υπάρχει |
| 32 | HR | Lidl Hrvatska d.o.o. k.d. | Perušić | — | Mon–Fri 09:00–15:00 · Sat 09:00–12:00 · Sun 09:00–14:30 | — δεν υπάρχει |
| 33 | HR | Lidl Hrvatska d.o.o. k.d. | Križ | — | Mon–Fri 07:00–13:00 · Sat 07:00–12:00 · Sun 07:00–13:00 | — δεν υπάρχει |
| 34 | HU | Lidl Magyarország Kereskedelmi Bt. | Hejökürt | Lidl Hejőkürt (527) | Mon–Sun 09:00–18:00 | ✅ βρέθηκε |
| 35 | HU | Lidl Magyarország Kereskedelmi Bt. | Székesfehérvár, Alba Ipari Zóna | Lidl Székesfehérvár (493) | Mon–Sun 06:00–18:00 | ✅ βρέθηκε |
| 36 | HU | Lidl Magyarország Kereskedelmi Bt. | Szigetszentmiklós Lakihegy | Lidl Szigetszentmiklós (1135) | Mon–Sun 06:00–18:00 | ✅ βρέθηκε |
| 37 | HU | Lidl Magyarország Kereskedelmi Bt. | Ecser | Lidl Ecser (141) | Mon–Sun 06:00–18:00 | ✅ βρέθηκε |
| 38 | HU | Lidl Magyarország Kereskedelmi Bt. | Kiskunfélegyháza | — | Mon–Sun 06:00–12:00 | — δεν υπάρχει |
| 39 | LT | UAB "Lidl Lietuva" | Kauno r. sav | #462 (462) | Mon–Fri 09:00–15:00 · Sat 08:00–14:00 · Sun 08:00–14:00 | ⚠ έλεγξε |
| 40 | LT | Vilnius | Vilnius | — | Mon–Sun 08:00–14:00 | — δεν υπάρχει |
| 41 | LV | SIA LIDL Latvija | Riga | — | Mon–Fri 07:00–13:00 · Sat 07:00–12:00 · Sun 07:00–12:00 | — δεν υπάρχει |
| 42 | PL | Lidl Polska Sklepy Spożywcze Sp. z o.o. sp.k. | Brańszczyk - Wyszkow | Lidl Wyszków (905) | Mon–Fri 08:00–16:00 · Sat closed · Sun 08:00–16:00 | ✅ βρέθηκε |
| 43 | PL | Lidl Polska Sklepy Spożywcze Sp. z o.o. sp.k. | Bydgoszcz | Lidl Bydgoszcz (34) | Mon–Fri 08:00–16:00 · Sat closed · Sun 08:00–16:00 | ✅ βρέθηκε |
| 44 | PL | Lidl Polska Sklepy Spożywcze Sp. z o.o. sp.k. | Gliwice | Lidl Gliwice (1080) | Mon–Fri 08:00–16:00 · Sat closed · Sun 08:00–16:00 | ✅ βρέθηκε |
| 45 | PL | Lidl Polska Sklepy Spożywcze Sp. z o.o. sp.k. | Legnickie Pole - Legnice | Lidl Legnicka (959) | Mon–Fri 08:00–16:00 · Sat closed · Sun 08:00–16:00 | ✅ βρέθηκε |
| 46 | PL | Lidl Polska Sklepy Spożywcze Sp. z o.o. sp.k. | Lisia Góra - Tarnow | Lidl Tarnów (271) | Mon–Fri 08:00–16:00 · Sat closed · Sun 08:00–16:00 | ✅ βρέθηκε |
| 47 | PL | Lidl Polska Sklepy Spożywcze Sp. z o.o. sp.k. | Pruszcz Gdański | Lidl Pruszcz Gdański (612) | Mon–Fri 08:00–16:00 · Sat closed · Sun 08:00–16:00 | ✅ βρέθηκε |
| 48 | PL | Lidl Polska Sklepy Spożywcze Sp. z o.o. sp.k. | Stryków | Lidl Stryków (83) | Mon–Fri 08:00–16:00 · Sat closed · Sun 08:00–16:00 | ✅ βρέθηκε |
| 49 | PL | Lidl Polska Sklepy Spożywcze Sp. z o.o. sp.k. | Grodkow - Bedzin | Lidl Grodków (473) | Mon–Fri 08:00–16:00 · Sat closed · Sun 08:00–16:00 | ✅ βρέθηκε |
| 50 | PL | Lidl Polska Sklepy Spożywcze Sp. z o.o. sp.k. | Kałuszyn - Mińsk Mazowiecki | Lidl Mińsk Mazowiecki (1111) | Mon–Fri 08:00–16:00 · Sat closed · Sun 08:00–16:00 | ✅ βρέθηκε |
| 51 | PL | Lidl Polska Sklepy Spożywcze Sp. z o.o. sp.k. | Stargard | Lidl Stargard (1083) | Mon–Fri 08:00–16:00 · Sat closed · Sun 08:00–16:00 | ✅ βρέθηκε |
| 52 | PL | Lidl Polska Sklepy Spożywcze Sp. z o.o. sp.k. | Tarnowo Podgórne - Jankowice | Lidl Jankowice (357) | Mon–Fri 08:00–16:00 · Sat closed · Sun 08:00–16:00 | ✅ βρέθηκε |
| 53 | PL | Lidl Polska Sklepy Spożywcze Sp. z o.o. sp.k. | Oleśnica | Lidl Oleśnica (49) | Mon–Fri 08:00–16:00 · Sat closed · Sun 08:00–16:00 | ✅ βρέθηκε |
| 54 | PL | Lidl Polska Sklepy Spożywcze Sp. z o.o. sp.k. | Blonie | Lidl Błonie (99) | Mon–Fri 08:00–16:00 · Sat closed · Sun 08:00–16:00 | ✅ βρέθηκε |
| 55 | RO | Lidl Discount SRL | Iernut, Jud. Mureş | Lidl Iernut (881) | Mon–Sun 06:00–11:00 | ✅ βρέθηκε |
| 56 | RO | Lidl Discount SRL | Sat Nedelea, Comuna Ariceştii Rahtivani, Judetul Prahova | Lidl Nedelea (891) | Mon–Sun 06:00–11:00 | ✅ βρέθηκε |
| 57 | RO | Lidl Discount SRL | Sat. Chiajna, Judeţul Ilfov | Lidl Chiajna (214) | Mon–Sun 06:00–11:00 | ✅ βρέθηκε |
| 58 | RO | Lidl Discount SRL | Lugoj, Jud. Timis | Lidl Lugoj (106) | Mon–Sun 05:00–11:00 | ✅ βρέθηκε |
| 59 | RO | Lidl Discount SRL | Roman | — | Mon–Sun 06:00–11:00 | — δεν υπάρχει |
| 60 | RO | Lidl Discount SRL | Fundeni; Jud. Călărași | Lidl Fundeni (2603) | Mon–Sun 05:00–10:00 | ✅ βρέθηκε |
| 61 | RO | Lidl Discount SRL | Sat. Aricestii Rahtivani | Lidl Ariceștii Rahtivani (2576) | Mon–Sun 06:00–11:00 | ✅ βρέθηκε |
| 62 | RS | LIDL Nova Pazova | Nova Pazova | — | Mon–Fri 08:00–13:00 / RS goods 08:00–10:30 · Sat 08:00–09:00 / RS goods 08:00–10:30 · Sun closed | — δεν υπάρχει |
| 63 | RS | LIDL Lapovo | Lapovo | — | Mon–Fri 08:00–13:00 / RS goods 08:00–10:30 · Sat 08:00–09:00 / RS goods 08:00–10:30 · Sun closed | — δεν υπάρχει |
| 64 | SI | Logistični center Lidl Slovenija | Petrovče | Lidl Arja Vas (441) | Mon–Fri 06:00–12:00 · Sat closed · Sun 06:00–12:00 | ✅ βρέθηκε |
| 65 | SK | Lidl Slovenská republika, v.o.s., Veľkosklad potravín Lidl | Nemšová | Lidl Nemšová (156) | Mon–Sat 07:00–18:00 · Sun 07:00–16:00 | ✅ βρέθηκε |
| 66 | SK | Lidl Slovenská republika, v.o.s., Veľkosklad potravín Lidl | Záborské/Presov | Lidl Prešov (681) | Mon–Sat 07:00–18:00 · Sun 08:00–17:00 | ✅ βρέθηκε |
| 67 | SK | Lidl Slovenská republika, v.o.s. Veľkosklad potravín Lidl | Sered | Lidl Sereď (317) | Mon–Sun 06:00–15:00 | ✅ βρέθηκε |

Σύνολο: 52 βρέθηκαν, 4 θέλουν έλεγχο, 11 δεν υπάρχουν στις τοποθεσίες.

Σημειώσεις:
- Οι ⚠: Ravno pole (Lidl Sofia + Logistics Park Sofia — ποια είναι η αποθήκη;), Bamberg (Denscheilmann & Wellein = Fruchthof Bamberg;), Kempen (AZ Kempen = Sales Kempen / Sales Center Kempen, δύο εγγραφές), Kaunas (Lidl Kaunas στην Karmėlava, Excel λέει Ramučiai).
- Διπλές εγγραφές της ίδιας αποθήκης (Rosenbaum Köln ×3, Kempowski Lübeck ×2) παίρνουν όλες το ίδιο ωράριο.
- Στο Excel, κάτω από τη Ρουμανία, υπάρχει «ACHTUNG CC NUR BIS 10:00» χωρίς να λέει για ποια αποθήκη· δεν μπήκε πουθενά.
- Kempen: δικό του εβδομαδιαίο μοτίβο (Τρι–Σαβ 22:00–04:00 · Κυρ 04:30–07:00 · Δευ 03:30–07:00).
