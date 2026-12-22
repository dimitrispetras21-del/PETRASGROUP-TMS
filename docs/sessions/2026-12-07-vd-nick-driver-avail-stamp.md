# 2026-12-07 · vd-nick · Σειρά οδηγών: το «ποιος άλλαξε» από τον Worker

- **Γιατί:** ερώτηση του Δημήτρη 5/12 (WhatsApp). Το «Updated By» της διαθεσιμότητας το έστελνε ο browser (`user.name`) και την ώρα της «Επαναφοράς» το ρολόι του browser, ενώ το `audit_log` είχε ήδη τον σωστό χρήστη από το token.
- **Worker:** νέο `serverStamps` στον χάρτη του `tblDriverAvail` και μία συνάρτηση `applyServerStamps` στις τέσσερις διαδρομές εγγραφής του facade (POST, πολλαπλό POST, PATCH, πολλαπλό PATCH) και στο DELETE: «Updated By» = όνομα από το token· «Deleted At» με ημερομηνία = ώρα server, `null` μένει `null`, οτιδήποτε άλλο (και `""`) = 400 χωρίς εγγραφή. Μετά τον έλεγχο «No writable fields». Η οθόνη δεν αλλάζει.
- **Tests:** `worker/test/driver-avail-stamp.test.mjs` (14, αποτυγχάνουν 10 χωρίς τον μηχανισμό)· το `local-relay.test.mjs` σηκώνει και τη νέα συνάρτηση. Worker 601 tests (590 περνούν, 11 skipped), 0 αποτυχίες· unit 1.505, μία αποτυχία μόνο από τις τοπικές διευθύνσεις του αντιγράφου (`wn5-versions`). Τοπικό αντίγραφο με dump 7/12: probe εγγραφής και για τους 5 ρόλους, και POST/PATCH με πλαστό όνομα → γράφεται το όνομα του λογαριασμού.
- **Φρουρός:** σημαία `--dstamp` (μετά το `--llocal`), σημάδι `serverStamps: { actor: "updated_by"` μία φορά, `guard-flags.txt` → 57. Νέα δουλειά `driver-avail-stamp` στο `code-guards.yml`.
- **Μένει:** merge και deploy του Worker από `main`.
