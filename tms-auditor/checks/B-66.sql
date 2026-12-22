-- id: B-66
-- title: Τοπικό φορτίο του πίνακα με φορτηγό ή συνεργάτη
-- flows: F-35
-- severity: P2
-- schedule: daily
-- red: > 0
-- baseline:
-- queue: no
-- entity: ct_round_trips
-- impact: Το τοπικό φορτίο πληρώνεται με γραμμή ΤΟΠΙΚΟ του τοπικού οδηγού· αν το δρομολόγιό του έχει και δικό μας οδηγό ή φορτηγό γράφεται και γραμμή δρομολογίου, δηλαδή δύο πληρωμές για μία μεταφορά. Συνεργάτης σε τοπικό φορτίο σημαίνει ότι το φορτίο δεν είναι πια τοπικό.
-- next: Εβδομαδιαίο Εθνικών → «ΤΟΠΙΚΑ»: το φορτίο με «!». Ή σβήσε το «Τοπικό» στον πίνακα φορτίων (οι φορτώσεις του τοπικού ακυρώνονται), ή βγάλε το φορτηγό από το δρομολόγιο. Λογιστήριο: μη δώσεις ποσό και στις δύο γραμμές.
-- exceptions: ids = <δρομολόγιο>:<πλευρά>. Η οθόνη δεν δίνει φορτηγό σε τοπικό φορτίο (owner 6/12: «αν φορτίο είναι τοπικό, τότε δεν είναι στον πίνακα μακρινών»)· εδώ φαίνεται ό,τι γράφτηκε από άλλη διαδρομή (API, εκ των υστέρων). Η βάση το δέχεται και προειδοποιεί (board_local_vehicle), δεν αρνείται: κινήσεις εκ των υστέρων γράφονται (owner 15/11).
-- tolerance:
-- source: DRAFT 127 (owner 6/12, συντονιστής 6/12: B-66 ως δίχτυ) · 6/12 = 0 (κανένα φορτίο του πίνακα)
-- enabled: yes
SELECT count(*) FROM plan_board_loads bl JOIN ct_round_trips r ON r.id = bl.rt_id
 WHERE bl.local AND r.status <> 'cancelled' AND (r.truck_id IS NOT NULL OR r.driver_id IS NOT NULL OR r.trip_type = 'PARTNER')
-- @ids
SELECT coalesce(array_agg(x ORDER BY x), '{}') FROM (SELECT r.code || ':' || bl.side AS x FROM plan_board_loads bl JOIN ct_round_trips r ON r.id = bl.rt_id
 WHERE bl.local AND r.status <> 'cancelled' AND (r.truck_id IS NOT NULL OR r.driver_id IS NOT NULL OR r.trip_type = 'PARTNER') ORDER BY 1 LIMIT 50) s
