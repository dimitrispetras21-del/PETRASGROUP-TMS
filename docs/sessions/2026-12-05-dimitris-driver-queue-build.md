# 2026-12-05 · dimitris · Σειρά οδηγών: υλοποίηση

- Branch `feat/driver-queue`: `core/driver-queue.js` (κανόνας «πίσω», διαθεσιμότητα, σειρά), `modules/wi4_driver_queue.js` (πάνελ πάνω από τις εισαγωγές, αλλαγή διαθεσιμότητας, σύρσιμο μέσω `saveFromPopover`), ?v= / SW_VERSION 1796100000.
- Βάση: **120 ΕΚΤΕΛΕΣΜΕΝΗ 5/12** από τον owner (dry run OK, triggers 67 → 68· verify: policies 1, open_to_api 0, live_index, B-54 = triggers, 0 γραμμές)· τα τέσσερα αρχεία βγήκαν από το `drafts/`. Worker: `tblDriverAvail` + δικαιώματα (owner, management, dispatcher GET/POST/PATCH· κανείς DELETE) + φρουρός `--davail 1` (51 σημάδια).
- Σειρά: merge → 120 → deploy Worker από `main`. Πριν από το 120 το πάνελ δουλεύει μόνο με τον υπολογισμό.
- `/code-review xhigh`: 6 ευρήματα, 5 διορθώθηκαν· το «Updated By» από τον browser μένει (σημείωση στο PR).
- Μένει: απόδειξη στον πίνακα μετά το deploy (`count(*)` στον `driver_availability`, μία ανάθεση με σύρσιμο).
