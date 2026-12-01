-- Federica (1/12/2026, ripensamento): la prenotazione dal sito va bene automatica, lei non conferma niente.
-- La prenotazione nasce già confermata e blocca subito le date. Le richieste (010) restano possibili ma non si usano.
update public.impostazioni set valore = valore || '{"stato_iniziale": "confermata"}'::jsonb where chiave = 'regole';
