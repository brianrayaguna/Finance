import { User, Palette, SlidersHorizontal, ListTree, Database, Info, type Glyph } from '../lib/glyphs';

type SettingsSection = { id: string; label: string; desc: string; icon: Glyph };

// ID juga digunakan oleh tautan lama dan pintasan di luar Pengaturan.
export const SETTINGS_GROUPS: { label: string; sections: SettingsSection[] }[] = [
  {
    label: 'Aplikasi',
    sections: [
      { id: 'profil', label: 'Umum', desc: 'Identitas, tahun buku, tutup buku', icon: User },
      { id: 'tampilan', label: 'Tampilan', desc: 'Tema, warna, kepadatan, animasi', icon: Palette },
      { id: 'preferensi', label: 'Preferensi', desc: 'Mode pembukuan, kalender, laporan, privasi', icon: SlidersHorizontal },
      { id: 'navigasi', label: 'Navigasi', desc: 'Halaman pembuka, bilah sisi, tab bawah, modul', icon: ListTree },
    ],
  },
  {
    label: 'Sistem',
    sections: [
      { id: 'data', label: 'Data', desc: 'Pemeriksaan buku, cadangan, pemulihan', icon: Database },
      { id: 'tentang', label: 'Tentang', desc: 'Versi aplikasi dan atribusi', icon: Info },
    ],
  },
];

export const SETTINGS_SECTIONS = SETTINGS_GROUPS.flatMap((group) => group.sections);
