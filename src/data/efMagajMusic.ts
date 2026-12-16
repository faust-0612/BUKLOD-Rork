// Offline EF MAGAJ MUSIC: release-packaged audio, no backend catalog.
export type EFMagajTrack = { id: string; title: string; source: number; artist?:string; description?:string; cover?:string };
export const EF_MAGAJ_TRACKS: readonly EFMagajTrack[] = [
  { id: "01", title: "Isang Magandang Umaga", source: require('../../assets/music/ef-magaj/01.m4a') },
  { id: "02", title: "Di Bale Na", source: require('../../assets/music/ef-magaj/02.m4a') },
  { id: "03", title: "Sigurado", source: require('../../assets/music/ef-magaj/03.m4a') },
  { id: "04", title: "Pagtanggap", source: require('../../assets/music/ef-magaj/04.m4a') },
  { id: "05", title: "Kabihasnang Ligaw (2)", source: require('../../assets/music/ef-magaj/05.m4a') },
  { id: "06", title: "Panibagong Pagkakataon", source: require('../../assets/music/ef-magaj/06.m4a') },
  { id: "07", title: "Sa Piling Mo Jesus", source: require('../../assets/music/ef-magaj/07.m4a') },
  { id: "08", title: "Tama Pa Rin", source: require('../../assets/music/ef-magaj/08.m4a') },
  { id: "09", title: "Anuman Ang Mangyari", source: require('../../assets/music/ef-magaj/09.m4a') },
  { id: "10", title: "Anuman Ang Mangyari (1)", source: require('../../assets/music/ef-magaj/10.m4a') },
];
