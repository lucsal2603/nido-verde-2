"""Messa online sul dominio ilnidotragliulivi.com, in un colpo solo.
Da lanciare SOLO quando i record DNS su Aruba puntano già a GitHub Pages (vedi GUIDA-DOMINIO-ARUBA.md):
    python3 strumenti/vai_online.py
Cosa fa:
  - cambia l'indirizzo provvisorio (github.io) con quello del dominio in pagine, mappa del sito ed email/pagamenti
  - apre il sito ai motori di ricerca (toglie "noindex" da sito, condizioni e privacy; robots.txt con la mappa del sito)
  - scrive il file CNAME per GitHub Pages
Dopo, a mano: pubblicare le funzioni "pagamenti" e "avvisi", aggiornare gli indirizzi di accesso su Supabase,
attivare HTTPS su GitHub Pages, aggiungere il sito a Google Search Console e mandare la mappa del sito."""
import pathlib, re

RADICE = pathlib.Path(__file__).resolve().parent.parent
VECCHIO, NUOVO = 'https://lucsal2603.github.io/nido-verde-2/', 'https://ilnidotragliulivi.com/'

def cambia(nome, fn):
    p = RADICE / nome; s = p.read_text(encoding='utf-8'); n = fn(s)
    if n != s: p.write_text(n, encoding='utf-8'); print('aggiornato', nome)

for f in ['index.html', 'condizioni.html', 'privacy.html', 'sitemap.xml',
          'supabase/functions/pagamenti/index.ts', 'supabase/functions/avvisi/index.ts']:
    cambia(f, lambda s: s.replace(VECCHIO, NUOVO))
for f in ['index.html', 'condizioni.html', 'privacy.html']:
    cambia(f, lambda s: s.replace('<meta name="robots" content="noindex, nofollow">', '<meta name="robots" content="index, follow, max-image-preview:large">'))
cambia('404.html', lambda s: s.replace('/nido-verde-2/', '/'))
(RADICE / 'robots.txt').write_text("""User-agent: *
Allow: /
Disallow: /gestionale/
Disallow: /messaggi-federica/
Disallow: /sorgenti/
Disallow: /supabase/
Disallow: /strumenti/
Disallow: /dati/

Sitemap: https://ilnidotragliulivi.com/sitemap.xml
""", encoding='utf-8'); print('aggiornato robots.txt')
(RADICE / 'CNAME').write_text('ilnidotragliulivi.com\n', encoding='utf-8'); print('scritto CNAME')
rimasti = [str(p.relative_to(RADICE)) for p in RADICE.rglob('*') if p.suffix in {'.html', '.js', '.ts', '.xml'} and 'lucsal2603.github.io' in p.read_text(encoding='utf-8', errors='ignore')]
print('indirizzi github.io rimasti:', rimasti or 'nessuno')
