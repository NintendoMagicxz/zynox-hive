// Kommandoene slik Discord skal vise dem.
import { TTLS } from '../lib/client.js';
import { THEMES } from './ui.js';
import { REACH, DAYS } from './nearby.js';

const text = (name, description, more = {}) => ({ type: 3, name, description, ...more });
const pick = (name, description, list, type = 4) => ({ type, name, description, choices: list.map(([value, name]) => ({ name, value })) });
const photo = (name = 'bilde', more = {}) => ({ type: 11, name, description: 'Et bilde. Posisjon og kameradata fjernes', ...more });
const sub = (name, description, ...options) => ({ type: 1, name, description, options });
const to = text('til', 'Kontakt, eller en ID på 12 sifre', { required: true, autocomplete: true, max_length: 60 });
const reach = pick('rekkevidde', 'Hvor langt det skal nå', REACH), days = pick('varighet', 'Hvor lenge det skal ligge ute', DAYS);

export const COMMANDS = [
  { name: 'blackordia', type: 1, description: 'Meldinger med ID i stedet for navn', options: [
    sub('start', 'Lag en Blackordia-ID'), sub('id', 'Vis ID-en og QR-koden din, bare for deg'), sub('del', 'Vis ID-en din for alle i kanalen'),
    sub('send', 'Send en melding eller et bilde', to, text('tekst', 'Meldingen', { max_length: 4000 }), photo()),
    sub('posisjon', 'Del et sted eller en posisjon på kart med en kontakt', to, text('sted', 'Omtrentlig: by eller tettsted', { autocomplete: true, max_length: 80 }), text('punkt', 'Nøyaktig: koordinater eller en kartlenke', { max_length: 1000 })),
    sub('innboks', 'Vis samtaler og uleste meldinger'),
    sub('kontakt', 'Endre en kontakt og se sikkerhetskoden', to, text('navn', 'Hva du vil kalle kontakten', { max_length: 40 }), pick('forsvinner', 'Hvor lenge nye meldinger varer', TTLS)),
    sub('navn', 'Velg navnet mottakere ser', text('navn', 'La stå tomt for å fjerne det', { max_length: 40 })),
    sub('album', 'Åpne det private albumet ditt', photo()),
    sub('las', 'Slå kodelås på eller av'),
    sub('innstillinger', 'Farger, lesekvitteringer og automatisk sletting',
      pick('farger', 'Fargene på meldingene dine', Object.entries(THEMES).map(([k, [name]]) => [k, name]), 3),
      { type: 5, name: 'lesekvittering', description: 'La andre se når du har lest' },
      pick('autoslett', 'Slett alt hvis du ikke bruker Blackordia på en stund', [[0, 'Av'], [30, '30 dager'], [90, '90 dager'], [180, '180 dager'], [365, '1 år']])),
    sub('pause', 'Bli usynlig, eller kom tilbake', { type: 5, name: 'pa', description: 'Ja for pause, nei for å komme tilbake', required: true }),
    sub('slett', 'Nødbryter: slett ID-en din og alt som er lagret'), sub('hjelp', 'Vis kommandoene'),
  ] },
  { name: 'nær', type: 1, description: 'Innlegg, historier og folk i nærheten (18+)', options: [
    sub('sted', 'Velg stedet du er ved', text('sted', 'By eller tettsted', { required: true, autocomplete: true, max_length: 80 })),
    sub('innlegg', 'Se innlegg i nærheten', pick('radius', 'Hvor langt unna du vil se', REACH)),
    sub('historier', 'Se historier i nærheten', pick('radius', 'Hvor langt unna du vil se', REACH)),
    sub('folk', 'Se hvem som er aktive i nærheten', pick('radius', 'Hvor langt unna du vil se', REACH)),
    sub('skriv', 'Legg ut et innlegg', text('tekst', 'Det du vil si', { required: true, max_length: 1000 }), photo(), reach, days),
    sub('historie', 'Legg ut et bilde som historie', photo('bilde', { required: true }), text('tekst', 'Bildetekst', { max_length: 300 }), reach, days),
    sub('profil', 'Vis eller endre profilen din', text('om', 'Noen ord om deg', { max_length: 300 }), photo(), { type: 5, name: 'synlig', description: 'Vis meg under folk i nærheten' }),
    sub('rapporter', 'For den som driver Blackordia: gå gjennom rapporter'),
  ] },
];
