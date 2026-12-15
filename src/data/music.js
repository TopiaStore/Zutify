// Katalog pop Indonesia. Pemutaran penuh diambil on-demand lewat API audio
// same-origin; tidak ada audio berlisensi yang dibundel.
import { albumArtwork, artistPortraits } from './artwork.js';
// Original 800×800 album images, not framed 16:9 video thumbnails.
// The artist rail uses real portrait crops, never an album cover.

export const tracks = [
  { id: 'worst', title: 'Hati-Hati di Jalan', artist: 'Tulus', album: 'Manusia', genre: 'Pop Indonesia', videoId: 'E7kHvjvU6JY', duration: 242, artwork: albumArtwork['Tulus|Manusia'], tint: '#c49a89', isRemote: true },
  { id: 'worried', title: 'Monokrom', artist: 'Tulus', album: 'Monokrom', genre: 'Pop Indonesia', videoId: '1RrF6Ee_io0', duration: 215, artwork: albumArtwork['Tulus|Monokrom'], tint: '#a9a1b4', isRemote: true },
  { id: 'flume', title: 'Bertaut', artist: 'Nadin Amizah', album: 'Selamat Ulang Tahun', genre: 'Indie Pop', videoId: 'Xh93FL06JwQ', duration: 316, artwork: albumArtwork['Nadin Amizah|Selamat Ulang Tahun'], tint: '#9b849c', isRemote: true },
  { id: 'worry', title: 'Sorai', artist: 'Nadin Amizah', album: 'Sorai', genre: 'Indie Pop', videoId: '9QtRcfQ0kyY', duration: 279, artwork: albumArtwork['Nadin Amizah|Sorai'], tint: '#9e8995', isRemote: true },
  { id: 'getup', title: 'Evaluasi', artist: 'Hindia', album: 'Menari Dengan Bayangan', genre: 'Indie Pop', videoId: '_BJpBN9ZReQ', duration: 197, artwork: albumArtwork['Hindia|Menari Dengan Bayangan'], tint: '#8f7f87', isRemote: true },
  { id: 'lizzo', title: 'Rumah Ke Rumah', artist: 'Hindia', album: 'Menari Dengan Bayangan', genre: 'Indie Pop', videoId: 'xTQvdE1oOaw', duration: 278, artwork: albumArtwork['Hindia|Menari Dengan Bayangan'], tint: '#857d85', isRemote: true },
  { id: 'antihero', title: 'Sisa Rasa', artist: 'Mahalini', album: 'fábula', genre: 'Pop Indonesia', videoId: 'psmHyNjAjIY', duration: 255, artwork: albumArtwork['Mahalini|fábula'], tint: '#a67f83', isRemote: true },
  { id: 'bandpractice', title: 'Sial', artist: 'Mahalini', album: 'fábula', genre: 'Pop Indonesia', videoId: '2MyjWg7P00A', duration: 244, artwork: albumArtwork['Mahalini|fábula'], tint: '#8a7384', isRemote: true },
  { id: 'flowers', title: 'Dunia Tipu-Tipu', artist: 'Yura Yunita', album: 'Tutur Batin', genre: 'Pop Indonesia', videoId: 'mzyzE6r1Sog', duration: 219, artwork: albumArtwork['Yura Yunita|Tutur Batin'], tint: '#ab8e79', isRemote: true },
  { id: 'blinding', title: 'Tutur Batin', artist: 'Yura Yunita', album: 'Tutur Batin', genre: 'Pop Indonesia', videoId: 'SBFbGOVCnNE', duration: 216, artwork: albumArtwork['Yura Yunita|Tutur Batin'], tint: '#8d7b87', isRemote: true },
  { id: 'golden', title: 'Merasa Indah', artist: 'Tiara Andini', album: 'Tiara Andini', genre: 'Pop Indonesia', videoId: 'vGo8uPLUD8U', duration: 221, artwork: albumArtwork['Tiara Andini|Tiara Andini'], tint: '#bf8b8e', isRemote: true },
  { id: 'oceaneyes', title: 'Kali Kedua', artist: 'Raisa', album: 'Handmade', genre: 'Pop Indonesia', videoId: 'UnHPk4yyPVQ', duration: 258, artwork: albumArtwork['Raisa|Handmade'], tint: '#92767a', isRemote: true },
  { id: 'levitating', title: 'Lantas', artist: 'Juicy Luicy', album: 'Sentimental', genre: 'Pop Indonesia', videoId: 'M4YpWWj_IWs', duration: 235, artwork: albumArtwork['Juicy Luicy|Sentimental'], tint: '#8c7990', isRemote: true },
  { id: 'asitwas', title: 'Satu Bulan', artist: 'Bernadya', album: 'Terlintas', genre: 'Indie Pop', videoId: 'z-XHpftdXEE', duration: 201, artwork: albumArtwork['Bernadya|Terlintas'], tint: '#a4878d', isRemote: true },
  { id: 'afterhours', title: 'Komang', artist: 'Raim Laode', album: 'Komang', genre: 'Pop Indonesia', videoId: 'M2QKS9tte9g', duration: 223, artwork: albumArtwork['Raim Laode|Komang'], tint: '#aa927f', isRemote: true },
  { id: 'dreams', title: 'Pesan Terakhir', artist: 'Lyodra', album: 'Lyodra', genre: 'Pop Indonesia', videoId: '9YPX7WjPDp8', duration: 262, artwork: albumArtwork['Lyodra|Lyodra'], tint: '#998089', isRemote: true },
  { id: 'hozier', title: 'Celengan Rindu', artist: 'Fiersa Besari', album: 'Tempat Aku Pulang', genre: 'Akustik Pop', videoId: '6NscX1AMzq0', duration: 223, artwork: albumArtwork['Fiersa Besari|Tempat Aku Pulang'], tint: '#8c8778', isRemote: true },
  { id: 'pillowtalk', title: 'Rehat', artist: 'Kunto Aji', album: 'Mantra Mantra', genre: 'Indie Pop', videoId: 'pqBeqZE_dpY', duration: 355, artwork: albumArtwork['Kunto Aji|Mantra Mantra'], tint: '#777e7f', isRemote: true },
  { id: 'snooze', title: 'Separuh Aku', artist: 'NOAH', album: 'Seperti Seharusnya', genre: 'Pop Rock Indonesia', videoId: 'tstwxIh6xJw', duration: 267, artwork: albumArtwork['NOAH|Seperti Seharusnya'], tint: '#75868e', isRemote: true },
];

