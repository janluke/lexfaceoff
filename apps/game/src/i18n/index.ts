import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import it from './it.json';
import itTournaments from './it.tournaments.json';

// Solo italiano per ora: le stringhe dell'interfaccia stanno tutte nei file di lingua.
void i18n.use(initReactI18next).init({
  resources: { it: { translation: { ...it, tournaments: itTournaments } } },
  lng: 'it',
  fallbackLng: 'it',
  interpolation: { escapeValue: false },
});

export default i18n;
