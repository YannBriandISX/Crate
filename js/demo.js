// Données fictives pour tester l'interface sans compte Spotify.
const RAW = [
  ['Néons sur la Saône', 'Les Traboules', 1998, ['french house', 'electro']],
  ['Minuit à Croix-Rousse', 'Les Traboules', 2003, ['french house']],
  ['Blue Hours', 'Ada Kessler Trio', 1961, ['hard bop', 'jazz']],
  ['Late Set at the Lantern', 'Ada Kessler Trio', 1964, ['hard bop', 'jazz']],
  ['Copper Fields', 'Wren & the Hollow', 2014, ['indie folk']],
  ['Northbound', 'Wren & the Hollow', 2017, ['indie folk', 'chamber pop']],
  ['Satellite Hearts', 'Kumo Lights', 2019, ['dream pop', 'shoegaze']],
  ['Low Tide Machines', 'Kumo Lights', 2022, ['dream pop']],
  ['Fuego Lento', 'Orquesta Marinera', 1976, ['salsa', 'latin']],
  ['Variations pour la nuit', 'Élise Montrachet', 2009, ['classical', 'piano']],
  ['Études d’hiver', 'Élise Montrachet', 2012, ['classical', 'piano']],
  ['Concrete Bloom', 'Grey Arcade', 1995, ['trip hop']],
  ['Second Skin', 'Grey Arcade', 1998, ['trip hop', 'downtempo']],
  ['Desert Radio', 'Tamar Oussou', 2016, ['desert blues', 'world']],
  ['Overdrive Sunday', 'The Velvet Brakes', 1971, ['rock', 'blues rock']],
  ['Pressure Points', 'The Velvet Brakes', 1974, ['rock']],
  ['Kilomètre zéro', 'Margaux B.', 2021, ['chanson', 'pop française']],
  ['Ceux d’en face', 'Margaux B.', 2024, ['chanson']],
  ['Pulse Theory', 'Hexa', 2011, ['techno', 'minimal']],
  ['Afterhours Vol. 2', 'Divers artistes', 2005, ['electro'], 'compilation'],
  ['Slow Burn', 'June Okafor', 2018, ['neo soul', 'r&b']],
  ['Golden Static', 'June Okafor', 2023, ['neo soul']],
  ['Cartographie', 'Lune Pâle', 1979, ['rock progressif']],
  ['Running Lines', 'Trail Notes', 2020, ['post-rock', 'instrumental']],
  ['Bossa da Lagoa', 'Celia Prado', 1966, ['bossa nova']],
  ['Garage Saints', 'The Loose Ends', 2008, ['garage rock']],
  ['Ambient Works for Trains', 'Sora Field', 2015, ['ambient']],
  ['Tape Loops', 'Sora Field', 2019, ['ambient', 'drone']],
  ['Red Clay', 'Mississippi Ray', 1958, ['delta blues', 'blues']],
  ['Sous les platanes', 'Quartet Flachet', 2013, ['jazz manouche', 'jazz']],
];

function cover(title, artist, i) {
  const h1 = (i * 47) % 360, h2 = (h1 + 40 + (i * 13) % 80) % 360;
  const ini = title.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h1},55%,42%)"/><stop offset="1" stop-color="hsl(${h2},60%,22%)"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/><circle cx="${80 + (i * 37) % 140}" cy="${70 + (i * 53) % 120}" r="${40 + (i * 7) % 50}" fill="rgba(255,255,255,.12)"/><text x="24" y="270" font-family="Helvetica,Arial" font-weight="700" font-size="64" fill="rgba(255,255,255,.9)">${ini}</text><text x="26" y="44" font-family="Helvetica,Arial" font-size="18" fill="rgba(255,255,255,.75)">${artist.replace(/&/g, '&amp;')}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export function demoAlbums() {
  const now = Date.now();
  return RAW.map(([name, artist, year, genres, type], i) => {
    const img = cover(name, artist, i);
    return {
      id: `demo-${i + 1}`,
      name,
      uri: null,
      url: null,
      artists: [{ id: `demo-ar-${artist}`, name: artist }],
      image: img,
      imageLarge: img,
      release_date: String(year),
      year,
      total_tracks: 8 + (i % 7),
      album_type: type || 'album',
      label: null,
      genres,
      added_at: new Date(now - i * 86400e3 * 3).toISOString(),
      demo: true,
    };
  });
}

export const DEMO_TAGS = [
  // [catégorie, tag, [indices d'albums]]
  ['Humeur', 'Calme', [3, 10, 11, 27, 28]],
  ['Humeur', 'Énergique', [1, 15, 16, 19, 26]],
  ['Humeur', 'Mélancolique', [5, 7, 13, 21]],
  ['Moment', 'Matin café', [3, 4, 25, 30]],
  ['Moment', 'Footing / trail', [1, 19, 24]],
  ['Moment', 'Dîner entre amis', [9, 21, 22, 25, 30]],
  ['Style', 'Jazz', [3, 4, 30]],
  ['Style', 'Électronique', [1, 2, 19, 20]],
  ['Collection', 'Indispensables', [1, 3, 12, 15]],
];
