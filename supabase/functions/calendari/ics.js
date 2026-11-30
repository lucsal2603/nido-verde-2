// Lettura di un calendario .ics (Airbnb, Booking): restituisce gli eventi con date di inizio e fine.
// Scritto senza dipendenze, così funziona uguale in Supabase (Deno) e nelle prove locali (Node).
export function leggiIcs(testo) {
  // le righe lunghe nei .ics continuano nella riga dopo, che inizia con uno spazio
  const righe = testo.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  const eventi = []; let e = null;
  const data = (v) => { const m = v.match(/(\d{4})(\d{2})(\d{2})/); return m ? `${m[1]}-${m[2]}-${m[3]}` : null; };
  for (const r of righe) {
    if (r === 'BEGIN:VEVENT') { e = {}; continue; }
    if (r === 'END:VEVENT') { if (e && e.uid && e.inizio && e.fine) eventi.push(e); e = null; continue; }
    if (!e) continue;
    const i = r.indexOf(':'); if (i < 0) continue;
    const chiave = r.slice(0, i).split(';')[0].toUpperCase(), valore = r.slice(i + 1).trim();
    if (chiave === 'UID') e.uid = valore;
    else if (chiave === 'DTSTART') e.inizio = data(valore);
    else if (chiave === 'DTEND') e.fine = data(valore);
    else if (chiave === 'SUMMARY') e.titolo = valore;
    else if (chiave === 'DESCRIPTION') {
      // Airbnb mette il link alla prenotazione e le ultime cifre del telefono: utili a Federica nel gestionale
      const d = valore.replace(/\\n/g, '\n').replace(/\\,/g, ',');
      const url = d.match(/https?:\/\/\S+/), tel = d.match(/\(Last 4 Digits\):\s*(\d{4})/i);
      e.dettaglio = [url && url[0], tel && `tel. …${tel[1]}`].filter(Boolean).join(' · ');
    }
  }
  return eventi;
}
