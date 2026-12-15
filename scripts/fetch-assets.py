"""Fetch demo artwork and 30-second audio previews from the public iTunes Search API.

The app ships with the downloaded assets and does not call iTunes at runtime.
For a commercial product, replace previews with audio you are licensed to distribute.
"""
from concurrent.futures import ThreadPoolExecutor, as_completed
from io import BytesIO
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen
from PIL import Image
import json
import re

ROOT = Path(__file__).resolve().parents[1] / 'public'
ART = ROOT / 'assets'
AUDIO = ROOT / 'audio'
ART.mkdir(parents=True, exist_ok=True)
AUDIO.mkdir(parents=True, exist_ok=True)

SONGS = {
    'worried': ("I Ain't Worried", 'OneRepublic'),
    'worst': ('At My Worst', 'Pink Sweat$'),
    'flume': ('Never Be Like You', 'Flume'),
    'worry': ('Worry Bout Us', 'Rosie Lowe'),
    'getup': ('Get Up 10', 'Cardi B'),
    'lizzo': ('About Damn Time', 'Lizzo'),
    'antihero': ('Anti-Hero', 'Taylor Swift'),
    'bandpractice': ('band practice', 'Ambré'),
    'flowers': ('Flowers', 'Miley Cyrus'),
    'blinding': ('Blinding Lights', 'The Weeknd'),
    'golden': ('Golden', 'Harry Styles'),
    'oceaneyes': ('ocean eyes', 'Billie Eilish'),
    'levitating': ('Levitating', 'Dua Lipa'),
    'asitwas': ('As It Was', 'Harry Styles'),
    'afterhours': ('After Hours', 'The Weeknd'),
    'dreams': ('Dreams', 'Fleetwood Mac'),
    'hozier': ('Take Me To Church', 'Hozier'),
    'pillowtalk': ('PILLOWTALK', 'ZAYN'),
    'snooze': ('Snooze', 'SZA'),
}

PORTRAITS = {
    'artist-ambre': 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=500&q=85&fit=crop&crop=faces',
    'artist-male-2': 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=500&q=85&fit=crop&crop=faces',
    'artist-male-3': 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=500&q=85&fit=crop&crop=faces',
    'artist-woman-1': 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=500&q=85&fit=crop&crop=faces',
    'artist-woman-2': 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=500&q=85&fit=crop&crop=faces',
    'artist-woman-3': 'https://images.unsplash.com/photo-1531123897727-8f129e1688ce?w=500&q=85&fit=crop&crop=faces',
    'artist-male-4': 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=500&q=85&fit=crop&crop=faces',
}

def get(url):
    req = Request(url, headers={'User-Agent': 'Mozilla/5.0 (compatible; MusicStudioDemo/1.0)'})
    return urlopen(req, timeout=25).read()

def save_image(data, path, size=500):
    img = Image.open(BytesIO(data)).convert('RGB')
    img.thumbnail((size, size), Image.Resampling.LANCZOS)
    img.save(path, 'JPEG', quality=87, optimize=True, progressive=True)

def process_song(item):
    slug, (title, artist) = item
    search_term = f'{title} feat Kai {artist}' if slug == 'flume' else f'{title} {artist}'
    query = quote(search_term)
    data = json.loads(get(f'https://itunes.apple.com/search?term={query}&entity=song&limit=15'))
    results = data.get('results', [])
    def normalized(s): return re.sub(r'[^a-z0-9]', '', s.lower())
    matching = [r for r in results if normalized(title) in normalized(r.get('trackName','')) and normalized(artist) in normalized(r.get('artistName','')) and r.get('previewUrl')]
    exact = [r for r in matching if normalized(r.get('trackName','')) == normalized(title)]
    original = [r for r in matching if not any(term in r.get('trackName','').lower() for term in ('remix', 'live', 'karaoke'))]
    result = (exact or original or matching or [r for r in results if r.get('previewUrl')] or [{}])[0]
    if not result.get('artworkUrl100') or not result.get('previewUrl'):
        return slug, {'error': 'No preview/artwork found'}
    artwork_url = result['artworkUrl100'].replace('100x100bb', '600x600bb').replace('100x100', '600x600')
    save_image(get(artwork_url), ART / f'{slug}.jpg')
    (AUDIO / f'{slug}.m4a').write_bytes(get(result['previewUrl']))
    return slug, {k: result.get(k) for k in ('trackName', 'artistName', 'collectionName', 'trackTimeMillis', 'artworkUrl100', 'previewUrl')}

def process_portrait(item):
    slug, url = item
    save_image(get(url), ART / f'{slug}.jpg', 500)
    return slug, 'ok'

if __name__ == '__main__':
    metadata = {}
    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = [pool.submit(process_song, item) for item in SONGS.items()]
        futures += [pool.submit(process_portrait, item) for item in PORTRAITS.items()]
        for future in as_completed(futures):
            try:
                slug, result = future.result()
                metadata[slug] = result
                print(slug, result.get('trackName', result) if isinstance(result, dict) else result, flush=True)
            except Exception as exc:
                print('ERROR:', exc, flush=True)
    (ROOT.parent / 'asset-metadata.json').write_text(json.dumps(metadata, indent=2, ensure_ascii=False))
    print('Done:', len(metadata), 'assets')
