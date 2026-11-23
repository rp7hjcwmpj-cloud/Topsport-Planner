// Het vaste adres van 2Scool. Uitnodigingsmails verwijzen hier altijd naartoe,
// ongeacht op welk adres de beheerder werkt: een Vercel-adres (zoals
// 2scool-unfold-68af.vercel.app) is beveiligd met een Vercel-inlogscherm,
// waar een uitgenodigde gebruiker niet langs kan.
export const APP_URL = 'https://www.2scool.nl'

// Terugkeeradres voor de uitnodigingsmail. Lokaal testen blijft op localhost.
export function uitnodigingsAdres() {
  const h = window.location.hostname
  const lokaal = h === 'localhost' || h === '127.0.0.1'
  return `${lokaal ? window.location.origin : APP_URL}/auth/callback`
}