export const trackById = Object.fromEntries(tracks.map((track) => [track.id, track]));
export const chartTrackIds = ['worried', 'flume', 'worry', 'worst', 'antihero', 'getup', 'bandpractice'];
export const recommendedIds = ['bandpractice', 'flume', 'worry', 'flowers', 'golden'];

export const playlists = [
  { id: 'playlist-1', name: 'Pop Indonesia: Patah Hati', subtitle: 'Playlist · 24 lagu', covers: ['worst', 'flowers', 'antihero', 'worry'], track: 'worst' },
  { id: 'playlist-2', name: 'Senja di Perjalanan', subtitle: 'Playlist · 18 lagu', covers: ['flume', 'getup', 'pillowtalk', 'snooze'], track: 'flume' },
  { id: 'your-library', name: 'Favorit Nusantara', subtitle: 'Playlist · 32 lagu', covers: ['bandpractice', 'blinding', 'afterhours', 'dreams'], track: 'bandpractice' },
];

export const artists = [
  { name: 'Tulus', photo: artistPortraits['Tulus'], track: 'worst' },
  { name: 'Nadin Amizah', photo: artistPortraits['Nadin Amizah'], track: 'flume' },
  { name: 'Hindia', photo: artistPortraits['Hindia'], track: 'getup' },
  { name: 'Mahalini', photo: artistPortraits['Mahalini'], track: 'antihero' },
  { name: 'Yura Yunita', photo: artistPortraits['Yura Yunita'], track: 'flowers' },
];

export const favoriteArtists = [
  { name: 'Tulus', photo: artistPortraits['Tulus'], track: 'worst' },
  { name: 'Nadin Amizah', photo: artistPortraits['Nadin Amizah'], track: 'flume' },
  { name: 'Hindia', photo: artistPortraits['Hindia'], track: 'getup' },
  { name: 'Mahalini', photo: artistPortraits['Mahalini'], track: 'antihero' },
  { name: 'Yura Yunita', photo: artistPortraits['Yura Yunita'], track: 'flowers' },
];
