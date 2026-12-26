import type { AccentColor } from '../types';

export const ACCENTS: {
  id: AccentColor;
  label: string;
  swatch: string;
  lightSwatch: string;
}[] = [
  { id: 'clay', label: 'Terracotta', swatch: '#d97757', lightSwatch: '#c25f3f' },
  { id: 'blue', label: 'Blue', swatch: '#5aa9e6', lightSwatch: '#2f7fb8' },
  { id: 'green', label: 'Green', swatch: '#6cc79a', lightSwatch: '#2e8b62' },
  { id: 'violet', label: 'Violet', swatch: '#a596e0', lightSwatch: '#7b6ac0' },
  { id: 'amber', label: 'Amber', swatch: '#dbb058', lightSwatch: '#a8761c' },
  { id: 'rose', label: 'Rose', swatch: '#e58bb1', lightSwatch: '#b85782' },
];

export const ACCENT_IDS = ACCENTS.map((item) => item.id);
