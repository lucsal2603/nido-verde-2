/* Collegamento al database del Nido (Supabase).
   La chiave qui sotto è quella "pubblica": serve solo a leggere disponibilità, prezzi e coccole.
   I dati degli ospiti sono protetti dal database e non si leggono con questa chiave. */
window.NIDO_DB = {
  url: 'https://eotnswintalpllxmeknt.supabase.co',
  chiave: 'sb_publishable_Boirr6Qui6RM2pzIzuk62Q_VC76RYe4'
};

/* tutto quello che serve al calendario del sito, nello stesso formato di dati/disponibilita.json */
window.NIDO_DB.disponibilita = async function () {
  const { url, chiave } = window.NIDO_DB;
  const h = { apikey: chiave, Authorization: `Bearer ${chiave}`, 'Content-Type': 'application/json' };
  const leggi = (p) => fetch(`${url}/rest/v1/${p}`, { headers: h, cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
  const [nidi, imp, extra] = await Promise.all([
    leggi('nidi?select=id,nome,sottotitolo,foto&visibile=eq.true&order=ordine'),
    leggi('impostazioni?select=chiave,valore'),
    leggi('extra?select=id,nome,prezzo&attivo=eq.true&order=ordine')
  ]);
  const oggi = new Date(), dal = oggi.toISOString().slice(0, 10);
  const al = new Date(oggi.getFullYear() + 2, oggi.getMonth(), 1).toISOString().slice(0, 10);
  const occupate = await Promise.all(nidi.map((n) => fetch(`${url}/rest/v1/rpc/notti_occupate`, { method: 'POST', headers: h, body: JSON.stringify({ p_nido: n.id, p_dal: dal, p_al: al }) })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((righe) => righe.map((x) => x.notte))));
  const I = Object.fromEntries(imp.map((x) => [x.chiave, x.valore]));
  return {
    esempio: false,
    stagione: I.stagione, prezzi: I.prezzi, regole: I.regole, voucher: I.voucher,
    extra: extra.map((e) => ({ id: e.id, nome: e.nome, prezzo: Number(e.prezzo) })),
    nidi: Object.fromEntries(nidi.map((n, k) => [n.id, { nome: n.nome, sottotitolo: n.sottotitolo, foto: n.foto, occupate: occupate[k] }]))
  };
};
